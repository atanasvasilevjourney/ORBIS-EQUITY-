"""Two-speed EMA bands on high / close / low (8-day markup, 21-day base)."""
from __future__ import annotations

import pandas as pd

from pipeline.ema200_scanner.indicators.ema import apply_trust_window, ema_series


def compute_ema_hlc_frame(
    ohlcv: pd.DataFrame,
    period: int,
    *,
    history_min_bars: int,
) -> pd.DataFrame:
    """EMA(high), EMA(close), EMA(low) with the same Pine seeding as EMA200."""
    high = ohlcv["high"].astype(float)
    low = ohlcv["low"].astype(float)
    close = ohlcv["close"].astype(float)
    ema_hi = apply_trust_window(ema_series(high, period), history_min_bars=history_min_bars)
    ema_mid = apply_trust_window(ema_series(close, period), history_min_bars=history_min_bars)
    ema_lo = apply_trust_window(ema_series(low, period), history_min_bars=history_min_bars)
    return pd.DataFrame(
        {
            f"ema{period}_high": ema_hi,
            f"ema{period}_close": ema_mid,
            f"ema{period}_low": ema_lo,
        },
        index=ohlcv.index,
    )