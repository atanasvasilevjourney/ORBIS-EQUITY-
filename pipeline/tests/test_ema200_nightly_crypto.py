"""EMA200 nightly must not touch Binance when universe.include_crypto is false."""
from __future__ import annotations

from unittest.mock import MagicMock, patch

import pandas as pd
import pytest

from pipeline.ema200_scanner.jobs import nightly as nightly_mod


def _minimal_cfg(*, include_crypto: bool) -> dict:
    return {
        "universe": {"include_crypto": include_crypto},
        "regime": {"equity_benchmark": "SPY", "crypto_benchmark": "BTC/USDT"},
        "ema_period": 200,
        "atr_period": 14,
        "history_min_bars": 200,
        "trend": {"slope_lookback": 20},
        "watchlist": {"above60_min": 0.6},
        "confirm": {"touch_tolerance_atr": 0.25, "hammer_wick_body": 2.0},
        "nightly": {
            "min_history_bars": 250,
            "ema_warmup_bars": 300,
            "feature_history_bars": 2,
            "max_vendor_backfill_symbols": 0,
            "missing_data_abort_pct": 50.0,
            "time_budget_sec": 120.0,
        },
    }


def _fake_ohlcv(n: int = 260) -> pd.DataFrame:
    idx = pd.date_range("2024-01-01", periods=n, freq="D")
    close = pd.Series(100.0 + (pd.RangeIndex(n) * 0.05), index=idx)
    return pd.DataFrame(
        {
            "open": close,
            "high": close + 1,
            "low": close - 1,
            "close": close,
            "volume": 1_000_000.0,
        },
        index=idx,
    )


@patch.object(nightly_mod, "fetch_crypto_ohlcv")
@patch.object(nightly_mod, "load_config")
@patch.object(nightly_mod, "sync_ema200_universe")
@patch.object(nightly_mod, "fetch_all")
@patch.object(nightly_mod, "load_prices_dataframe")
@patch.object(nightly_mod, "compute_features_frame")
@patch.object(nightly_mod, "flag_phantom_split_moves", return_value=[])
def test_nightly_skips_crypto_when_disabled(
    _phantom,
    mock_features,
    mock_load_prices,
    mock_fetch_all,
    _sync,
    mock_load_config,
    mock_crypto,
):
    mock_load_config.return_value = _minimal_cfg(include_crypto=False)
    mock_fetch_all.return_value = [{"symbol": "AAPL", "asset_class": "equity", "active": True}]
    mock_load_prices.return_value = _fake_ohlcv()
    mock_features.return_value = mock_load_prices.return_value.assign(
        ema200=100.0,
        ema200_high=101.0,
        ema200_low=99.0,
        ema200_slope=0.01,
        atr14=2.0,
        dist_atr=0.1,
        ribbon_dist_atr=0.5,
        rvol=1.0,
        days_above=25,
        above60=0.8,
        confirm_reversal=False,
        weekly_above=True,
    )

    sb = MagicMock()
    table = MagicMock()
    sb.table.return_value = table
    table.upsert.return_value.execute.return_value = None

    result = nightly_mod.run_nightly(sb=sb)

    mock_crypto.assert_not_called()
    assert result["upserted"] >= 1
    sb.table.assert_any_call("ema200_features")


@patch.object(nightly_mod, "fetch_crypto_ohlcv", side_effect=RuntimeError("binance 451 restricted"))
@patch.object(nightly_mod, "load_config")
@patch.object(nightly_mod, "sync_ema200_universe")
@patch.object(nightly_mod, "fetch_all")
@patch.object(nightly_mod, "load_prices_dataframe")
@patch.object(nightly_mod, "compute_features_frame")
@patch.object(nightly_mod, "flag_phantom_split_moves", return_value=[])
def test_equity_regime_failure_is_non_fatal(
    _phantom,
    mock_features,
    mock_load_prices,
    mock_fetch_all,
    _sync,
    mock_load_config,
    mock_crypto,
):
    mock_load_config.return_value = _minimal_cfg(include_crypto=False)
    mock_fetch_all.return_value = [{"symbol": "AAPL", "asset_class": "equity", "active": True}]

    def load_prices(_sb, sym: str):
        if sym == "SPY":
            raise RuntimeError("vendor down")
        return _fake_ohlcv()

    mock_load_prices.side_effect = load_prices
    mock_features.return_value = _fake_ohlcv(260).assign(
        ema200=100.0,
        ema200_high=101.0,
        ema200_low=99.0,
        ema200_slope=0.01,
        atr14=2.0,
        dist_atr=0.1,
        ribbon_dist_atr=0.5,
        rvol=1.0,
        days_above=25,
        above60=0.8,
        confirm_reversal=False,
        weekly_above=True,
    )

    sb = MagicMock()
    table = MagicMock()
    sb.table.return_value = table
    table.upsert.return_value.execute.return_value = None

    nightly_mod.run_nightly(sb=sb)

    mock_crypto.assert_not_called()


def test_load_benchmark_series_fail_soft():
    sb = MagicMock()
    vendor = MagicMock()
    with patch.object(nightly_mod, "fetch_crypto_ohlcv", side_effect=Exception("451")):
        s = nightly_mod._load_benchmark_series(
            sb, "BTC/USDT", asset_class="crypto", min_bars=100, vendor=vendor
        )
    assert s.empty