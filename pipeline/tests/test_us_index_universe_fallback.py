"""Supabase preserve + Wikipedia URL coverage for US index universe sync."""
from unittest.mock import MagicMock, patch

import pandas as pd

from pipeline.ingest import us_index_universe as mod


def test_fetch_nasdaq100_wikipedia_uses_list_of_companies_page():
    list_rows = [{"symbol": "NVDA", "company_name": "NVIDIA", "sector": "", "industry": ""}]
    calls: list[str] = []

    def fake_scrape(url: str, **kwargs):
        calls.append(url)
        if "List_of_NASDAQ-100" in url:
            return list_rows
        return []

    with patch.object(mod, "_scrape_table", side_effect=fake_scrape):
        out = mod._fetch_nasdaq100_from_wikipedia()

    assert out == list_rows
    assert calls[0].endswith("List_of_NASDAQ-100_companies")


def test_rows_from_constituent_df_parses_nasdaq100_list_columns():
    df = pd.DataFrame(
        {
            "Ticker": ["ADBE", "AMD"],
            "Company": ["Adobe", "AMD"],
            "ICB Industry[2]": ["Technology", "Technology"],
            "ICB Subsector[2]": ["Software", "Semiconductors"],
        }
    )
    rows = mod._rows_from_constituent_df(df)
    assert {r["symbol"] for r in rows} == {"ADBE", "AMD"}
    assert rows[0]["sector"] == "Technology"
    assert rows[0]["industry"] == "Software"


def test_build_merged_universe_preserve_only_skips_live_writes():
    sb = MagicMock()
    preserved_sp = [
        {
            "symbol": "JPM",
            "company_name": "JPMorgan",
            "sector": "Financials",
            "industry": "",
            "exchange": "NYSE",
            "tier": "us_large",
            "is_active": True,
        }
    ]
    preserved_ndx = [
        {
            "symbol": "NVDA",
            "company_name": "NVIDIA",
            "sector": "Technology",
            "industry": "",
            "exchange": "NASDAQ",
            "tier": "us_nasdaq100",
            "is_active": True,
        }
    ]

    empty = mod.IndexFetchResult([], live=False, source="failed", warning="down")
    with patch.object(mod, "_fetch_sp500_live", return_value=empty):
        with patch.object(mod, "_fetch_nasdaq100_live", return_value=empty):
            with patch.object(mod, "_load_index_tier_from_supabase", side_effect=[preserved_sp, preserved_ndx]):
                stocks, stats, meta = mod.build_merged_universe(sb)

    assert stats["merged"] == 2
    assert meta["preserve_only"] is True
    assert {s["symbol"] for s in stocks} == {"JPM", "NVDA"}


def test_main_preserve_only_exits_without_upsert(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_SERVICE_KEY", "test-key")

    sb = MagicMock()
    table = MagicMock()
    sb.table.return_value = table
    table.upsert.return_value.execute.return_value = MagicMock()

    stocks = [
        {
            "symbol": "AAPL",
            "company_name": "Apple",
            "sector": "Tech",
            "industry": "",
            "tier": "us_large",
            "exchange": "NASDAQ",
        }
    ]
    meta = {
        "warnings": ["Nasdaq-100 live fetch failed"],
        "preserve_only": True,
        "sp500_source": "supabase",
        "sp500_live": False,
        "nasdaq100_source": "supabase",
        "nasdaq100_live": False,
    }

    with patch.object(mod, "create_client", return_value=sb):
        with patch.object(
            mod,
            "build_merged_universe",
            return_value=(stocks, {"sp500": 1, "nasdaq100": 0, "merged": 1, "nasdaq100_only": 0, "pharma_excluded": 0}, meta),
        ):
            with patch.object(mod, "deactivate_invalid_universe_symbol_rows", return_value=[]):
                mod.main()

    upsert_calls = [
        c
        for c in table.upsert.call_args_list
        if c[0] and isinstance(c[0][0], list) and c[0][0] and "symbol" in c[0][0][0]
    ]
    assert upsert_calls == []