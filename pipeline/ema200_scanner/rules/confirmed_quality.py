"""Right-side-of-the-V confirmed quality bundle for EMA200 WATCH → CONFIRMED."""
from __future__ import annotations

import pandas as pd

from pipeline.ema200_scanner.rules.basing_52w import basing_above_52w_low
from pipeline.ema200_scanner.rules.crossover import five_twenty_cross_hold_retest
from pipeline.ema200_scanner.rules.thresholds import edge_rule_thresholds
from pipeline.ema200_scanner.rules.volume import sell_volume_exhaustion_ok


def confirmed_quality_mask(
    ohlcv: pd.DataFrame,
    atr: pd.Series,
    *,
    cfg: dict | None = None,
) -> pd.DataFrame:
    """Per-bar booleans for CONFIRMED quality gates (no lookahead beyond bar close)."""
    th = edge_rule_thresholds(cfg)
    open_ = ohlcv["open"].astype(float)
    close = ohlcv["close"].astype(float)
    low = ohlcv["low"].astype(float)
    volume = ohlcv["volume"].astype(float)

    crossover_retest = five_twenty_cross_hold_retest(
        close,
        low,
        atr,
        fast=int(th["fast_ema"]),
        slow=int(th["slow_ema"]),
        hold_bars=int(th["hold_bars"]),
        retest_tolerance_atr=float(th["retest_tolerance_atr"]),
        lookback=int(th["cross_lookback"]),
    )
    vol_ok = sell_volume_exhaustion_ok(
        open_,
        close,
        volume,
        vol_window=int(th["vol_window"]),
        heavy_sell_mult=float(th["heavy_sell_mult"]),
        heavy_sell_lookback=int(th["heavy_sell_lookback"]),
        max_heavy_sell_bars=int(th["max_heavy_sell_bars"]),
        extreme_down_vol_mult=float(th["extreme_down_vol_mult"]),
        extreme_down_lookback=int(th["extreme_down_lookback"]),
    )
    basing = basing_above_52w_low(
        close,
        low,
        window=int(th["low_52w_window"]),
        min_pct_above=float(th["min_pct_above_52w_low"]),
    )
    confirm_quality = crossover_retest & vol_ok & basing

    return pd.DataFrame(
        {
            "crossover_retest": crossover_retest,
            "volume_exhaustion_ok": vol_ok,
            "basing_above_52w": basing,
            "confirm_quality": confirm_quality,
        },
        index=ohlcv.index,
    )