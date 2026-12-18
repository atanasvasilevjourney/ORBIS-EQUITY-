"""Walk-forward rotation across the trend-diagnostic asset classes.

The diagnostic page reads nine proxies. This book does not treat the four
US equity rows as four separate bets. The primary sleeve is six economic
classes: large-cap equities, long bonds, gold, commodities, the dollar,
and bitcoin. A second sleeve uses the four liquid classes without the
dollar or bitcoin. A third sleeve rotates the nine rows as printed.

Rules, causal, long-only:

  trend   full slot
  fading  half slot, and the whole budget is halved when nothing is trending
  cash    flat tape, downtrend, or still warming

One live class can use 90% of equity. Two or more split that budget by
inverse 35-day volatility, with no class above 50%. The book trades only
when a weight moves by 5 percentage points or more. Fill at the cash
close, P&L to the next close, 5 bps per side.

Prices: Yahoo adjusted daily closes, sampled on the SPY calendar.
Research only — not investment advice.

Usage:
    PYTHONPATH=/workspace python3 -m pipeline.research.class_rotation_backtest
"""
from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np

from pipeline.research.cash_desk_backtest import (
    COST_BPS,
    EQUITY,
    PERIOD1,
    _metrics,
    fetch_yahoo,
)
from pipeline.research.trend_diagnostic import diagnose_close, posture, rotation_weights

# key, label, yahoo symbol
SIX_CLASSES = (
    ("equities", "Equities", "SPY"),
    ("bonds", "Bonds", "TLT"),
    ("gold", "Gold", "GLD"),
    ("commodities", "Commodities", "DBC"),
    ("dollar", "US dollar", "UUP"),
    ("crypto", "Crypto", "BTC-USD"),
)
FOUR_CLASSES = SIX_CLASSES[:4]
NINE_ROWS = (
    ("large", "Large caps", "SPY"),
    ("mid", "Mid caps", "MDY"),
    ("equal", "Equal weight", "RSP"),
    ("small", "Small caps", "IWM"),
    *SIX_CLASSES[1:],
)

VOL_WINDOW = 35
REBALANCE_BAND = 0.05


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


def _prepare(spec: tuple[tuple[str, str, str], ...]) -> list[dict]:
    classes = []
    for key, label, symbol in spec:
        tape = fetch_yahoo(symbol, PERIOD1)
        if tape is None:
            raise RuntimeError(f"no Yahoo history for {symbol}")
        diag = diagnose_close(tape.close)
        classes.append({
            "key": key,
            "label": label,
            "symbol": symbol,
            "dates": tape.dates,
            "close": tape.close,
            "index": {day: i for i, day in enumerate(tape.dates)},
            "ewmac": diag["ewmac"],
            "accel": diag["accel"],
        })
        print(f"  {symbol} {tape.dates[0]} → {tape.dates[-1]} ({len(tape.dates)} bars)")
    return classes


def _state_on(cls: dict, day: str) -> tuple[str, float, float] | None:
    i = cls["index"].get(day)
    if i is None:
        return None
    price = float(cls["close"][i])
    if not math.isfinite(price) or price <= 0:
        return None
    label = posture(float(cls["ewmac"][i]), float(cls["accel"][i]))
    return label, price, _annual_vol(cls["close"], i)


def run_book(
    classes: list[dict],
    calendar: list[str],
    *,
    mode: str,
    band: float = REBALANCE_BAND,
    risk: str = "inv_vol",
) -> dict:
    """mode: rotation | static. static buys equal weight once and holds.

    risk ``inv_vol`` splits live classes by inverse volatility. ``equal``
    splits them by slot score only, so a calm class does not crowd out a
    volatile one.
    """
    equity = float(EQUITY)
    shares: dict[str, float] = {}
    rets: list[float] = []
    exposures: list[float] = []
    curve = [equity]
    dates_out: list[str] = []
    turnover_sum = 0.0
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
            today = _state_on(cls, day)
            tomorrow = _state_on(cls, nxt)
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
            target.update(rotation_weights(labels, vols if risk == "inv_vol" else None))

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
        moved = step == 0 or any(
            abs(current.get(key, 0.0) - target.get(key, 0.0)) >= band for key in keys
        )
        if mode == "static":
            moved = step == 0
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
            cost = traded * (COST_BPS / 10_000.0)
        else:
            cost = 0.0

        held_ntl = 0.0
        for key, sh in shares.items():
            px = price.get(key)
            if px:
                held_ntl += sh * px
        day_pnl = 0.0
        for key, sh in list(shares.items()):
            px = price.get(key)
            nx = nxt_price.get(key)
            if not px or not nx:
                continue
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
        "avg_weight": {key: weight_sum[key] / days for key in keys},
        "pnl": {key: round(pnl_sum[key], 2) for key in keys},
        "posture_days": posture_days,
        "monthly": monthly,
    }


def _calendar(required: list[dict]) -> list[str]:
    """SPY sessions on which every required class already has a forecast."""
    spy = next(cls for cls in required if cls["symbol"] == "SPY")
    dates = []
    for day in spy["dates"]:
        ready = True
        for cls in required:
            i = cls["index"].get(day)
            if i is None or not math.isfinite(cls["ewmac"][i]) or not math.isfinite(cls["accel"][i]):
                ready = False
                break
        if ready:
            dates.append(day)
    if len(dates) < 252:
        raise RuntimeError(f"calendar too short: {len(dates)}")
    return dates


def _public(result: dict, classes: list[dict]) -> dict:
    labels = {cls["key"]: cls["label"] for cls in classes}
    out = {k: v for k, v in result.items() if k != "monthly"}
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
    six = _prepare(SIX_CLASSES)
    extra = _prepare(tuple(row for row in NINE_ROWS if row[2] not in {c[2] for c in SIX_CLASSES}))
    by_symbol = {cls["symbol"]: cls for cls in [*six, *extra]}
    nine = []
    for key, label, symbol in NINE_ROWS:
        src = by_symbol[symbol]
        nine.append({**src, "key": key, "label": label})
    four = [cls for cls in six if cls["key"] in {row[0] for row in FOUR_CLASSES}]
    calendar = _calendar(six)
    print(f"Calendar {calendar[0]} → {calendar[-1]} ({len(calendar)} sessions)")

    books = {
        "spy": run_book([by_symbol["SPY"]], calendar, mode="static", band=1.0),
        "spy_switch": run_book([by_symbol["SPY"]], calendar, mode="rotation"),
        "static_six": run_book(six, calendar, mode="static"),
        "rotate_six": run_book(six, calendar, mode="rotation"),
        "rotate_six_equal": run_book(six, calendar, mode="rotation", risk="equal"),
        "rotate_four": run_book(four, calendar, mode="rotation"),
        "rotate_nine": run_book(nine, calendar, mode="rotation"),
    }
    payload = {
        "cost_bps_per_side": COST_BPS,
        "equity_start": EQUITY,
        "rebalance_band": REBALANCE_BAND,
        "gross": 0.90,
        "multi_cap": 0.50,
        "books": {name: _public(result, _classes_for(name, six, four, nine, by_symbol)) for name, result in books.items()},
    }
    out = Path(__file__).resolve().parent / "artifacts" / "class_rotation_backtest.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(payload, indent=2))
    summary = {
        name: {
            "end": book["equity_end"],
            "cagr": book["net"]["cagr"],
            "sharpe": book["net"]["sharpe"],
            "max_dd": book["net"]["max_drawdown"],
            "exposure": round(book["avg_exposure"], 3),
            "cash_days": round(book["cash_day_share"], 3),
            "oos_cagr": book["oos_net"]["cagr"],
        }
        for name, book in payload["books"].items()
    }
    print(json.dumps(summary, indent=2))
    print(f"Wrote {out}")


def _classes_for(name: str, six: list[dict], four: list[dict], nine: list[dict], by_symbol: dict) -> list[dict]:
    if name in {"spy", "spy_switch"}:
        return [by_symbol["SPY"]]
    if name == "static_six":
        return six
    if name == "rotate_four":
        return four
    if name == "rotate_nine":
        return nine
    return six


if __name__ == "__main__":
    main()
