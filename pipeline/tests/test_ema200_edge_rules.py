"""Unit tests for reorganized EMA200 edge rules."""
import numpy as np
import pandas as pd

from pipeline.ema200_scanner.rules.crossover import five_twenty_cross_hold_retest
from pipeline.ema200_scanner.rules.volume import sell_volume_exhaustion_ok
from pipeline.ema200_scanner.watchlist import classify_setup


def _watch_row(**overrides):
    base = {
        "symbol": "AMZN",
        "dist_atr": 0.3,
        "ribbon_dist_atr": 0.3,
        "close": 250.0,
        "ema200": 248.0,
        "days_above": 25,
        "above60": 0.95,
        "ema200_slope": 0.001,
        "confirm_reversal": False,
        "confirm_quality": True,
        "crossover_retest": True,
        "weekly_above": True,
    }
    base.update(overrides)
    return base


def test_crossover_retest_on_uptrend_with_pullback_touch():
    idx = pd.bdate_range("2024-01-01", periods=120)
    close = pd.Series(np.concatenate([np.full(40, 50.0), np.linspace(50, 90, 80)]), index=idx)
    low = close - 1.0
    low.iloc[-3:] = close.iloc[-3:] - 3.0
    atr = pd.Series(2.5, index=idx)
    mask = five_twenty_cross_hold_retest(close, low, atr, lookback=90)
    assert bool(mask.any())


def test_heavy_sell_volume_fails_exhaustion_filter():
    n = 40
    idx = pd.bdate_range("2024-01-01", periods=n)
    o = pd.Series(100.0, index=idx)
    c = pd.Series(99.0, index=idx)
    v = pd.Series(1_000_000.0, index=idx)
    v.iloc[-5:] = 5_000_000.0
    ok = sell_volume_exhaustion_ok(o, c, v)
    assert not bool(ok.iloc[-1])


def test_crossover_alone_confirmed_with_quality():
    assert classify_setup(_watch_row(confirm_reversal=False, crossover_retest=True)) == "CONFIRMED"