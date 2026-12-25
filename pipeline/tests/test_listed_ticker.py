from unittest.mock import MagicMock, patch

from pipeline.ingest.listed_ticker import (
    deactivate_invalid_universe_symbol_rows,
    is_valid_listed_ticker,
)


def test_rejects_wikipedia_caption_and_section_labels():
    bad = [
        "Nasdaq-100 Index from 1985 to October 23, 2026 (logarithmic scale)",
        "Foundation",
        "Operator",
        "Trading symbol",
        "Constituents",
        "Market cap",
    ]
    for sym in bad:
        assert not is_valid_listed_ticker(sym)

    assert is_valid_listed_ticker("AAPL")
    assert is_valid_listed_ticker("BRK-B")
    assert is_valid_listed_ticker("BF-B")


def test_deactivate_invalid_universe_symbol_rows_idempotent():
    sb = MagicMock()
    with patch("pipeline.utils.supabase.fetch_all") as fetch_all:
        fetch_all.return_value = [
            {"symbol": "AAPL", "tier": "us_large", "is_active": True},
            {"symbol": "Foundation", "tier": "us_nasdaq100", "is_active": True},
        ]
        bad = deactivate_invalid_universe_symbol_rows(sb)
    assert bad == ["Foundation"]
    sb.table.return_value.update.return_value.in_.return_value.execute.assert_called_once()