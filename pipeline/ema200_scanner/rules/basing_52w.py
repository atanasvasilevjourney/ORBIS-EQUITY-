"""Structural basing filter — avoid fresh breakdowns near the 52-week low."""
from __future__ import annotations

import pandas as pd


def basing_above_52w_low(
    close: pd.Series,
    low: pd.Series,
    *,
    window: int = 252,
    min_pct_above: float = 0.05,
) -> pd.Series:
    low_52 = low.astype(float).rolling(window, min_periods=int(window * 0.6)).min()
    floor = low_52 * (1.0 + min_pct_above)
    return (close.astype(float) >= floor).fillna(False)


def recent_swing_low(low: pd.Series, *, lookback: int = 20) -> pd.Series:
    """Trailing swing low for structural stops (excludes current bar)."""
    return low.astype(float).shift(1).rolling(lookback, min_periods=max(5, lookback // 4)).min()