"""Nightly feature columns for the EMA200 scanner (vectorized, no lookahead)."""
from __future__ import annotations

import numpy as np
import pandas as pd

from pipeline.compute.atr_risk import compute_atr
from pipeline.ema200_scanner.indicators.ema import apply_trust_window, ema_series
from pipeline.ema200_scanner.indicators.confirm import reversal_candle_mask, weekly_above_mask
from pipeline.ema200_scanner.indicators.ribbon import ribbon_dist_atr
from pipeline.ema200_scanner.rules.basing_52w import recent_swing_low
from pipeline.ema200_scanner.rules.confirmed_quality import confirmed_quality_mask
from pipeline.ema200_scanner.rules.ema_hlc import compute_ema_hlc_frame
from pipeline.ema200_scanner.rules.structure import structure_state_series
from pipeline.ema200_scanner.rules.thresholds import edge_rule_thresholds


def _days_above(close: pd.Series, ema: pd.Series) -> pd.Series:
    """Consecutive prior closes strictly above EMA (excludes current bar)."""
    above = (close.shift(1) > ema.shift(1)).astype(float)
    groups = (~above.astype(bool)).cumsum()
    streak = above.groupby(groups).cumsum()
    return streak.fillna(0).astype(int)


def compute_regime(benchmark_close: pd.Series, ema_period: int, history_min_bars: int) -> pd.Series:
    """``bull`` when benchmark close >= its EMA200; else ``bear``."""
    ema = apply_trust_window(
        ema_series(benchmark_close, ema_period),
        history_min_bars=history_min_bars,
    )
    regime = np.where(
        benchmark_close >= ema,
        "bull",
        "bear",
    )
    out = pd.Series(regime, index=benchmark_close.index, name="regime")
    out[ema.isna()] = None
    return out


def compute_features_frame(
    ohlcv: pd.DataFrame,
    *,
    ema_period: int,
    atr_period: int,
    history_min_bars: int,
    slope_lookback: int,
    regime: str | None = None,
    regime_series: pd.Series | None = None,
    above60_min: float = 0.6,
    confirm_touch_tolerance_atr: float = 0.25,
    confirm_hammer_wick_body: float = 2.0,
    cfg: dict | None = None,
) -> pd.DataFrame:
    """Build feature columns for one symbol. Uses only data through each bar close."""
    df = ohlcv.sort_index().copy()
    close = df["close"].astype(float)
    ema_raw = ema_series(close, ema_period)
    ema = apply_trust_window(ema_raw, history_min_bars=history_min_bars)
    ema_high_raw = ema_series(df["high"].astype(float), ema_period)
    ema_high = apply_trust_window(ema_high_raw, history_min_bars=history_min_bars)
    ema_low_raw = ema_series(df["low"].astype(float), ema_period)
    ema_low = apply_trust_window(ema_low_raw, history_min_bars=history_min_bars)

    atr = compute_atr(df, period=atr_period)
    vol_sma = df["volume"].astype(float).rolling(20, min_periods=20).mean()
    rvol = df["volume"].astype(float) / vol_sma.replace(0, np.nan)

    ema_lag = ema.shift(slope_lookback)
    slope = (ema - ema_lag) / ema_lag.replace(0, np.nan)

    dist_atr = (close - ema) / atr.replace(0, np.nan)
    ribbon_dist = ribbon_dist_atr(close, ema, ema_high, atr)
    days_above = _days_above(close, ema)
    above60 = (close > ema).astype(float).rolling(60, min_periods=60).mean()

    open_ = df["open"].astype(float)
    high = df["high"].astype(float)
    low = df["low"].astype(float)

    reversal = reversal_candle_mask(
        open_,
        high,
        low,
        close,
        ema,
        atr,
        touch_tolerance_atr=confirm_touch_tolerance_atr,
        hammer_wick_body=confirm_hammer_wick_body,
    )
    watch = (
        (ribbon_dist.abs() <= 1.5)
        & (close >= ema)
        & (days_above >= 20)
        & (slope > 0)
        & (above60 >= above60_min)
    )
    confirm_reversal = watch & reversal
    weekly_above = weekly_above_mask(close, ema_period, ema_fn=ema_series)

    th = edge_rule_thresholds(cfg)
    quality = confirmed_quality_mask(df, atr, cfg=cfg)
    ema8 = compute_ema_hlc_frame(
        df, int(th["ema_fast_band"]), history_min_bars=history_min_bars
    )
    ema21 = compute_ema_hlc_frame(
        df, int(th["ema_slow_band"]), history_min_bars=history_min_bars
    )
    if regime_series is not None and not regime_series.empty:
        regime_col = regime_series.reindex(df.index).ffill()
        regime_bull = regime_col == "bull"
    elif regime is not None:
        regime_col = str(regime)
        regime_bull = pd.Series(str(regime) == "bull", index=df.index)
    else:
        regime_col = None
        regime_bull = None
    structure = structure_state_series(
        df, ema8, ema21, df["volume"].astype(float), regime_bull, cfg=cfg
    )
    swing_low = recent_swing_low(
        low, lookback=int(th["swing_low_lookback"])
    )

    out = pd.DataFrame(
        {
            "close": close,
            "ema200": ema,
            "ema200_high": ema_high,
            "ema200_low": ema_low,
            "ema200_slope": slope,
            "atr14": atr,
            "dist_atr": dist_atr,
            "ribbon_dist_atr": ribbon_dist,
            "rvol": rvol,
            "days_above": days_above,
            "above60": above60,
            "confirm_reversal": confirm_reversal,
            "weekly_above": weekly_above,
            "crossover_retest": quality["crossover_retest"],
            "volume_exhaustion_ok": quality["volume_exhaustion_ok"],
            "basing_above_52w": quality["basing_above_52w"],
            "confirm_quality": quality["confirm_quality"],
            "ema_structure_state": structure,
            "swing_low": swing_low,
            "ema8_low": ema8[f"ema{int(th['ema_fast_band'])}_low"],
            "ema21_low": ema21[f"ema{int(th['ema_slow_band'])}_low"],
            "regime": regime_col,
        },
        index=df.index,
    )
    return out
