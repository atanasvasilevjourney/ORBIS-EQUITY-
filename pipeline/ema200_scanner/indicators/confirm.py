"""EMA200 watch CONFIRMED trigger — bullish reversal at the ribbon (matches equity-ema-review backtest d2)."""
from __future__ import annotations

import numpy as np
import pandas as pd


def reversal_candle_mask(
    open_: pd.Series,
    high: pd.Series,
    low: pd.Series,
    close: pd.Series,
    ema: pd.Series,
    atr: pd.Series,
    *,
    touch_tolerance_atr: float = 0.25,
    hammer_wick_body: float = 2.0,
) -> pd.Series:
    """True on bars with engulfing or hammer pattern, low tests EMA zone, close >= EMA."""
    body = (close - open_).abs()
    rng = (high - low).replace(0, np.nan)
    prev_bull = close.shift(1) > open_.shift(1)
    prev_bear = close.shift(1) < open_.shift(1)
    engulf = (close > open_) & prev_bear & (open_ <= close.shift(1)) & (close >= open_.shift(1))
    lower_wick = np.minimum(open_, close) - low
    hammer = (
        (close > open_)
        & (lower_wick >= hammer_wick_body * body)
        & ((high - close) / rng <= 0.25)
    )
    touch = low <= ema + touch_tolerance_atr * atr
    held = close >= ema
    out = touch & held & (engulf | hammer)
    return out.fillna(False)


def weekly_above_mask(close: pd.Series, ema_period: int, *, ema_fn) -> pd.Series:
    """Last completed weekly close vs weekly EMA200 — forward-filled to daily (no lookahead)."""
    w = close.resample("W-FRI").last().dropna()
    if w.empty:
        return pd.Series(False, index=close.index)
    we = ema_fn(w, ema_period)
    wc_prev = w.shift(1)
    we_prev = we.shift(1)
    w_above = (wc_prev > we_prev) & wc_prev.notna() & we_prev.notna()
    daily = w_above.reindex(close.index.union(w_above.index)).ffill()
    return daily.reindex(close.index).fillna(False).astype(bool)