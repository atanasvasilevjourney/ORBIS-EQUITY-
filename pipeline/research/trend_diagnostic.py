"""Carver trend diagnostic used by /diagnostics, in causal Python.

Mirrors src/lib/trendDiagnostics.ts: EWMAC, breakout, and acceleration,
each rescaled so the expanding mean absolute value is 10 and capped at ±20.
Pine-style EMA (SMA seed). No lookahead.

Exposure posture for the cash book:

  trend   EWMAC > +5 and acceleration is not fading (accel ≥ −2)
          → fill the existing book up toward 90% of equity
  fading  EWMAC still > +5 but acceleration < −2 ("Up, fading")
          → cut today's targets in half
  cash    EWMAC < −5, or flat with acceleration < −2 ("Turning down" / down)
          → hold cash
  base    no trend, turning up, or still warming
          → leave the desk's own sizes alone

Class rotation (`rotation_weights`) is separate from the equity book.
A class in trend takes a full slot, fading takes half a slot, and a
downtrend or a flat tape is cash. One live class can use 90% of equity.
Two or more split that budget by inverse volatility, capped at 50% each.
"""
from __future__ import annotations

import math

import numpy as np

EWMAC_PAIRS = ((8, 32), (16, 64), (32, 128), (64, 256))
BREAKOUT_LOOKBACKS = (20, 40, 80, 160)
ACCEL_HORIZONS = (16, 32, 64)
VOL_WINDOW = 35
MIN_OBS = 252
CALENDAR_STRETCH = 365.0 / 252.0
FORECAST_TARGET = 10.0
FORECAST_CAP = 20.0
EWMAC_FLAT = 5.0
ACCEL_FLAT = 2.0

# When the equity trend is on, lift the desk's own weights until gross
# deployment reaches this fraction of paper equity. Single-name cap stops
# one TEMA slot from absorbing the whole book.
TREND_GROSS = 0.90
NAME_CAP = 0.15
FADE_MULT = 0.50

# Class rotation: one trending class deploys the gross budget. Several
# classes share it, and none of them can exceed the multi-class cap.
ROTATION_GROSS = 0.90
ROTATION_MULTI_CAP = 0.50
ROTATION_BTC_CAP = 0.20


def ema_pine(values: np.ndarray, period: int) -> np.ndarray:
    x = np.asarray(values, dtype=float)
    out = np.full(x.size, np.nan)
    if period <= 0 or x.size < period:
        return out
    alpha = 2.0 / (period + 1.0)
    out[period - 1] = float(np.mean(x[:period]))
    for i in range(period, x.size):
        out[i] = alpha * x[i] + (1.0 - alpha) * out[i - 1]
    return out


def _scale(raw: np.ndarray, min_obs: int = MIN_OBS) -> np.ndarray:
    out = np.full(raw.size, np.nan)
    sum_abs = 0.0
    count = 0
    for i, v in enumerate(raw):
        if not math.isfinite(v):
            continue
        sum_abs += abs(float(v))
        count += 1
        if count >= min_obs and sum_abs > 0:
            scaled = float(v) * ((FORECAST_TARGET * count) / sum_abs)
            out[i] = max(-FORECAST_CAP, min(FORECAST_CAP, scaled))
    return out


def stretch_lookback(length: int, crypto: bool) -> int:
    if not crypto or length <= 0:
        return length
    return max(1, int(round(length * CALENDAR_STRETCH)))


def _vol(close: np.ndarray, window: int = VOL_WINDOW) -> np.ndarray:
    out = np.full(close.size, np.nan)
    if close.size < window + 1:
        return out
    changes = np.diff(close)
    for i in range(window, close.size):
        window_c = changes[i - window:i]
        sigma = float(np.std(window_c, ddof=0))
        if sigma > 0:
            out[i] = sigma
    return out


def _breakout_raw(close: np.ndarray, lookback: int) -> np.ndarray:
    out = np.full(close.size, np.nan)
    if lookback < 2:
        return out
    for i in range(lookback - 1, close.size):
        sl = close[i - lookback + 1:i + 1]
        hi = float(np.max(sl))
        lo = float(np.min(sl))
        span = hi - lo
        out[i] = 0.0 if span <= 0 else 40.0 * ((close[i] - (hi + lo) / 2.0) / span)
    return out


def _average(rows: list[np.ndarray]) -> np.ndarray:
    n = rows[0].size
    out = np.full(n, np.nan)
    for i in range(n):
        vals = [float(r[i]) for r in rows if math.isfinite(r[i])]
        if len(vals) == len(rows):
            out[i] = float(np.mean(vals))
    return out


def diagnose_close(close: np.ndarray, *, crypto: bool = False) -> dict[str, np.ndarray]:
    x = np.asarray(close, dtype=float)
    vol = _vol(x, stretch_lookback(VOL_WINDOW, crypto))
    ewmac_rows = []
    for fast, slow in EWMAC_PAIRS:
        ef = ema_pine(x, stretch_lookback(fast, crypto))
        es = ema_pine(x, stretch_lookback(slow, crypto))
        raw = np.full(x.size, np.nan)
        for i in range(x.size):
            if math.isfinite(ef[i]) and math.isfinite(es[i]) and math.isfinite(vol[i]) and vol[i] > 0:
                raw[i] = (ef[i] - es[i]) / vol[i]
        ewmac_rows.append(_scale(raw))
    ewmac = _average(ewmac_rows)

    breakout_rows = []
    for lookback in BREAKOUT_LOOKBACKS:
        lb = stretch_lookback(lookback, crypto)
        raw = _breakout_raw(x, lb)
        smooth = max(1, lb // 4)
        # Smooth only the valid run, matching emaOnValidRun.
        start = next((i for i, v in enumerate(raw) if math.isfinite(v)), None)
        smoothed = np.full(x.size, np.nan)
        if start is not None:
            dense = raw[start:]
            if np.all(np.isfinite(dense)):
                ema = ema_pine(dense, smooth)
                smoothed[start:] = ema
        breakout_rows.append(_scale(smoothed))
    breakout = _average(breakout_rows)

    accel_rows = []
    for horizon in ACCEL_HORIZONS:
        hz = stretch_lookback(horizon, crypto)
        raw = np.full(x.size, np.nan)
        for i in range(hz, x.size):
            if math.isfinite(ewmac[i]) and math.isfinite(ewmac[i - horizon]):
                raw[i] = ewmac[i] - ewmac[i - hz]
        accel_rows.append(raw)
    accel = _scale(_average(accel_rows))
    combined = np.full(x.size, np.nan)
    for i in range(x.size):
        if math.isfinite(ewmac[i]) and math.isfinite(breakout[i]) and math.isfinite(accel[i]):
            blended = 0.4 * ewmac[i] + 0.4 * breakout[i] + 0.2 * accel[i]
            combined[i] = max(-FORECAST_CAP, min(FORECAST_CAP, blended))
    return {"ewmac": ewmac, "breakout": breakout, "accel": accel, "combined": combined}


def posture(ewmac: float, accel: float) -> str:
    """trend / fading / cash / base / warming."""
    if not math.isfinite(ewmac) or not math.isfinite(accel):
        return "warming"
    if ewmac > EWMAC_FLAT and accel >= -ACCEL_FLAT:
        return "trend"
    if ewmac > EWMAC_FLAT and accel < -ACCEL_FLAT:
        return "fading"
    if ewmac < -EWMAC_FLAT or (abs(ewmac) <= EWMAC_FLAT and accel < -ACCEL_FLAT):
        return "cash"
    return "base"


def apply_posture(
    tema: dict[str, float],
    carver: dict[str, float],
    equity: float,
    label: str,
) -> tuple[dict[str, float], dict[str, float]]:
    """Resize today's desk targets. Does not invent names the desk did not pick."""
    if label in {"base", "warming"} or equity <= 0:
        return dict(tema), dict(carver)
    if label == "cash":
        return {}, {}
    if label == "fading":
        return (
            {k: v * FADE_MULT for k, v in tema.items()},
            {k: v * FADE_MULT for k, v in carver.items()},
        )
    # trend: same weights, more of the idle cash, capped per name and at 100% gross.
    gross = sum(tema.values()) + sum(carver.values())
    if gross <= 0:
        return {}, {}
    target = TREND_GROSS * equity
    mult = target / gross if gross < target else 1.0
    tema_s = {k: v * mult for k, v in tema.items()}
    carver_s = {k: v * mult for k, v in carver.items()}
    cap = NAME_CAP * equity
    for sym in set(tema_s) | set(carver_s):
        total = tema_s.get(sym, 0.0) + carver_s.get(sym, 0.0)
        if total > cap and total > 0:
            k = cap / total
            if sym in tema_s:
                tema_s[sym] *= k
            if sym in carver_s:
                carver_s[sym] *= k
    gross = sum(tema_s.values()) + sum(carver_s.values())
    if gross > equity and gross > 0:
        k = equity / gross
        tema_s = {s: v * k for s, v in tema_s.items()}
        carver_s = {s: v * k for s, v in carver_s.items()}
    return tema_s, carver_s


def slot_score(label: str) -> float:
    """Full slot in a trend, half slot while it is fading, otherwise cash."""
    if label == "trend":
        return 1.0
    if label == "fading":
        return FADE_MULT
    return 0.0


def ewmac_score(label: str, ewmac: float) -> float:
    if not math.isfinite(ewmac) or ewmac <= 0:
        return 0.0
    if label == "trend":
        return float(ewmac)
    if label == "fading":
        return float(ewmac) * FADE_MULT
    return 0.0


def rotation_weights(
    labels: dict[str, str],
    ewmac: dict[str, float] | None = None,
    vols: dict[str, float] | None = None,
    *,
    gross: float = ROTATION_GROSS,
    multi_cap: float = ROTATION_MULTI_CAP,
    btc_cap: float = ROTATION_BTC_CAP,
    legacy_equal: bool = False,
    legacy_single_full: bool = False,
    apply_btc_cap: bool = True,
) -> dict[str, float]:
    """Long-only weights from each class posture and EWMAC strength."""
    scores: dict[str, float] = {}
    for key, label in labels.items():
        if legacy_equal:
            score = slot_score(label)
        else:
            val = (ewmac or {}).get(key, float("nan"))
            score = ewmac_score(label, float(val)) if ewmac is not None else slot_score(label)
        if score > 0:
            scores[key] = score
    scores = {key: score for key, score in scores.items() if score > 0}
    if not scores or gross <= 0:
        return {}
    any_trend = any(labels.get(key) == "trend" for key in scores)
    budget = gross if any_trend else gross * FADE_MULT
    if legacy_equal and vols is not None and all(
        math.isfinite(vols.get(key, float("nan"))) and vols[key] > 0 for key in scores
    ):
        raw = {key: scores[key] / vols[key] for key in scores}
    else:
        raw = dict(scores)
    if legacy_single_full and len(scores) == 1:
        only = next(iter(scores))
        caps = {only: budget}
    else:
        caps = {
            key: (
                (min(multi_cap, btc_cap) if key == "crypto" and apply_btc_cap else multi_cap)
            )
            for key in scores
        }
    return _waterfill_capped(raw, budget, caps)


def _waterfill_capped(raw: dict[str, float], budget: float, caps: dict[str, float]) -> dict[str, float]:
    free = {key: value for key, value in raw.items() if value > 0}
    locked: dict[str, float] = {}
    for _ in range(len(free) + 1):
        room = budget - sum(locked.values())
        total = sum(free.values())
        if room <= 1e-12 or total <= 0 or not free:
            break
        proposed = {key: room * value / total for key, value in free.items()}
        offenders = [key for key, weight in proposed.items() if weight > caps.get(key, budget) + 1e-9]
        if not offenders:
            locked.update(proposed)
            break
        for key in offenders:
            locked[key] = caps.get(key, budget)
            free.pop(key, None)
    return {key: weight for key, weight in locked.items() if weight > 1e-8}
