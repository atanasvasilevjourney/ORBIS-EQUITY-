"""Mirror of src/lib/strategy920.ts for offline tests."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Literal

import numpy as np
import pandas as pd

from pipeline.ema200_scanner.indicators.ema import ema_pine
from pipeline.strategy_920_scanner.config.loader import load_config

Side = Literal["long", "short"]
Phase = Literal["at_20", "bounce", "approach", "failed"]


@dataclass(frozen=True)
class ScanParams:
    min_trend_bars: int = 8
    min_trend_alignment: float = 0.62
    min_advance_pct: float = 0.35
    ema20_touch_tol_pct: float = 0.18
    vwap_confluence_pct: float = 0.25
    max_consolidation_bars: int = 10
    consolidation_range_pct: float = 0.22


def params_from_config(cfg: dict | None = None) -> ScanParams:
    cfg = cfg or load_config()
    pb = cfg.get("pullback") or {}
    return ScanParams(
        min_trend_bars=int(pb.get("min_trend_bars", 8)),
        min_trend_alignment=float(pb.get("min_trend_alignment", 0.62)),
        min_advance_pct=float(pb.get("min_advance_pct", 0.35)),
        ema20_touch_tol_pct=float(pb.get("ema20_touch_tol_pct", 0.18)),
        vwap_confluence_pct=float(pb.get("vwap_confluence_pct", 0.25)),
        max_consolidation_bars=int(pb.get("max_consolidation_bars", 10)),
        consolidation_range_pct=float(pb.get("consolidation_range_pct", 0.22)),
    )


def _session_vwap(df: pd.DataFrame) -> np.ndarray:
    tp = (df["high"].astype(float) + df["low"].astype(float) + df["close"].astype(float)) / 3.0
    vol = df["volume"].fillna(0).astype(float).values if "volume" in df.columns else np.ones(len(df))
    dates = pd.to_datetime(df["time"], unit="s", utc=True).dt.tz_convert("America/New_York").dt.date
    out = np.full(len(df), np.nan)
    for d in pd.unique(dates):
        mask = dates == d
        idx = np.where(mask)[0]
        cum_pv = 0.0
        cum_v = 0.0
        last = np.nan
        for i in idx:
            v = float(vol[i])
            if v > 0:
                cum_pv += float(tp.iloc[i]) * v
                cum_v += v
                last = cum_pv / cum_v
            out[i] = last
    return out


def scan_frame(df: pd.DataFrame, params: ScanParams | None = None) -> dict[str, Any] | None:
    """Scan latest session on a 2m/5m OHLCV frame (time = unix seconds)."""
    params = params or params_from_config()
    if len(df) < 28:
        return None
    close = df["close"].astype(float).values
    ema9 = ema_pine(close, 9)
    ema20 = ema_pine(close, 20)
    vwap = _session_vwap(df)

    ts = pd.to_datetime(df["time"], unit="s", utc=True).dt.tz_convert("America/New_York")
    last_date = ts.iloc[-1].date()
    rth = (
        (ts.dt.date == last_date)
        & (ts.dt.hour * 60 + ts.dt.minute >= 9 * 60 + 30)
        & (ts.dt.hour * 60 + ts.dt.minute < 16 * 60)
    )
    idxs = np.where(rth.values)[0]
    if len(idxs) < params.min_trend_bars + 4:
        return None

    last_i = int(idxs[-1])
    e9 = ema9[last_i]
    e20 = ema20[last_i]
    if np.isnan(e9) or np.isnan(e20):
        return None

    side: Side = "long" if e9 >= e20 else "short"
    local_end = len(idxs) - 1
    swing_local = local_end
    if side == "long":
        peak = -np.inf
        for j in range(local_end):
            gi = int(idxs[j])
            if float(df["high"].iloc[gi]) > peak:
                peak = float(df["high"].iloc[gi])
                swing_local = j
    else:
        trough = np.inf
        for j in range(local_end):
            gi = int(idxs[j])
            if float(df["low"].iloc[gi]) < trough:
                trough = float(df["low"].iloc[gi])
                swing_local = j

    trend_start = max(0, swing_local - max(params.min_trend_bars, 6))
    aligned = trend_count = 0
    for j in range(trend_start, swing_local + 1):
        gi = int(idxs[j])
        a, b = ema9[gi], ema20[gi]
        if np.isnan(a) or np.isnan(b):
            continue
        trend_count += 1
        c = float(df["close"].iloc[gi])
        if side == "long" and a > b and c >= b:
            aligned += 1
        if side == "short" and a < b and c <= b:
            aligned += 1
    if trend_count < params.min_trend_bars:
        return None
    if aligned / trend_count < params.min_trend_alignment:
        return None

    swing_gi = int(idxs[swing_local])
    swing_px = float(df["high"].iloc[swing_gi]) if side == "long" else float(df["low"].iloc[swing_gi])
    start_gi = int(idxs[trend_start])
    start_px = float(df["close"].iloc[start_gi])
    advance = (
        ((swing_px - start_px) / start_px) * 100
        if side == "long"
        else ((start_px - swing_px) / start_px) * 100
    )
    if advance < params.min_advance_pct:
        return None

    pull_gi = int(idxs[local_end])
    touch_px = float(df["low"].iloc[pull_gi]) if side == "long" else float(df["high"].iloc[pull_gi])
    dist = abs(touch_px - e20) / abs(e20) * 100
    touched = dist <= params.ema20_touch_tol_pct
    near = dist <= params.ema20_touch_tol_pct * 2.2
    broke = (
        float(df["close"].iloc[pull_gi]) < e20 * (1 - params.ema20_touch_tol_pct / 100)
        if side == "long"
        else float(df["close"].iloc[pull_gi]) > e20 * (1 + params.ema20_touch_tol_pct / 100)
    )

    if broke:
        phase: Phase = "failed"
    elif touched:
        phase = "at_20"
    elif near:
        phase = "approach"
    else:
        return None

    vwap_now = float(vwap[last_i]) if not np.isnan(vwap[last_i]) else None
    vwap_near = vwap_now is not None and abs(vwap_now - e20) / abs(e20) * 100 <= params.vwap_confluence_pct

    score = 40 + min(25, advance * 3) + (aligned / trend_count) * 20
    if touched:
        score += 12
    if vwap_near:
        score += 10
    if side == "long":
        score += 4
    if phase == "failed":
        score -= 30
    score = float(np.clip(score, 0, 100))

    return {
        "side": side,
        "phase": phase,
        "score": score,
        "advance_pct": advance,
        "dist_to_ema20_pct": dist,
        "vwap_near_20": vwap_near,
        "ema9": float(e9),
        "ema20": float(e20),
        "close": float(df["close"].iloc[last_i]),
    }