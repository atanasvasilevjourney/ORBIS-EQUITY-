"""5/20 EMA crossover, hold, and 20-EMA retest on the right side of the turn."""
from __future__ import annotations

import numpy as np
import pandas as pd

from pipeline.ema200_scanner.indicators.ema import ema_series


def five_twenty_cross_hold_retest(
    close: pd.Series,
    low: pd.Series,
    atr: pd.Series,
    *,
    fast: int = 5,
    slow: int = 20,
    hold_bars: int = 3,
    retest_tolerance_atr: float = 0.35,
    lookback: int = 60,
) -> pd.Series:
    """True when a recent 5/20 bullish cross held and price retested the 20 EMA from above."""
    c = close.astype(float)
    lo = low.astype(float)
    ema_f = ema_series(c, fast)
    ema_s = ema_series(c, slow)
    a = atr.astype(float).replace(0, np.nan)

    cross_up = (ema_f > ema_s) & (ema_f.shift(1) <= ema_s.shift(1))
    held = c >= ema_s
    hold_ok = held.rolling(hold_bars, min_periods=hold_bars).min().astype(bool)

    touch_retest = lo <= ema_s + retest_tolerance_atr * a
    retest_ok = touch_retest & (c >= ema_s)

    recent_cross = cross_up.rolling(lookback, min_periods=1).max().astype(bool)
    recent_retest = retest_ok.rolling(5, min_periods=1).max().astype(bool)

    out = recent_cross & hold_ok & recent_retest & (ema_f > ema_s)
    return out.fillna(False)