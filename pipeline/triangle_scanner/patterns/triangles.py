"""Triangle pattern detection — ascending, descending, and symmetrical.

Ported conceptually from pillai-amal/Ascending_Triangle_Breakout_using_Python,
with volume-confirmed breakouts (≥1.5× 20-bar average) and a measured-move target.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Literal

import numpy as np
import pandas as pd

PatternType = Literal["ascending", "descending", "symmetrical"]
PatternStatus = Literal["forming", "breakout_up", "breakout_down", "probe_up", "probe_down"]


@dataclass(frozen=True)
class TriangleConfig:
    lookback_bars: int = 80
    swing_order: int = 3
    min_swing_points: int = 2
    flat_tolerance_pct: float = 1.8
    min_slope_pct_per_bar: float = 0.02
    max_slope_pct_per_bar: float = 2.5
    breakout_buffer_pct: float = 0.15
    volume_confirm_multiple: float = 1.5


def _cfg_from_dict(d: dict) -> TriangleConfig:
    return TriangleConfig(
        lookback_bars=int(d.get("lookback_bars", 80)),
        swing_order=int(d.get("swing_order", 3)),
        min_swing_points=int(d.get("min_swing_points", 2)),
        flat_tolerance_pct=float(d.get("flat_tolerance_pct", 1.8)),
        min_slope_pct_per_bar=float(d.get("min_slope_pct_per_bar", 0.02)),
        max_slope_pct_per_bar=float(d.get("max_slope_pct_per_bar", 2.5)),
        breakout_buffer_pct=float(d.get("breakout_buffer_pct", 0.15)),
        volume_confirm_multiple=float(d.get("volume_confirm_multiple", 1.5)),
    )


def swing_points(series: pd.Series, order: int, kind: Literal["high", "low"]) -> list[tuple[int, float]]:
    vals = series.astype(float).to_numpy()
    n = len(vals)
    out: list[tuple[int, float]] = []
    if n < order * 2 + 1:
        return out
    for i in range(order, n - order):
        window = vals[i - order : i + order + 1]
        v = vals[i]
        if kind == "high" and v == np.nanmax(window) and v > np.nanmin(window):
            out.append((i, float(v)))
        elif kind == "low" and v == np.nanmin(window) and v < np.nanmax(window):
            out.append((i, float(v)))
    return out


def _flat_enough(values: list[float], tol_pct: float) -> bool:
    if len(values) < 2:
        return False
    avg = float(np.mean(values))
    if avg <= 0:
        return False
    spread_pct = (max(values) - min(values)) / avg * 100.0
    return spread_pct <= tol_pct


def _slope_pct_per_bar(indices: list[int], values: list[float]) -> float | None:
    if len(indices) < 2:
        return None
    x = np.array(indices, dtype=float)
    y = np.array(values, dtype=float)
    slope = float(np.polyfit(x, y, 1)[0])
    mid = float(np.mean(y))
    if mid <= 0:
        return None
    return slope / mid * 100.0


def _line_value(i0: int, p0: float, i1: int, p1: float, at: int) -> float:
    if i1 == i0:
        return p0
    slope = (p1 - p0) / (i1 - i0)
    return p0 + slope * (at - i0)


def _volume_stats(window: pd.DataFrame, last_i: int, multiple: float) -> tuple[float | None, bool]:
    if "volume" not in window.columns:
        return None, False
    last = float(window["volume"].iloc[last_i]) if pd.notna(window["volume"].iloc[last_i]) else 0.0
    prior = window["volume"].iloc[max(0, last_i - 20) : last_i].astype(float)
    prior = prior[prior > 0]
    if prior.empty or last <= 0:
        return None, False
    avg = float(prior.mean())
    if avg <= 0:
        return None, False
    ratio = last / avg
    return ratio, ratio >= multiple


def _classify(
    last_close: float,
    prev_close: float,
    res_now: float,
    res_prev: float,
    support_now: float,
    support_prev: float,
    buffer: float,
    vol_ratio: float | None,
    vol_ok: bool,
) -> PatternStatus:
    up = last_close > res_now + buffer and prev_close <= res_prev + buffer
    down = last_close < support_now - buffer and prev_close >= support_prev - buffer
    if not up and not down:
        return "forming"
    if up:
        return "breakout_up" if vol_ok else "probe_up"
    return "breakout_down" if vol_ok else "probe_down"


def _plan(status: PatternStatus, close: float, resistance: float, support: float, last_hi: float, last_lo: float) -> dict[str, float | None]:
    height = abs(resistance - support)
    if height <= 0:
        return {"height": None, "target": None, "stop": None, "rr": None}
    long_side = status in ("breakout_up", "probe_up") or close >= (resistance + support) / 2
    target = resistance + height if long_side else support - height
    stop = last_lo if long_side else last_hi
    risk = abs(close - stop)
    reward = abs(target - close)
    rr = reward / risk if risk > 1e-9 and reward > 0 else None
    return {
        "height": round(height, 4),
        "target": round(target, 4),
        "stop": round(stop, 4),
        "rr": None if rr is None else round(rr, 2),
    }


def _geometry(
    dates: list[str],
    last_i: int,
    support: tuple[int, float, int, float],
    resistance: tuple[int, float, int, float],
) -> dict[str, Any]:
    si0, sp0, si1, sp1 = support
    ri0, rp0, ri1, rp1 = resistance
    sup_end = _line_value(si0, sp0, si1, sp1, last_i)
    res_end = _line_value(ri0, rp0, ri1, rp1, last_i)
    return {
        "window": {"from": dates[0], "to": dates[-1]},
        "support": {
            "from": dates[si0],
            "to": dates[last_i],
            "price": round(sup_end, 4),
            "price_start": round(sp0, 4),
            "price_end": round(sup_end, 4),
        },
        "resistance": {
            "from": {"time": dates[ri0], "price": round(rp0, 4)},
            "to": {"time": dates[last_i], "price": round(res_end, 4)},
        },
    }


def _pack(
    pattern: PatternType,
    status: PatternStatus,
    score: float,
    resistance: float,
    support: float,
    geom: dict[str, Any],
    last_close: float,
    vol_ratio: float | None,
    vol_ok: bool,
    last_hi: float,
    last_lo: float,
    res_slope: float,
    sup_slope: float,
) -> dict[str, Any]:
    plan = _plan(status, last_close, resistance, support, last_hi, last_lo)
    boost = 12.0 if vol_ok else 0.0
    rr_penalty = 10.0 if plan["rr"] is not None and plan["rr"] < 1.2 else 0.0
    geom = {
        **geom,
        "target": plan["target"],
        "stop": plan["stop"],
        "height": plan["height"],
        "rr": plan["rr"],
        "volume_ratio": None if vol_ratio is None else round(vol_ratio, 3),
        "volume_confirmed": vol_ok,
    }
    return {
        "pattern_type": pattern,
        "status": status,
        "score": round(min(100.0, max(0.0, score + boost - rr_penalty)), 2),
        "resistance_price": round(resistance, 4),
        "support_price": round(support, 4),
        "resistance_slope_pct_per_bar": round(res_slope, 4),
        "support_slope_pct_per_bar": round(sup_slope, 4),
        "geometry": geom,
        "close": round(last_close, 4),
        "volume_ratio": None if vol_ratio is None else round(vol_ratio, 3),
        "volume_confirmed": vol_ok,
        "target": plan["target"],
        "stop": plan["stop"],
        "height": plan["height"],
        "rr": plan["rr"],
    }


def detect_triangle(
    df: pd.DataFrame,
    pattern: PatternType,
    cfg: TriangleConfig | dict | None = None,
) -> dict[str, Any] | None:
    """Return latest triangle snapshot on the last bar, or None."""
    c = _cfg_from_dict(cfg) if isinstance(cfg, dict) else (cfg or TriangleConfig())
    if df is None or df.empty:
        return None
    d = df.copy()
    if "date" in d.columns:
        d = d.sort_values("date")
        dates = [str(x)[:10] for x in d["date"].tolist()]
    else:
        d = d.sort_index()
        dates = [str(x)[:10] for x in d.index.tolist()]
    if len(d) < c.lookback_bars:
        return None

    window = d.iloc[-c.lookback_bars :].reset_index(drop=True)
    dates_w = dates[-c.lookback_bars :]
    high = window["high"].astype(float)
    low = window["low"].astype(float)
    close = window["close"].astype(float)
    n = len(window)
    last_i = n - 1
    last_close = float(close.iloc[-1])
    prev_close = float(close.iloc[-2]) if n > 1 else last_close
    vol_ratio, vol_ok = _volume_stats(window, last_i, c.volume_confirm_multiple)

    sh = swing_points(high, c.swing_order, "high")
    sl = swing_points(low, c.swing_order, "low")
    if len(sh) < c.min_swing_points or len(sl) < c.min_swing_points:
        return None

    if pattern == "symmetrical":
        highs_pts = sh[-c.min_swing_points :]
        lows_pts = sl[-c.min_swing_points :]
        slope_hi = _slope_pct_per_bar([i for i, _ in highs_pts], [p for _, p in highs_pts])
        slope_lo = _slope_pct_per_bar([i for i, _ in lows_pts], [p for _, p in lows_pts])
        if (
            slope_hi is None
            or slope_lo is None
            or slope_hi > -c.min_slope_pct_per_bar
            or slope_hi < -c.max_slope_pct_per_bar
            or slope_lo < c.min_slope_pct_per_bar
            or slope_lo > c.max_slope_pct_per_bar
        ):
            return None
        hi0, hi1 = highs_pts[0], highs_pts[-1]
        lo0, lo1 = lows_pts[0], lows_pts[-1]
        resistance_now = _line_value(hi0[0], hi0[1], hi1[0], hi1[1], last_i)
        resistance_prev = _line_value(hi0[0], hi0[1], hi1[0], hi1[1], last_i - 1)
        support_now = _line_value(lo0[0], lo0[1], lo1[0], lo1[1], last_i)
        support_prev = _line_value(lo0[0], lo0[1], lo1[0], lo1[1], last_i - 1)
        if not (resistance_now > support_now):
            return None
        buffer = resistance_now * c.breakout_buffer_pct / 100.0
        status = _classify(
            last_close, prev_close, resistance_now, resistance_prev, support_now, support_prev, buffer, vol_ratio, vol_ok
        )
        score = min(100.0, 42.0 + abs(slope_hi) * 6.0 + slope_lo * 6.0 + len(highs_pts) * 4.0)
        geom = _geometry(dates_w, last_i, (lo0[0], lo0[1], lo1[0], lo1[1]), (hi0[0], hi0[1], hi1[0], hi1[1]))
        return _pack(
            "symmetrical", status, score, resistance_now, support_now, geom, last_close, vol_ratio, vol_ok, hi1[1], lo1[1], slope_hi, slope_lo
        )

    if pattern == "ascending":
        max_hi = max(p for _, p in sh)
        tol = c.flat_tolerance_pct / 100.0
        highs = [(i, p) for i, p in sh if p >= max_hi * (1.0 - tol)]
        if len(highs) < c.min_swing_points:
            return None
        highs = highs[-c.min_swing_points :]
        if not _flat_enough([p for _, p in highs], c.flat_tolerance_pct):
            return None
        lo_min = float(low.min())
        lo_span = float(low.max() - lo_min)
        lo_cut = lo_min + lo_span * 0.35 if lo_span > 0 else lo_min
        sig_lows = [(i, p) for i, p in sl if p >= lo_cut]
        if len(sig_lows) < c.min_swing_points:
            return None
        slope = _slope_pct_per_bar([i for i, _ in sig_lows], [p for _, p in sig_lows])
        if slope is None or slope < c.min_slope_pct_per_bar or slope > c.max_slope_pct_per_bar:
            return None
        lows = sig_lows[-c.min_swing_points :]
        lo0, lo1 = lows[0], lows[-1]
        hi0, hi1 = highs[0], highs[-1]
        resistance = float(np.mean([p for _, p in highs]))
        support_now = _line_value(lo0[0], lo0[1], lo1[0], lo1[1], last_i)
        support_prev = _line_value(lo0[0], lo0[1], lo1[0], lo1[1], last_i - 1)
        buffer = resistance * c.breakout_buffer_pct / 100.0
        status = _classify(
            last_close, prev_close, resistance, resistance, support_now, support_prev, buffer, vol_ratio, vol_ok
        )
        score = min(100.0, 40.0 + slope * 8.0 + len(highs) * 5.0)
        geom = _geometry(dates_w, last_i, (lo0[0], lo0[1], lo1[0], lo1[1]), (hi0[0], resistance, hi1[0], resistance))
        return _pack("ascending", status, score, resistance, support_now, geom, last_close, vol_ratio, vol_ok, hi1[1], lo1[1], 0.0, slope)

    min_lo = min(p for _, p in sl)
    tol = c.flat_tolerance_pct / 100.0
    lows_pts = [(i, p) for i, p in sl if p <= min_lo * (1.0 + tol)]
    if len(lows_pts) < c.min_swing_points:
        return None
    lows_pts = lows_pts[-c.min_swing_points :]
    if not _flat_enough([p for _, p in lows_pts], c.flat_tolerance_pct):
        return None
    hi_max = float(high.max())
    hi_span = float(high.max() - high.min())
    hi_cut = hi_max - hi_span * 0.35 if hi_span > 0 else hi_max
    sig_highs = [(i, p) for i, p in sh if p >= hi_cut]
    if len(sig_highs) < c.min_swing_points:
        return None
    slope_hi = _slope_pct_per_bar([i for i, _ in sig_highs], [p for _, p in sig_highs])
    highs_pts = sig_highs[-c.min_swing_points :]
    if slope_hi is None or slope_hi > -c.min_slope_pct_per_bar or slope_hi < -c.max_slope_pct_per_bar:
        return None
    lo0, lo1 = lows_pts[0], lows_pts[-1]
    hi0, hi1 = highs_pts[0], highs_pts[-1]
    support = float(np.mean([p for _, p in lows_pts]))
    resistance_now = _line_value(hi0[0], hi0[1], hi1[0], hi1[1], last_i)
    resistance_prev = _line_value(hi0[0], hi0[1], hi1[0], hi1[1], last_i - 1)
    buffer = resistance_now * c.breakout_buffer_pct / 100.0
    status = _classify(
        last_close, prev_close, resistance_now, resistance_prev, support, support, buffer, vol_ratio, vol_ok
    )
    score = min(100.0, 40.0 + abs(slope_hi) * 8.0 + len(highs_pts) * 5.0)
    geom = _geometry(dates_w, last_i, (lo0[0], support, lo1[0], support), (hi0[0], hi0[1], hi1[0], hi1[1]))
    return _pack(
        "descending", status, score, resistance_now, support, geom, last_close, vol_ratio, vol_ok, hi1[1], lo1[1], slope_hi, 0.0
    )


def scan_frame(df: pd.DataFrame, cfg: dict) -> list[dict[str, Any]]:
    """Evaluate pattern types on the latest bar."""
    tc = _cfg_from_dict(cfg)
    out: list[dict[str, Any]] = []
    for p in ("ascending", "descending", "symmetrical"):
        hit = detect_triangle(df, p, tc)
        if hit:
            out.append(hit)
    return out
