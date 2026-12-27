"""Offline tests for 9/20 intraday scanner."""

import numpy as np
import pandas as pd

from pipeline.strategy_920_scanner.signals.scan import ScanParams, scan_frame


def _warmup(n: int, start: float = 98.0) -> pd.DataFrame:
    rows = []
    t0 = int(pd.Timestamp("2026-06-01 09:30", tz="America/New_York").timestamp())
    px = start
    for i in range(n):
        px += 0.02
        rows.append(
            {
                "time": t0 + i * 120,
                "open": px,
                "high": px + 0.05,
                "low": px - 0.03,
                "close": px,
                "volume": 5000,
            }
        )
    return pd.DataFrame(rows)


def _session_trend() -> pd.DataFrame:
    t0 = int(pd.Timestamp("2026-06-02 09:30", tz="America/New_York").timestamp())
    rows = []
    px = 100.0
    for i in range(14):
        c = px + 0.35
        rows.append(
            {
                "time": t0 + i * 120,
                "open": px,
                "high": c + 0.08,
                "low": px - 0.02,
                "close": c,
                "volume": 10000,
            }
        )
        px = c
    peak = px
    rows.append({"time": t0 + 14 * 120, "open": peak, "high": peak + 0.05, "low": peak - 0.55, "close": peak - 0.4, "volume": 10000})
    rows.append({"time": t0 + 15 * 120, "open": peak - 0.4, "high": peak - 0.12, "low": peak - 2.2, "close": peak - 1.55, "volume": 10000})
    return pd.DataFrame(rows)


def test_bullish_pullback_detected():
    df = pd.concat([_warmup(40), _session_trend()], ignore_index=True)
    hit = scan_frame(df, ScanParams(min_trend_bars=6, min_advance_pct=0.2))
    assert hit is not None
    assert hit["side"] == "long"
    assert hit["phase"] in ("at_20", "approach", "bounce")


def test_chop_returns_none():
    t0 = int(pd.Timestamp("2026-06-02 09:30", tz="America/New_York").timestamp())
    rows = []
    for i in range(18):
        wobble = 0.4 if i % 2 == 0 else -0.4
        c = 50 + wobble
        rows.append(
            {
                "time": t0 + i * 120,
                "open": c,
                "high": c + 0.2,
                "low": c - 0.2,
                "close": c,
                "volume": 1000,
            }
        )
    df = pd.concat([_warmup(30), pd.DataFrame(rows)], ignore_index=True)
    assert scan_frame(df) is None