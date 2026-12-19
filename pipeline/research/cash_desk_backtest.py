"""Walk-forward backtest of the CASH desk (TEMA 9/99/199 + Carver EWMAC).

Uses the same sizing helpers as ``pipeline.compute.perps_desk``:

  $100k paper · 50/50 sleeves · long-only funded shares
  TEMA: grade B+, MACD HOLD, top 3, sector cap 2, 2.5 ATR stop (prior close)
  Carver: EWMAC blend, vol-target, DD scalar, LIVE / REDUCE / CASH
  Fill: signal at the cash close, P&L from that close to the next close
  Cost: 5 bps per side on traded notional (gross is also reported)

Prices: Yahoo chart adjusted OHLC. Research only — not investment advice.

Usage:
    PYTHONPATH=/workspace python3 -m pipeline.research.cash_desk_backtest
"""
from __future__ import annotations

import json
import math
import urllib.request
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

from pipeline.research.trend_diagnostic import apply_posture, diagnose_close, posture
from pipeline.compute.perps_math import (
    CARVER_MIN_ABS,
    CARVER_REDUCE_TOP,
    CARVER_SLEEVE_FRAC,
    CARVER_VOL_WINDOW,
    CASH_GROSS_CAP,
    EQUITY,
    EWMAC_FAST_PAIR,
    EWMAC_SLOW_PAIR,
    MACD_FAST,
    MACD_SIGNAL,
    MACD_SLOW,
    MAX_ATR_PCT,
    MIN_ATR_PCT,
    MIN_BARS,
    TEMA_CLUSTER_MAX,
    TEMA_FAST,
    TEMA_MID,
    TEMA_SLEEVE_FRAC,
    TEMA_SLOW,
    TEMA_SL_ATR,
    TEMA_TOP_LONG,
    TemaSignal,
    carver_notional,
    drawdown_scalar,
    ema,
    grade_for,
    macd,
    macd_close_action,
    pick_ranked,
    rotation_regime,
    rotation_size_mult,
    scale_gross,
    side_weights,
    size_cash,
    tema,
    tema_book_eligible,
    tema_notional,
)
# Liquid names across GICS sectors so the sector cap is binding.
UNIVERSE: dict[str, str] = {
    "AAPL": "Technology",
    "MSFT": "Technology",
    "NVDA": "Technology",
    "AVGO": "Technology",
    "ORCL": "Technology",
    "AMZN": "Consumer Discretionary",
    "TSLA": "Consumer Discretionary",
    "HD": "Consumer Discretionary",
    "MCD": "Consumer Discretionary",
    "GOOGL": "Communication Services",
    "META": "Communication Services",
    "NFLX": "Communication Services",
    "JPM": "Financials",
    "BAC": "Financials",
    "V": "Financials",
    "UNH": "Health Care",
    "LLY": "Health Care",
    "JNJ": "Health Care",
    "XOM": "Energy",
    "CVX": "Energy",
    "CAT": "Industrials",
    "GE": "Industrials",
    "HON": "Industrials",
    "LIN": "Materials",
    "NEE": "Utilities",
    "AMT": "Real Estate",
    "PG": "Consumer Staples",
    "KO": "Consumer Staples",
    "WMT": "Consumer Staples",
}
BENCHMARK = "SPY"
PERIOD1 = 1325376000  # 2012-01-01
COST_BPS = 5.0  # per side, matches LOOP paper costs order of magnitude


@dataclass
class NameTape:
    symbol: str
    sector: str
    dates: list[str]
    open: np.ndarray
    high: np.ndarray
    low: np.ndarray
    close: np.ndarray


def fetch_yahoo(symbol: str, period1: int = PERIOD1) -> NameTape | None:
    url = (
        "https://query1.finance.yahoo.com/v8/finance/chart/"
        f"{symbol}?period1={period1}&period2=9999999999&interval=1d&includeAdjustedClose=true"
    )
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 IskrelEquityResearch/1.0"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        payload = json.loads(resp.read().decode())
    result = (payload.get("chart") or {}).get("result") or []
    if not result:
        return None
    block = result[0]
    ts = block.get("timestamp") or []
    quote = ((block.get("indicators") or {}).get("quote") or [{}])[0]
    adj = ((block.get("indicators") or {}).get("adjclose") or [{}])[0].get("adjclose") or []
    raw_close = quote.get("close") or []
    if not ts or not raw_close:
        return None
    dates: list[str] = []
    opens: list[float] = []
    highs: list[float] = []
    lows: list[float] = []
    closes: list[float] = []
    for i, t in enumerate(ts):
        c = raw_close[i] if i < len(raw_close) else None
        if c is None or not math.isfinite(float(c)) or float(c) <= 0:
            continue
        scale = 1.0
        if i < len(adj) and adj[i] is not None and math.isfinite(float(adj[i])) and float(c) > 0:
            scale = float(adj[i]) / float(c)
        def px(arr: list, idx: int) -> float:
            v = arr[idx] if idx < len(arr) else None
            if v is None or not math.isfinite(float(v)):
                return float(c) * scale
            return float(v) * scale
        dates.append(datetime.fromtimestamp(int(t), tz=timezone.utc).strftime("%Y-%m-%d"))
        opens.append(px(quote.get("open") or [], i))
        highs.append(px(quote.get("high") or [], i))
        lows.append(px(quote.get("low") or [], i))
        closes.append(float(c) * scale)
    if len(closes) < MIN_BARS + 5:
        return None
    return NameTape(
        symbol=symbol,
        sector=UNIVERSE.get(symbol, "Other"),
        dates=dates,
        open=np.asarray(opens, dtype=float),
        high=np.asarray(highs, dtype=float),
        low=np.asarray(lows, dtype=float),
        close=np.asarray(closes, dtype=float),
    )


def _signal_view(tape: NameTape):
    """Precompute causal series used by tema_signal / Carver at each bar."""
    c = tape.close
    t9 = tema(c, TEMA_FAST)
    t99 = tema(c, TEMA_MID)
    t199 = tema(c, TEMA_SLOW)
    line, sig, hist = macd(c, MACD_FAST, MACD_SLOW, MACD_SIGNAL)
    e_f1 = ema(c, EWMAC_FAST_PAIR[0])
    e_s1 = ema(c, EWMAC_FAST_PAIR[1])
    e_f2 = ema(c, EWMAC_SLOW_PAIR[0])
    e_s2 = ema(c, EWMAC_SLOW_PAIR[1])
    # Wilder ATR aligned to close index (same terminal value as wilder_atr).
    atr = np.zeros(c.size, dtype=float)
    if c.size >= 2:
        prev = c[:-1]
        tr = np.maximum(tape.high[1:] - tape.low[1:], np.maximum(np.abs(tape.high[1:] - prev), np.abs(tape.low[1:] - prev)))
        period = 14
        if tr.size >= period:
            val = float(np.mean(tr[:period]))
            atr[period] = val
            for j, x in enumerate(tr[period:], start=period + 1):
                val = (val * (period - 1) + float(x)) / period
                if j < atr.size:
                    atr[j] = val
    changes = np.diff(c)
    rets = np.diff(c) / np.where(c[:-1] == 0, np.nan, c[:-1])
    return {
        "t9": t9, "t99": t99, "t199": t199,
        "macd": line, "macd_sig": sig, "macd_hist": hist,
        "e_f1": e_f1, "e_s1": e_s1, "e_f2": e_f2, "e_s2": e_s2,
        "atr": atr, "changes": changes, "rets": rets,
    }


def _forecast_at(view: dict, i: int, pair_fast: bool) -> float:
    fast_n, slow_n, scalar = EWMAC_FAST_PAIR if pair_fast else EWMAC_SLOW_PAIR
    if i < slow_n + 25:
        return 0.0
    diff = float(view["e_f1" if pair_fast else "e_f2"][i] - view["e_s1" if pair_fast else "e_s2"][i])
    window = view["changes"][i - 25:i]
    sigma = float(np.std(window, ddof=0)) if window.size else 0.0
    if sigma <= 0 or math.isnan(sigma):
        return 0.0
    return float(np.clip((diff / sigma) * scalar, -20.0, 20.0))


def _vol_at(view: dict, i: int) -> float:
    if i < CARVER_VOL_WINDOW + 1:
        return 0.0
    window = view["rets"][i - CARVER_VOL_WINDOW:i]
    sigma = float(np.nanstd(window, ddof=0))
    if sigma <= 0 or math.isnan(sigma):
        return 0.0
    return sigma * math.sqrt(252.0)


def _tema_at(tape: NameTape, view: dict, i: int) -> TemaSignal | None:
    """Last-bar TEMA + MACD state. Same formulas as tema_signal, from precomputed series."""
    atr = float(view["atr"][i])
    if i + 1 < MIN_BARS or atr <= 0:
        return None
    last = float(tape.close[i])
    t_fast = float(view["t9"][i])
    t_mid = float(view["t99"][i])
    t_slow = float(view["t199"][i])
    atr_pct = (atr / last) * 100.0
    vol_bonus = 5.0 if MIN_ATR_PCT <= atr_pct <= MAX_ATR_PCT else 0.0
    fan = abs(t_fast - t_mid) / atr
    if last > t_slow and t_fast > t_mid:
        side, strength = "BUY", float(fan)
    elif last < t_slow and t_fast < t_mid:
        side, strength = "SELL", float(fan)
    else:
        side, strength = "FLAT", 0.0
    strength = max(0.0, strength)
    score = 0.0 if side == "FLAT" else min(100.0, 60.0 + min(35.0, strength * 8.0) + vol_bonus)
    action = macd_close_action(side, float(view["macd"][i]), float(view["macd_sig"][i]))
    if side == "BUY":
        stop = last - TEMA_SL_ATR * atr
    else:
        stop = last
    return TemaSignal(
        side=side,
        grade=grade_for(score, side),
        score=round(score, 1),
        t_fast=t_fast,
        t_mid=t_mid,
        t_slow=t_slow,
        strength=round(strength, 3),
        stop=stop,
        take_profit=last,
        warmup="full" if i + 1 >= 400 else "partial",
        macd=float(view["macd"][i]),
        macd_signal=float(view["macd_sig"][i]),
        macd_hist=float(view["macd_hist"][i]),
        macd_action=action,
    )


def allocate(scanned: list[dict], current_dd: float) -> dict:
    """Mirror perps_desk sleeve targets. Returns sleeve → symbol → notional."""
    tema_equity = EQUITY * TEMA_SLEEVE_FRAC
    carver_equity = EQUITY * CARVER_SLEEVE_FRAC
    dd_s = drawdown_scalar(current_dd)
    n_active = sum(1 for r in scanned if r["skip_reason"] is None and abs(r["forecast"]) >= CARVER_MIN_ABS)
    regime = rotation_regime(dd_s, n_active)
    risk_mult = dd_s * rotation_size_mult(regime)

    eligible = [r for r in scanned if tema_book_eligible(r["tema"], r["skip_reason"])]
    longs = sorted([r for r in eligible if r["tema"].side == "BUY"], key=lambda r: (-r["tema"].score, r["symbol"]))
    top_l = TEMA_TOP_LONG
    if regime == "REDUCE":
        top_l = min(top_l, CARVER_REDUCE_TOP)
    longs_p = [] if regime == "CASH" else pick_ranked(longs, top_l, TEMA_CLUSTER_MAX, lambda r: r["sector"])
    lw = side_weights(len(longs_p), 100.0 if longs_p else 0.0)
    tema_alloc = {r["symbol"]: lw[i] for i, r in enumerate(longs_p)}

    carver_raw: list[tuple[str, float]] = []
    for r in scanned:
        if r["skip_reason"] is not None or regime == "CASH":
            carver_raw.append((r["symbol"], 0.0))
            continue
        carver_raw.append((r["symbol"], carver_notional(r["forecast"], carver_equity, r["inst_vol"], dd_scalar=risk_mult)))
    if regime == "REDUCE":
        ranked = sorted(carver_raw, key=lambda x: -abs(x[1]))
        keep = {sym for sym, ntl in ranked[:CARVER_REDUCE_TOP] if abs(ntl) > 0}
        carver_raw = [(sym, ntl if sym in keep else 0.0) for sym, ntl in carver_raw]
    scaled = scale_gross([n for _, n in carver_raw], carver_equity, CASH_GROSS_CAP * max(risk_mult, 1e-9))
    carver_ntl = {sym: ntl for (sym, _), ntl in zip(carver_raw, scaled)}
    n_carver = sum(1 for v in carver_ntl.values() if abs(v) > 0)

    tema_out: dict[str, float] = {}
    carver_out: dict[str, float] = {}
    for r in scanned:
        sym = r["symbol"]
        last = r["last"]
        if sym in tema_alloc and r["skip_reason"] is None:
            allocated = tema_equity * (tema_alloc[sym] / 100.0)
            raw = tema_notional(allocated, last, r["atr"]) * risk_mult
            sized = size_cash(raw, allocated, last, "BUY")
            if abs(sized.notional) > 0:
                tema_out[sym] = float(sized.notional)
        if r["skip_reason"] is None and r["forecast"] > 0 and abs(carver_ntl.get(sym, 0.0)) > 0:
            raw = max(0.0, carver_ntl.get(sym, 0.0))
            allocated = carver_equity / max(1, n_carver)
            sized = size_cash(raw, allocated, last, "BUY")
            if abs(sized.notional) > 0:
                carver_out[sym] = float(sized.notional)
    return {"tema": tema_out, "carver": carver_out, "regime": regime, "dd": current_dd}


def _metrics(rets: list[float] | np.ndarray) -> dict:
    r = np.asarray(rets, dtype=float)
    r = r[np.isfinite(r)]
    bars = int(r.size)
    if bars < 2:
        return {"total_return": 0.0, "cagr": 0.0, "sharpe": 0.0, "volatility": 0.0, "max_drawdown": 0.0, "bars": bars}
    equity = np.cumprod(1.0 + r)
    years = max(bars / 252.0, 1e-9)
    vol = float(np.std(r, ddof=0))
    peak = np.maximum.accumulate(equity)
    return {
        "total_return": float(equity[-1] - 1.0),
        "cagr": float(equity[-1] ** (1.0 / years) - 1.0),
        "sharpe": float(np.mean(r) / vol * math.sqrt(252.0)) if vol > 0 else 0.0,
        "volatility": float(vol * math.sqrt(252.0)),
        "max_drawdown": float(np.min(equity / np.where(peak > 0, peak, 1.0) - 1.0)),
        "bars": bars,
    }


def run_backtest(tapes: dict[str, NameTape], bench: NameTape) -> dict:
    views = {sym: _signal_view(t) for sym, t in tapes.items()}
    # Common calendar = SPY dates that also exist on enough names.
    bench_index = {d: i for i, d in enumerate(bench.dates)}
    date_to_i = {sym: {d: i for i, d in enumerate(t.dates)} for sym, t in tapes.items()}
    calendar = [d for d in bench.dates if sum(1 for sym in tapes if d in date_to_i[sym]) >= 12]
    from zoneinfo import ZoneInfo
    now_ny = datetime.now(ZoneInfo("America/New_York"))
    if now_ny.hour < 16:
        today_ny = now_ny.strftime("%Y-%m-%d")
        calendar = [d for d in calendar if d < today_ny]
    if len(calendar) < MIN_BARS + 30:
        raise RuntimeError(f"calendar too short: {len(calendar)}")

    equity = EQUITY
    prev: dict[tuple[str, str], float] = {}  # (sleeve, symbol) -> shares
    stops: dict[str, float] = {}
    gross_rets: list[float] = []
    net_rets: list[float] = []
    dates_out: list[str] = []
    curve: list[float] = [EQUITY]
    curve_gross: list[float] = [EQUITY]
    bh: list[float] = []
    ew: list[float] = []
    trades: list[dict] = []
    lots: dict[tuple[str, str], list[dict]] = {}
    exposures: list[float] = []
    round_trips = 0
    regime_days = {"LIVE": 0, "REDUCE": 0, "CASH": 0}
    gross_equity = EQUITY

    def px(sym: str, day: str) -> float | None:
        i = date_to_i[sym].get(day)
        if i is None:
            return None
        v = float(tapes[sym].close[i])
        return v if math.isfinite(v) and v > 0 else None

    # Causal equal-weight drawdown of the traded universe (Carver overlay input).
    dd_by_day: dict[str, float] = {}
    eq = 1.0
    peak = 1.0
    for k in range(1, len(calendar)):
        rets_k = []
        for sym in tapes:
            a = px(sym, calendar[k - 1])
            b = px(sym, calendar[k])
            if a and b:
                rets_k.append(b / a - 1.0)
        if rets_k:
            eq *= 1.0 + float(np.mean(rets_k))
        peak = max(peak, eq)
        dd_by_day[calendar[k]] = eq / peak - 1.0

    diag = diagnose_close(bench.close)
    posture_by_date = {
        d: posture(float(diag["ewmac"][i]), float(diag["accel"][i]))
        for i, d in enumerate(bench.dates)
    }
    overlay = {
        "equity": EQUITY,
        "gross_equity": EQUITY,
        "prev": {},
        "stops": {},
        "lots": {},
        "rets": [],
        "curve": [EQUITY],
        "exposures": [],
        "round_trips": 0,
        "position_changes": 0,
        "realized": 0.0,
        "posture_days": {},
    }

    def step_overlay(tema_map: dict[str, float], carver_map: dict[str, float], day: str, nxt: str) -> None:
        blocked_o: set[str] = set()
        for sym, stop in overlay["stops"].items():
            last = px(sym, day)
            if last is not None and last <= stop:
                blocked_o.add(sym)
        tema_use = {s: n for s, n in tema_map.items() if s not in blocked_o}
        label = posture_by_date.get(day, "warming")
        overlay["posture_days"][label] = overlay["posture_days"].get(label, 0) + 1
        tema_use, carver_use = apply_posture(tema_use, carver_map, overlay["curve"][-1], label)
        target: dict[tuple[str, str], float] = {}
        for sym, ntl in tema_use.items():
            last = px(sym, day)
            if last:
                target[("tema", sym)] = ntl / last
        for sym, ntl in carver_use.items():
            last = px(sym, day)
            if last:
                target[("carver", sym)] = ntl / last
        prev_o = overlay["prev"]
        turnover = 0.0
        for key in set(prev_o) | set(target):
            sleeve, sym = key
            last = px(sym, day)
            if not last:
                continue
            old = prev_o.get(key, 0.0)
            new = target.get(key, 0.0)
            delta = new - old
            if abs(delta) * last < 1.0:
                continue
            turnover += abs(delta) * last
            overlay["position_changes"] += 1
            if old > 1e-6 and new <= 1e-6:
                overlay["round_trips"] += 1
            if delta > 0:
                overlay["lots"].setdefault(key, []).append({"shares": delta, "entry": last})
            else:
                rem = -delta
                lot_list = overlay["lots"].get(key, [])
                while rem > 1e-8 and lot_list:
                    lot = lot_list[0]
                    take = min(rem, lot["shares"])
                    overlay["realized"] += (last - lot["entry"]) * take
                    lot["shares"] -= take
                    rem -= take
                    if lot["shares"] <= 1e-6:
                        lot_list.pop(0)
        day_pnl = 0.0
        held = 0.0
        for _key, shares in target.items():
            _sleeve, sym = _key
            a = px(sym, day)
            b = px(sym, nxt)
            if not a or not b:
                continue
            day_pnl += shares * (b - a)
            held += shares * a
        base = max(overlay["curve"][-1], 1.0)
        overlay["exposures"].append(held / base)
        cost = turnover * (COST_BPS / 10_000.0)
        overlay["equity"] += day_pnl - cost
        overlay["gross_equity"] += day_pnl
        overlay["rets"].append((day_pnl - cost) / base)
        overlay["curve"].append(overlay["equity"])
        stops_o = {}
        for sym in tema_use:
            i = date_to_i[sym].get(day)
            if i is None:
                continue
            atr = float(views[sym]["atr"][i])
            last = float(tapes[sym].close[i])
            if atr > 0 and last > 0:
                stops_o[sym] = last - TEMA_SL_ATR * atr
        overlay["stops"] = stops_o
        overlay["prev"] = {k: v for k, v in target.items() if v > 1e-8}

    start = MIN_BARS
    for k in range(start, len(calendar) - 1):
        day = calendar[k]
        nxt = calendar[k + 1]
        scanned = []
        blocked: set[str] = set()
        for sym, tape in tapes.items():
            i = date_to_i[sym].get(day)
            if i is None or i + 1 < MIN_BARS:
                continue
            last = float(tape.close[i])
            stop = stops.get(sym)
            if stop is not None and last <= stop:
                blocked.add(sym)
            view = views[sym]
            ts = _tema_at(tape, view, i)
            if ts is None:
                continue
            f_fast = _forecast_at(view, i, True)
            f_slow = _forecast_at(view, i, False)
            forecast = float(np.clip(0.5 * (f_fast + f_slow), -20.0, 20.0))
            inst_vol = _vol_at(view, i)
            atr = float(view["atr"][i])
            atr_pct = (atr / last) * 100.0 if last else 0.0
            skip = None
            if atr_pct < MIN_ATR_PCT:
                skip = "atr_quiet"
            elif atr_pct > MAX_ATR_PCT:
                skip = "atr_chaos"
            scanned.append({
                "symbol": sym,
                "sector": tape.sector,
                "last": last,
                "atr": atr,
                "tema": ts,
                "forecast": forecast,
                "inst_vol": inst_vol,
                "skip_reason": skip,
            })
        if len(scanned) < 8:
            continue
        book = allocate(scanned, dd_by_day.get(day, 0.0))
        tema_ntl = dict(book["tema"])
        for sym in blocked:
            tema_ntl.pop(sym, None)
        carver_ntl = book["carver"]
        regime_days[str(book["regime"])] = regime_days.get(str(book["regime"]), 0) + 1
        step_overlay(dict(book["tema"]), dict(book["carver"]), day, nxt)

        # Target shares at today's close.
        target: dict[tuple[str, str], float] = {}
        for sym, ntl in tema_ntl.items():
            last = px(sym, day)
            if last:
                target[("tema", sym)] = ntl / last
        for sym, ntl in carver_ntl.items():
            last = px(sym, day)
            if last:
                target[("carver", sym)] = ntl / last

        turnover = 0.0
        keys = set(prev) | set(target)
        for key in keys:
            sleeve, sym = key
            last = px(sym, day)
            if not last:
                continue
            old = prev.get(key, 0.0)
            new = target.get(key, 0.0)
            delta = new - old
            if abs(delta) * last < 1.0:
                continue
            turnover += abs(delta) * last
            if old > 1e-6 and new <= 1e-6:
                round_trips += 1
            if delta > 0:
                lots.setdefault(key, []).append({"shares": delta, "entry": last, "day": day})
            else:
                rem = -delta
                lot_list = lots.get(key, [])
                while rem > 1e-8 and lot_list:
                    lot = lot_list[0]
                    take = min(rem, lot["shares"])
                    pnl = (last - lot["entry"]) * take
                    trades.append({
                        "symbol": sym,
                        "sleeve": sleeve,
                        "shares": round(take, 4),
                        "entry": round(lot["entry"], 4),
                        "exit": round(last, 4),
                        "pnl": round(pnl, 2),
                        "entry_date": lot["day"],
                        "exit_date": day,
                        "reason": "atr_stop" if sym in blocked and sleeve == "tema" else "rebalance",
                    })
                    lot["shares"] -= take
                    rem -= take
                    if lot["shares"] <= 1e-6:
                        lot_list.pop(0)

        # Next-close P&L on the post-trade book.
        day_pnl = 0.0
        held_notional = 0.0
        ew_rets = []
        for key, shares in target.items():
            _sleeve, sym = key
            a = px(sym, day)
            b = px(sym, nxt)
            if not a or not b:
                continue
            day_pnl += shares * (b - a)
            held_notional += shares * a
        for sym, tape in tapes.items():
            a = px(sym, day)
            b = px(sym, nxt)
            if a and b:
                ew_rets.append(b / a - 1.0)
        if net_base := max(curve[-1], 1.0):
            exposures.append(held_notional / net_base)
        cost = turnover * (COST_BPS / 10_000.0)
        gross_base = max(curve_gross[-1], 1.0)
        net_base = max(curve[-1], 1.0)
        gross_equity += day_pnl
        equity += day_pnl - cost
        gross_rets.append(day_pnl / gross_base)
        net_rets.append((day_pnl - cost) / net_base)
        curve.append(equity)
        curve_gross.append(gross_equity)
        dates_out.append(nxt)
        if ew_rets:
            ew.append(float(np.mean(ew_rets)))
        bi = bench_index.get(day)
        bj = bench_index.get(nxt)
        if bi is not None and bj is not None and bench.close[bi] > 0:
            bh.append(float(bench.close[bj] / bench.close[bi] - 1.0))
        else:
            bh.append(0.0)

        stops = {}
        for sym, ntl in tema_ntl.items():
            i = date_to_i[sym].get(day)
            if i is None:
                continue
            atr = float(views[sym]["atr"][i])
            last = float(tapes[sym].close[i])
            if atr > 0 and last > 0:
                stops[sym] = last - TEMA_SL_ATR * atr
        prev = {k: v for k, v in target.items() if v > 1e-8}

    def pack(rets: list[float], label: str) -> dict:
        return {"label": label, **_metrics(rets)}

    # Align benchmark / EW to the same return count.
    n = len(net_rets)
    bh_m = pack(bh[:n], "SPY")
    ew_m = pack(ew[:n], "equal-weight universe")
    wins = [t for t in trades if t["pnl"] > 0]
    realized = float(sum(t["pnl"] for t in trades))
    by_sleeve: dict[str, float] = {}
    for t in trades:
        by_sleeve[t["sleeve"]] = by_sleeve.get(t["sleeve"], 0.0) + t["pnl"]
    # Monthly samples for the chart (net equity).
    monthly = []
    last_month = ""
    spy_eq = EQUITY
    spy_i = 0
    for d, eq in zip(["start", *dates_out], curve):
        month = d[:7] if d != "start" else (dates_out[0][:7] if dates_out else "")
        if d != "start" and spy_i < len(bh):
            spy_eq *= 1.0 + bh[spy_i]
            spy_i += 1
        if month != last_month:
            oi = 0 if d == "start" else spy_i
            overlay_eq = overlay["curve"][oi] if oi < len(overlay["curve"]) else overlay["curve"][-1]
            monthly.append({
                "date": dates_out[0] if d == "start" else d,
                "equity": round(eq, 2),
                "overlay": round(overlay_eq, 2),
                "spy": round(spy_eq if d != "start" else EQUITY, 2),
            })
            last_month = month
    split = int(n * 0.6)
    return {
        "start": dates_out[0] if dates_out else None,
        "end": dates_out[-1] if dates_out else None,
        "names": sorted(tapes),
        "cost_bps_per_side": COST_BPS,
        "equity_start": EQUITY,
        "equity_end_net": round(curve[-1], 2),
        "equity_end_gross": round(curve_gross[-1], 2),
        "net": pack(net_rets, "CASH desk net"),
        "gross": pack(gross_rets, "CASH desk gross"),
        "spy": bh_m,
        "equal_weight": ew_m,
        "is_net": pack(net_rets[:split], "in-sample net"),
        "oos_net": pack(net_rets[split:], "out-of-sample net"),
        "is_spy": pack(bh[:split], "in-sample SPY"),
        "oos_spy": pack(bh[split:], "out-of-sample SPY"),
        "position_changes": len(trades),
        "round_trips": round_trips,
        "win_rate": (len(wins) / len(trades)) if trades else None,
        "avg_exposure": float(np.mean(exposures)) if exposures else 0.0,
        "realized_pnl": round(realized, 2),
        "realized_by_sleeve": {k: round(v, 2) for k, v in by_sleeve.items()},
        "regime_days": regime_days,
        "trend_overlay": {
            "equity_end_net": round(overlay["curve"][-1], 2),
            "net": pack(overlay["rets"], "trend overlay net"),
            "avg_exposure": float(np.mean(overlay["exposures"])) if overlay["exposures"] else 0.0,
            "realized_pnl": round(overlay["realized"], 2),
            "round_trips": overlay["round_trips"],
            "position_changes": overlay["position_changes"],
            "posture_days": overlay["posture_days"],
            "is_net": pack(overlay["rets"][:split], "overlay in-sample"),
            "oos_net": pack(overlay["rets"][split:], "overlay out-of-sample"),
        },
        "monthly": monthly,
        "open_positions": len(prev),
    }


def main() -> None:
    print("Fetching Yahoo adjusted daily bars…")
    tapes: dict[str, NameTape] = {}
    for sym in UNIVERSE:
        try:
            tape = fetch_yahoo(sym)
        except Exception as exc:
            print(f"  {sym} failed: {exc}")
            continue
        if tape is None:
            print(f"  {sym} skipped")
            continue
        tapes[sym] = tape
        print(f"  {sym} {tape.dates[0]} → {tape.dates[-1]} ({len(tape.dates)} bars)")
    bench = fetch_yahoo(BENCHMARK)
    if bench is None or len(tapes) < 12:
        raise SystemExit(f"not enough data ({len(tapes)} names)")
    print(f"Running walk-forward on {len(tapes)} names…")
    # tema_signal per bar is exact but slow. Swap in a note if needed.
    result = run_backtest(tapes, bench)
    out = Path(__file__).resolve().parent / "artifacts" / "cash_desk_backtest.json"
    slim = {k: v for k, v in result.items()}
    out.write_text(json.dumps(slim, indent=2))
    print(json.dumps({k: result[k] for k in (
        "start", "end", "equity_end_net", "equity_end_gross", "net", "gross", "spy",
        "equal_weight", "is_net", "oos_net", "is_spy", "oos_spy", "position_changes",
        "round_trips", "win_rate", "avg_exposure",
        "realized_pnl", "realized_by_sleeve", "regime_days", "trend_overlay",
    )}, indent=2))
    print(f"Wrote {out}")


if __name__ == "__main__":
    main()
