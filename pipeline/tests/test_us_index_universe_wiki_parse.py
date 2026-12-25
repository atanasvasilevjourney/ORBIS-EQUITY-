from unittest.mock import patch

import pandas as pd

from pipeline.ingest import us_index_universe as mod


def test_rows_from_constituent_df_skips_invalid_cells():
    df = pd.DataFrame(
        {
            "Symbol": ["AAPL", "Foundation", "Trading symbol", "MSFT"],
            "Security": ["Apple", "x", "y", "Microsoft"],
        }
    )
    rows = mod._rows_from_constituent_df(df)
    syms = {r["symbol"] for r in rows}
    assert syms == {"AAPL", "MSFT"}


def test_scrape_table_picks_largest_valid_constituent_table():
    good = pd.DataFrame({"Ticker": ["NVDA", "AMD"], "Company": ["N", "A"]})
    junk = pd.DataFrame(
        {
            "Operator": ["Nasdaq, Inc."],
            "Foundation": ["1971"],
        }
    )

    class FakeResp:
        text = "<html></html>"

        def raise_for_status(self):
            return None

    with patch("pipeline.ingest.us_index_universe.requests.get", return_value=FakeResp()):
        with patch.object(pd, "read_html", return_value=[junk, good]):
            rows = mod._scrape_table("http://example.com", min_valid_symbols=2)

    assert {r["symbol"] for r in rows} == {"NVDA", "AMD"}