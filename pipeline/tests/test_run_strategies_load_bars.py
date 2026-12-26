from datetime import date
from unittest.mock import MagicMock, patch

import pandas as pd

from pipeline.jobs.run_strategies import _load_bars


def test_load_bars_uses_date_cutoff_not_full_history():
    sb = MagicMock()
    prices = []
    for i in range(150):
        prices.append(
            {
                "symbol": "AAA",
                "date": f"2020-01-{i % 28 + 1:02d}",
                "open": 1,
                "high": 1,
                "low": 1,
                "close": 1,
                "volume": 1,
            }
        )
    prices.extend(
        {
            "symbol": "AAA",
            "date": f"2025-12-{d:02d}",
            "open": 1,
            "high": 1,
            "low": 1,
            "close": 1,
            "volume": 1,
        }
        for d in range(1, 15)
    )

    cutoff_calls: list[str] = []
    symbol_args: list[list[str] | None] = []

    def fake_fetch(_sb, cutoff, select="", symbols=None):
        cutoff_calls.append(cutoff)
        symbol_args.append(symbols)
        rows = [r for r in prices if r["date"] >= cutoff]
        if symbols:
            want = set(symbols)
            rows = [r for r in rows if r["symbol"] in want]
        return rows

    with patch("pipeline.utils.supabase.fetch_prices_since", side_effect=fake_fetch):
        with patch(
            "pipeline.utils.supabase.price_history_cutoff",
            return_value="2025-06-01",
        ):
            out = _load_bars(sb, ["AAA", "BBB"], lookback_days=120, as_of=date(2025, 12, 14))

    assert cutoff_calls == ["2025-06-01"]
    assert symbol_args == [["AAA", "BBB"]]
    assert "AAA" in out
    df = out["AAA"]
    assert isinstance(df, pd.DataFrame)
    assert len(df) <= 120
    assert df["date"].min() >= "2025-06-01"