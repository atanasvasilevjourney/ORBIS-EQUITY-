"""Sell-volume exhaustion — exclude heavy ongoing distribution; allow dried-up pullbacks."""
from __future__ import annotations

import numpy as np
import pandas as pd


def sell_volume_exhaustion_ok(
    open_: pd.Series,
    close: pd.Series,
    volume: pd.Series,
    *,
    vol_window: int = 20,
    heavy_sell_mult: float = 1.75,
    heavy_sell_lookback: int = 15,
    max_heavy_sell_bars: int = 2,
    extreme_down_vol_mult: float = 3.0,
    extreme_down_lookback: int = 5,
) -> pd.Series:
    """True when selling pressure is not still expanding on heavy down-volume."""
    o = open_.astype(float)
    c = close.astype(float)
    v = volume.astype(float)
    vol_sma = v.rolling(vol_window, min_periods=vol_window).mean().replace(0, np.nan)

    down = c < o
    heavy_down = down & (v > heavy_sell_mult * vol_sma)
    heavy_count = heavy_down.rolling(heavy_sell_lookback, min_periods=1).sum()

    extreme = down & (v > extreme_down_vol_mult * vol_sma)
    recent_extreme = extreme.rolling(extreme_down_lookback, min_periods=1).max().astype(bool)

    pullback_dry = v.rolling(3, min_periods=1).mean() < vol_sma * 0.9
    not_heavy_cluster = heavy_count <= max_heavy_sell_bars

    ok = not_heavy_cluster & (~recent_extreme | pullback_dry)
    return ok.fillna(False)