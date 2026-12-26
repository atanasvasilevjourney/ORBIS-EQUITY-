"""8/21 EMA HLC structure states gated by broad bull regime."""
from __future__ import annotations

import numpy as np
import pandas as pd

from pipeline.ema200_scanner.rules.thresholds import edge_rule_thresholds

STRUCTURE_21_BASE = "21_EMA_BASE"
STRUCTURE_8_SURF = "8_EMA_SURF"
STRUCTURE_FIRST_8_PULLBACK = "FIRST_8_EMA_PULLBACK"


def structure_state_series(
    ohlcv: pd.DataFrame,
    ema8: pd.DataFrame,
    ema21: pd.DataFrame,
    volume: pd.Series,
    regime_bull: pd.Series | None,
    *,
    cfg: dict | None = None,
) -> pd.Series:
    """Classify each bar into one structure state (or None). Regime must be pre-aligned."""
    th = edge_rule_thresholds(cfg)
    require_bull = bool(th["structure_require_bull_regime"])
    tighten_pct = float(th["structure_band_tighten_pct"])
    pb_vol_ratio = float(th["structure_pullback_vol_ratio"])

    c = ohlcv["close"].astype(float).to_numpy()
    lo = ohlcv["low"].astype(float).to_numpy()
    hi = ohlcv["high"].astype(float).to_numpy()
    vol = volume.astype(float).to_numpy()
    vol_sma = volume.astype(float).rolling(int(th["vol_window"]), min_periods=10).mean().to_numpy()

    e8h = ema8["ema8_high"].astype(float).to_numpy()
    e8l = ema8["ema8_low"].astype(float).to_numpy()
    e8c = ema8["ema8_close"].astype(float).to_numpy()
    e21h = ema21["ema21_high"].astype(float).to_numpy()
    e21l = ema21["ema21_low"].astype(float).to_numpy()
    e21c = ema21["ema21_close"].astype(float).to_numpy()

    if regime_bull is None:
        bull = np.ones(len(c), dtype=bool)
    else:
        bull = regime_bull.reindex(ohlcv.index).fillna(False).to_numpy(dtype=bool)

    n = len(c)
    states: list[str | None] = [None] * n
    broke_out = False
    was_surfing = False
    had_first_pb = False

    band_width = e21h - e21l

    for i in range(n):
        if require_bull and not bull[i]:
            states[i] = None
            broke_out = False
            was_surfing = False
            had_first_pb = False
            continue

        if any(
            not np.isfinite(x)
            for x in (c[i], e21h[i], e21l[i], e8l[i], e8c[i])
        ):
            continue

        if not broke_out:
            if c[i] > e21h[i] and (i == 0 or c[i - 1] <= e21h[i - 1]):
                broke_out = True
            else:
                tight = False
                if i >= 10 and np.isfinite(band_width[i]) and np.isfinite(band_width[i - 10]):
                    prev_w = band_width[i - 10]
                    if prev_w > 0:
                        tight = band_width[i] <= prev_w * (1.0 - tighten_pct)
                holding_band = c[i] >= e21l[i]
                if holding_band and (tight or c[i] <= e21h[i]):
                    states[i] = STRUCTURE_21_BASE
                continue

        if not had_first_pb:
            surfing = c[i] > e8c[i] and lo[i] >= e8l[i] * 0.995
            if surfing:
                states[i] = STRUCTURE_8_SURF
                was_surfing = True
            elif was_surfing and lo[i] <= e8h[i] and c[i] <= c[max(0, i - 1)]:
                vavg = np.nanmean(vol[max(0, i - 2) : i + 1])
                vsma = vol_sma[i] if np.isfinite(vol_sma[i]) else vavg
                if vsma > 0 and vavg <= vsma * pb_vol_ratio:
                    states[i] = STRUCTURE_FIRST_8_PULLBACK
                    had_first_pb = True
        else:
            if c[i] > e8c[i] and lo[i] >= e8l[i] * 0.995:
                states[i] = STRUCTURE_8_SURF

    return pd.Series(states, index=ohlcv.index, name="ema_structure_state")