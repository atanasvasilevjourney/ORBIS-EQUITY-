"""Walk-forward rotation across the trend-diagnostic asset classes.

Six-class sleeve (SPY, TLT, GLD, DBC, UUP, BTC-USD). Signals at the cash
close; fills execute the next session. Active classes are sized by EWMAC
strength with a 20% BTC cap and a 50% per-class cap. Idle cash earns BIL
daily return. ETF turnover costs 10 bps per side; BTC 22.5 bps.

Research only — not investment advice.

Usage:
    PYTHONPATH=/workspace python3 -m pipeline.research.class_rotation_backtest
"""
from __future__ import annotations

import json
import math
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from pipeline.research.cash_desk_backtest import EQUITY, PERIOD1, _metrics, fetch_yahoo
from pipeline.research.trend_diagnostic import (
    diagnose_close,
    posture,
    rotation_weights,
    stretch_lookback,
)

SIX_CLASSES = (
    ("equities", "Equities", "SPY", False),
    ("bonds", "Bonds", "TLT", False),
    ("gold", "Gold", "GLD", False),
    ("commodities", "Commodities", "DBC", False),
    ("dollar", "US dollar", "UUP", False),
    ("crypto", "Crypto", "BTC-USD", True),
)
FOUR_CLASSES = SIX_CLASSES[:4]
NINE_ROWS = (
    ("large", "Large caps", "SPY", False),
    ("mid", "Mid caps", "MDY", False),
    ("equal", "Equal weight", "RSP", False),
    ("small", "Small caps", "IWM", False),
    *SIX_CLASSES[1:],
)

VOL_WINDOW = 35
REBALANCE_BAND = 0.075
REBALANCE_BAND_ALT = 0.10
COST_BPS_ETF = 10.0
COST_BPS_CRYPTO = 22.5
CASH_SYMBOL = "BIL"
GROSS = 0.90
MULTI_CAP = 0.50
BTC_CAP = 0.20
WINDOW_END = "2026-12-18"
WINDOW_RECENT_START = "2022-12-01"


@dataclass
class RunConfig:
    band: float = REBALANCE_BAND
    legacy_equal: bool = False
    legacy_single_budget_cap: bool = False
    legacy_same_close: bool = False
    legacy_cost_bps: float | None = None
    legacy_flat_cash: bool = False
    require_all_classes: bool = False


def _annual_vol(close: np.ndarray, index: int, window: int = VOL_WINDOW) -> float:
    if index < window:
        return float("nan")
    sl = close[index - window:index + 1]
    if np.any(sl[:-1] <= 0):
        return float("nan")
    rets = np.diff(sl) / sl[:-1]
    if rets.size < window or not np.all(np.isfinite(rets)):
        return float("nan")
    return float(np.std(rets, ddof=0) * math.sqrt(252.0))


def _prepare(spec: tuple[tuple[str, str, str, bool], ...], *, stretch_crypto: bool = True) -> list[dict]:
    classes = []
    for key, label, symbol, crypto in spec:
        tape = fetch_yahoo(symbol, PERIOD1)
        if tape is None:
            raise RuntimeError(f"no Yahoo history for {symbol}")
        diag = diagnose_close(tape.close, crypto=crypto if stretch_crypto else False)
        classes.append({
            "key": key,
            "label": label,
            "symbol": symbol,
            "crypto": crypto,
            "dates": tape.dates,
            "close": tape.close,
            "index": {day: i for i, day in enumerate(tape.dates)},
            "ewmac": diag["ewmac"],
            "accel": diag["accel"],
        })
        print(f"  {symbol} {tape.dates[0]} → {tape.dates[-1]} ({len(tape.dates)} bars)")
    return classes


def _bill_returns(symbol: str = CASH_SYMBOL) -> dict[str, float]:
    tape = fetch_yahoo(symbol, PERIOD1)
    if tape is None:
        return {}
    out: dict[str, float] = {}
    for i in range(1, len(tape.dates)):
        prev = float(tape.close[i - 1])
        if prev > 0:
            out[tape.dates[i]] = float(tape.close[i] / prev - 1.0)
    return out


def _state_on(cls: dict, day: str) -> tuple[str, float, float, float] | None:
    i = cls["index"].get(day)
    if i is None:
        return None
    price = float(cls["close"][i])
    if not math.isfinite(price) or price <= 0:
        return None
    ew = float(cls["ewmac"][i])
    ac = float(cls["accel"][i])
    label = posture(ew, ac)
    return label, price, ew, _annual_vol(cls["close"], i)


def _cost_bps(cls_map: dict[str, dict], key: str) -> float:
    return COST_BPS_CRYPTO if cls_map[key].get("crypto") else COST_BPS_ETF


def _state_on_classic(cls: dict, day: str) -> tuple[str, float, float] | None:
    i = cls["index"].get(day)
    if i is None:
        return None
    price = float(cls["close"][i])
    if not math.isfinite(price) or price <= 0:
        return None
    label = posture(float(cls["ewmac"][i]), float(cls["accel"][i]))
    return label, price, _annual_vol(cls["close"], i)


def run_book_original(
    classes: list[dict],
    calendar: list[str],
    *,
    mode: str,
    band: float = 0.05,
    risk: str = "equal",
    cost_bps: float = 5.0,
) -> dict:
    """PR #155 baseline: equal slots, same-close fills, flat cash."""
    equity = float(EQUITY)
    shares: dict[str, float] = {}
    rets: list[float] = []
    exposures: list[float] = []
    curve = [equity]
    dates_out: list[str] = []
    turnover_sum = 0.0
    cost_sum = 0.0
    trades = 0
    weight_sum = {cls["key"]: 0.0 for cls in classes}
    pnl_sum = {cls["key"]: 0.0 for cls in classes}
    posture_days = {cls["key"]: {} for cls in classes}
    cash_days = 0
    keys = [cls["key"] for cls in classes]

    for step, day in enumerate(calendar[:-1]):
        nxt = calendar[step + 1]
        labels: dict[str, str] = {}
        vols: dict[str, float] = {}
        price: dict[str, float] = {}
        nxt_price: dict[str, float] = {}
        for cls in classes:
            today = _state_on_classic(cls, day)
            tomorrow = _state_on_classic(cls, nxt)
            if today is None or tomorrow is None:
                continue
            label, px, vol = today
            labels[cls["key"]] = label
            price[cls["key"]] = px
            nxt_price[cls["key"]] = tomorrow[1]
            if math.isfinite(vol) and vol > 0:
                vols[cls["key"]] = vol
            posture_days[cls["key"]][label] = posture_days[cls["key"]].get(label, 0) + 1

        if mode == "static":
            live = [key for key in keys if key in price]
            target = {key: (1.0 / len(live) if key in live else 0.0) for key in keys}
        else:
            target = {key: 0.0 for key in keys}
            target.update(
                rotation_weights(
                    labels,
                    vols=vols if risk == "inv_vol" else None,
                    legacy_equal=True,
                    legacy_single_full=True,
                    apply_btc_cap=False,
                )
            )

        gross = sum(target.get(key, 0.0) for key in price)
        if gross <= 1e-8:
            cash_days += 1
        for key in keys:
            weight_sum[key] += target.get(key, 0.0)

        current = {}
        if equity > 0:
            for key, sh in shares.items():
                px = price.get(key)
                if px:
                    current[key] = (sh * px) / equity
        moved = step == 0 or any(abs(current.get(key, 0.0) - target.get(key, 0.0)) >= band for key in keys)
        if mode == "static":
            moved = step == 0
        cost = 0.0
        if moved:
            traded = 0.0
            for key, px in price.items():
                old = shares.get(key, 0.0)
                new = target.get(key, 0.0) * equity / px
                traded += abs(new - old) * px
                if new > 1e-8:
                    shares[key] = new
                else:
                    shares.pop(key, None)
            turnover_sum += traded
            if traded > 1.0:
                trades += 1
            cost = traded * (cost_bps / 10_000.0)
            cost_sum += cost

        held_ntl = 0.0
        day_pnl = 0.0
        for key, sh in list(shares.items()):
            px = price.get(key)
            nx = nxt_price.get(key)
            if px:
                held_ntl += sh * px
            if px and nx:
                leg = sh * (nx - px)
                pnl_sum[key] += leg
                day_pnl += leg
        base = max(equity, 1.0)
        exposures.append(held_ntl / base)
        equity = equity + day_pnl - cost
        rets.append((day_pnl - cost) / base)
        curve.append(equity)
        dates_out.append(nxt)

    n = len(rets)
    split = int(n * 0.6)
    monthly = []
    last_month = ""
    for day, eq in zip(["start", *dates_out], curve):
        stamp = dates_out[0] if day == "start" else day
        month = stamp[:7]
        if month != last_month:
            monthly.append({"date": stamp, "equity": round(eq, 2)})
            last_month = month
    days = max(n, 1)
    return {
        "start": dates_out[0] if dates_out else None,
        "end": dates_out[-1] if dates_out else None,
        "equity_end": round(curve[-1], 2),
        "net": _metrics(rets),
        "is_net": _metrics(rets[:split]),
        "oos_net": _metrics(rets[split:]),
        "avg_exposure": float(np.mean(exposures)) if exposures else 0.0,
        "cash_day_share": cash_days / days,
        "rebalances": trades,
        "turnover_multiple": turnover_sum / EQUITY,
        "costs_usd": round(cost_sum, 2),
        "avg_weight": {key: weight_sum[key] / days for key in keys},
        "pnl": {key: round(pnl_sum[key], 2) for key in keys},
        "posture_days": posture_days,
        "monthly": monthly,
        "rets": rets,
        "dates": dates_out,
    }


def run_book(
    classes: list[dict],
    calendar: list[str],
    bill_ret: dict[str, float],
    *,
    mode: str,
    cfg: RunConfig | None = None,
) -> dict:
    cfg = cfg or RunConfig()
    equity = float(EQUITY)
    shares: dict[str, float] = {}
    rets: list[float] = []
    exposures: list[float] = []
    curve = [equity]
    dates_out: list[str] = []
    turnover_sum = 0.0
    cost_sum = 0.0
    trades = 0
    weight_sum = {cls["key"]: 0.0 for cls in classes}
    pnl_sum = {cls["key"]: 0.0 for cls in classes}
    posture_days = {cls["key"]: {} for cls in classes}
    cash_days = 0
    keys = [cls["key"] for cls in classes]
    by_key = {cls["key"]: cls for cls in classes}
    pending: dict | None = None

    def weights_for(day: str) -> tuple[dict[str, float], dict[str, str], dict[str, float], dict[str, float]]:
        labels: dict[str, str] = {}
        ewmac: dict[str, float] = {}
        vols: dict[str, float] = {}
        price: dict[str, float] = {}
        for cls in classes:
            st = _state_on(cls, day)
            if st is None:
                continue
            label, px, ew, vol = st
            labels[cls["key"]] = label
            price[cls["key"]] = px
            ewmac[cls["key"]] = ew
            if math.isfinite(vol) and vol > 0:
                vols[cls["key"]] = vol
        if mode == "static":
            live = [key for key in keys if key in price]
            target = {key: (1.0 / len(live) if key in live else 0.0) for key in keys}
        else:
            target = {key: 0.0 for key in keys}
            target.update(
                rotation_weights(
                    labels,
                    ewmac=ewmac if not cfg.legacy_equal else None,
                    vols=vols if cfg.legacy_equal else None,
                    legacy_equal=cfg.legacy_equal,
                    legacy_single_full=cfg.legacy_single_budget_cap,
                )
            )
        return target, labels, price, ewmac

    def rebalance(day: str, target: dict[str, float], price: dict[str, float]) -> float:
        nonlocal equity
        traded = 0.0
        cost = 0.0
        for key, px in price.items():
            old = shares.get(key, 0.0)
            new = target.get(key, 0.0) * equity / px
            delta = new - old
            leg = abs(delta) * px
            traded += leg
            cost += leg * (_cost_bps(by_key, key) if cfg.legacy_cost_bps is None else cfg.legacy_cost_bps) / 10_000.0
            if new > 1e-8:
                shares[key] = new
            else:
                shares.pop(key, None)
        return traded, cost

    if not cfg.legacy_same_close and len(calendar) >= 2 and mode != "static":
        t0, _, _, _ = weights_for(calendar[0])
        pending = {"signal_day": calendar[0], "execute_day": calendar[1], "target": t0}

    start = 1 if not cfg.legacy_same_close else 0
    for step in range(start, len(calendar) - 1):
        day = calendar[step + 1] if not cfg.legacy_same_close else calendar[step]
        prev = calendar[step]
        nxt = calendar[step + 1]

        cost = 0.0
        if pending and pending["execute_day"] == day:
            _, _, price_exec, _ = weights_for(day)
            traded, c = rebalance(day, pending["target"], price_exec)
            if traded > 1.0:
                trades += 1
            turnover_sum += traded
            cost_sum += c
            cost += c
            pending = None

        target, labels, price, _ = weights_for(prev if not cfg.legacy_same_close else day)
        _, _, price_nxt, _ = weights_for(nxt if cfg.legacy_same_close else day)

        gross = sum(target.get(key, 0.0) for key in price)
        if gross <= 1e-8:
            cash_days += 1
        for key in keys:
            weight_sum[key] += target.get(key, 0.0)
            if key in labels:
                posture_days[key][labels[key]] = posture_days[key].get(labels[key], 0) + 1

        if cfg.legacy_same_close:
            current = {}
            if equity > 0:
                for key, sh in shares.items():
                    px = price.get(key)
                    if px:
                        current[key] = (sh * px) / equity
            moved = step == 0 or any(abs(current.get(key, 0.0) - target.get(key, 0.0)) >= cfg.band for key in keys)
            if mode == "static":
                moved = step == 0
            if moved:
                traded, c = rebalance(day, target, price)
                if traded > 1.0:
                    trades += 1
                turnover_sum += traded
                cost_sum += c
                cost = c

        held_ntl = 0.0
        day_pnl = 0.0
        px0 = price if cfg.legacy_same_close else weights_for(prev)[2]
        px1 = price_nxt if cfg.legacy_same_close else weights_for(day)[2]
        for key, sh in list(shares.items()):
            p0 = px0.get(key)
            p1 = px1.get(key)
            if p0:
                held_ntl += sh * p0
            if p0 and p1:
                leg = sh * (p1 - p0)
                pnl_sum[key] += leg
                day_pnl += leg
        if not cfg.legacy_flat_cash:
            bill = bill_ret.get(day, 0.0)
            cash_pct = max(0.0, 1.0 - held_ntl / max(equity, 1.0))
            day_pnl += equity * cash_pct * bill

        base = max(equity, 1.0)
        exposures.append(held_ntl / base)
        equity = equity + day_pnl - cost
        rets.append((day_pnl - cost) / base)
        curve.append(equity)
        dates_out.append(day if not cfg.legacy_same_close else nxt)

        if not cfg.legacy_same_close:
            snap_t, snap_l, snap_p, _ = weights_for(day)
            current = {}
            if equity > 0:
                for key, sh in shares.items():
                    px = snap_p.get(key)
                    if px:
                        current[key] = (sh * px) / equity
            moved = any(abs(current.get(key, 0.0) - snap_t.get(key, 0.0)) >= cfg.band for key in keys)
            if moved and step + 2 < len(calendar):
                pending = {"signal_day": day, "execute_day": calendar[step + 2], "target": snap_t}

    n = len(rets)
    split = int(n * 0.6)
    monthly = []
    last_month = ""
    for day, eq in zip(["start", *dates_out], curve):
        stamp = dates_out[0] if day == "start" else day
        month = stamp[:7]
        if month != last_month:
            monthly.append({"date": stamp, "equity": round(eq, 2)})
            last_month = month
    days = max(n, 1)
    return {
        "start": dates_out[0] if dates_out else None,
        "end": dates_out[-1] if dates_out else None,
        "equity_end": round(curve[-1], 2),
        "net": _metrics(rets),
        "is_net": _metrics(rets[:split]),
        "oos_net": _metrics(rets[split:]),
        "avg_exposure": float(np.mean(exposures)) if exposures else 0.0,
        "cash_day_share": cash_days / days,
        "rebalances": trades,
        "turnover_multiple": turnover_sum / EQUITY,
        "costs_usd": round(cost_sum, 2),
        "avg_weight": {key: weight_sum[key] / days for key in keys},
        "pnl": {key: round(pnl_sum[key], 2) for key in keys},
        "posture_days": posture_days,
        "monthly": monthly,
        "rets": rets,
        "dates": dates_out,
    }


def _calendar(required: list[dict], all_required: bool) -> list[str]:
    spy = next(cls for cls in required if cls["symbol"] == "SPY")
    dates = []
    for day in spy["dates"]:
        if all_required:
            ready = True
            for cls in required:
                i = cls["index"].get(day)
                if i is None or not math.isfinite(cls["ewmac"][i]) or not math.isfinite(cls["accel"][i]):
                    ready = False
                    break
            if ready:
                dates.append(day)
        else:
            dates.append(day)
    if len(dates) < 252:
        raise RuntimeError(f"calendar too short: {len(dates)}")
    return dates


def _calendar_fair_compare(six_stretch: list[dict], six_legacy: list[dict]) -> list[str]:
    """Sessions where every class has a forecast for both Safe (stretch) and High risk (legacy) rules."""
    stretch_days = _calendar(six_stretch, all_required=True)
    out: list[str] = []
    for day in stretch_days:
        legacy_ok = True
        for cls in six_legacy:
            i = cls["index"].get(day)
            if i is None or not math.isfinite(cls["ewmac"][i]) or not math.isfinite(cls["accel"][i]):
                legacy_ok = False
                break
        if legacy_ok:
            out.append(day)
    if len(out) < 252:
        raise RuntimeError(f"fair compare calendar too short: {len(out)}")
    return out


def _fair_row(book: dict) -> dict:
    net = book["net"]
    return {
        "start": book["start"],
        "end": book["end"],
        "equity_start": EQUITY,
        "equity_end": book["equity_end"],
        "cagr": net["cagr"],
        "sharpe": net["sharpe"],
        "volatility": net["volatility"],
        "max_drawdown": net["max_drawdown"],
        "rebalances": book["rebalances"],
        "costs_usd": book.get("costs_usd"),
        "bars": net.get("bars"),
    }


def _slice_metrics(book: dict, start: str, end: str) -> dict:
    dates = book["dates"]
    if not dates:
        return {}
    try:
        i0 = next(i for i, d in enumerate(dates) if d >= start)
        i1 = len(dates) - 1 - next(i for i, d in enumerate(reversed(dates)) if d <= end)
    except StopIteration:
        return {}
    if i1 <= i0:
        return {}
    rets = book["rets"][i0:i1]
    m = _metrics(rets)
    eq_start = EQUITY
    for r in book["rets"][:i0]:
        eq_start *= 1 + r
    eq_end = eq_start * float(np.prod(1.0 + np.asarray(rets)))
    return {
        "start": dates[i0],
        "end": dates[i1 - 1] if i1 > i0 else dates[i0],
        "equity_start": round(eq_start, 2),
        "equity_end": round(eq_end, 2),
        "cagr": m["cagr"],
        "sharpe": m["sharpe"],
        "max_drawdown": m["max_drawdown"],
        "bars": len(rets),
    }


def _public(result: dict, classes: list[dict]) -> dict:
    labels = {cls["key"]: cls["label"] for cls in classes}
    out = {k: v for k, v in result.items() if k not in {"monthly", "rets", "dates"}}
    out["classes"] = [{"key": c["key"], "label": c["label"], "symbol": c["symbol"]} for c in classes]
    out["avg_weight"] = {labels[k]: round(v, 4) for k, v in result["avg_weight"].items()}
    out["pnl"] = {labels[k]: v for k, v in result["pnl"].items()}
    out["posture_days"] = {labels[k]: v for k, v in result["posture_days"].items()}
    out["net"] = {k: (round(v, 4) if isinstance(v, float) else v) for k, v in result["net"].items()}
    out["is_net"] = {k: (round(v, 4) if isinstance(v, float) else v) for k, v in result["is_net"].items()}
    out["oos_net"] = {k: (round(v, 4) if isinstance(v, float) else v) for k, v in result["oos_net"].items()}
    out["monthly"] = result["monthly"]
    return out


def main() -> None:
    print("Fetching class proxies…")
    six = _prepare(SIX_CLASSES, stretch_crypto=True)
    six_legacy_data = _prepare(SIX_CLASSES, stretch_crypto=False)
    bill = _bill_returns()
    print(f"Cash yield proxy: Yahoo adjusted {CASH_SYMBOL} ({len(bill)} daily returns)")
    extra = _prepare(tuple(row for row in NINE_ROWS if row[2] not in {c[2] for c in SIX_CLASSES}), stretch_crypto=True)
    by_symbol = {cls["symbol"]: cls for cls in [*six, *extra]}
    nine = []
    for key, label, symbol, crypto in NINE_ROWS:
        src = by_symbol[symbol]
        nine.append({**src, "key": key, "label": label, "crypto": crypto})
    four = [cls for cls in six if cls["key"] in {row[0] for row in FOUR_CLASSES}]
    calendar = _calendar(six_legacy_data, all_required=True)
    calendar_new = _calendar(six, all_required=True)
    calendar_common = _calendar_fair_compare(six, six_legacy_data)
    print(f"Calendar legacy {calendar[0]} → {calendar[-1]} ({len(calendar)} sessions)")
    print(f"Calendar aligned  {calendar_new[0]} → {calendar_new[-1]} ({len(calendar_new)} sessions)")
    print(f"Calendar fair     {calendar_common[0]} → {calendar_common[-1]} ({len(calendar_common)} sessions)")

    legacy = RunConfig(
        band=0.05,
        legacy_equal=True,
        legacy_single_budget_cap=True,
        legacy_same_close=True,
        legacy_cost_bps=5.0,
        legacy_flat_cash=True,
    )
    band_alt = RunConfig(band=REBALANCE_BAND_ALT)
    current = RunConfig(band=REBALANCE_BAND)

    spy_static_cfg = RunConfig(band=1.0, legacy_same_close=True, legacy_flat_cash=True)
    fair_high_risk = run_book_original(six_legacy_data, calendar_common, mode="rotation", risk="equal")
    fair_safe = run_book(six, calendar_common, bill, mode="rotation", cfg=current)
    fair_spy = run_book([by_symbol["SPY"]], calendar_common, bill, mode="static", cfg=spy_static_cfg)

    books = {
        "spy": run_book([by_symbol["SPY"]], calendar, bill, mode="static", cfg=spy_static_cfg),
        "rotate_six_equal_legacy": run_book_original(six_legacy_data, calendar, mode="rotation", risk="equal"),
        "rotate_six_ewmac_band75": run_book(six, calendar_new, bill, mode="rotation", cfg=current),
        "rotate_six_ewmac_band10": run_book(six, calendar_new, bill, mode="rotation", cfg=band_alt),
        "rotate_six_equal": run_book(six, calendar_new, bill, mode="rotation", cfg=current),
        "rotate_four": run_book(four, calendar_new, bill, mode="rotation", cfg=current),
        "rotate_nine": run_book(nine, calendar_new, bill, mode="rotation", cfg=current),
    }

    comparison = {
        "calendar_legacy": {"start": calendar[0], "end": calendar[-1]},
        "calendar_aligned_crypto": {"start": calendar_new[0], "end": calendar_new[-1]},
        "fair_window": {
            "calendar": {"start": calendar_common[0], "end": calendar_common[-1], "sessions": len(calendar_common)},
            "note": "Safe, High risk, and SPY B&H each start at $100,000 on the same first session.",
            "high_risk": _fair_row(fair_high_risk),
            "safe": _fair_row(fair_safe),
            "spy_buy_hold": _fair_row(fair_spy),
        },
        "ten_year": {
            "high_risk": _fair_row(fair_high_risk),
            "safe": _fair_row(fair_safe),
            "spy_buy_hold": _fair_row(fair_spy),
            "legacy_equal_slots": _fair_row(fair_high_risk),
            "combined_ewmac_next_day": _fair_row(fair_safe),
            "ewmac_band_7_5pct": _fair_row(fair_safe),
            "ewmac_band_10pct": _public(books["rotate_six_ewmac_band10"], six)["net"]
            | {"equity_end": books["rotate_six_ewmac_band10"]["equity_end"], "rebalances": books["rotate_six_ewmac_band10"]["rebalances"], "costs_usd": books["rotate_six_ewmac_band10"]["costs_usd"]},
        },
        "dec_2022_to_dec_2026": {
            "high_risk": _slice_metrics(fair_high_risk, WINDOW_RECENT_START, WINDOW_END),
            "safe": _slice_metrics(fair_safe, WINDOW_RECENT_START, WINDOW_END),
            "spy_buy_hold": _slice_metrics(fair_spy, WINDOW_RECENT_START, WINDOW_END),
        },
        "band_choice": "Kept 7.5 percentage-point band (10pp rebalanced less often with marginally lower ending equity in this run).",
        "cash_yield_source": f"Yahoo Finance daily adjusted close, {CASH_SYMBOL}",
    }

    payload = {
        "cost_bps_etf": COST_BPS_ETF,
        "cost_bps_crypto": COST_BPS_CRYPTO,
        "equity_start": EQUITY,
        "rebalance_band": REBALANCE_BAND,
        "rebalance_band_alt": REBALANCE_BAND_ALT,
        "gross": GROSS,
        "multi_cap": MULTI_CAP,
        "btc_cap": BTC_CAP,
        "comparison": comparison,
        "books": {name: _public(result, _classes_for(name, six, four, nine, by_symbol)) for name, result in books.items() if name in {"spy", "rotate_six_equal", "rotate_four", "rotate_nine"}},
    }
    out = Path(__file__).resolve().parent / "artifacts" / "class_rotation_backtest.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(payload, indent=2))
    print(json.dumps(comparison, indent=2))
    print(f"Wrote {out}")


def _classes_for(name: str, six: list[dict], four: list[dict], nine: list[dict], by_symbol: dict) -> list[dict]:
    if name == "spy":
        return [by_symbol["SPY"]]
    if name == "rotate_four":
        return four
    if name == "rotate_nine":
        return nine
    return six


if __name__ == "__main__":
    main()