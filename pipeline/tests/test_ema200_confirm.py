import pandas as pd

from pipeline.ema200_scanner.indicators.confirm import reversal_candle_mask


def test_bullish_engulf_at_ema():
    idx = pd.date_range("2024-01-01", periods=3, freq="B")
    o = pd.Series([100.0, 99.0, 98.0], index=idx)
    h = o + 1
    l = o - 2
    c = pd.Series([99.5, 98.5, 101.0], index=idx)
    ema = pd.Series([100.0, 99.8, 99.5], index=idx)
    atr = pd.Series([2.0, 2.0, 2.0], index=idx)
    mask = reversal_candle_mask(o, h, l, c, ema, atr)
    assert bool(mask.iloc[-1])