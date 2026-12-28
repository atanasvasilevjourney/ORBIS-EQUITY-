from unittest.mock import MagicMock, patch

from pipeline.utils.price_repair import latest_dates_by_symbol


def test_latest_dates_by_symbol_passes_symbol_filter_to_fetch():
    sb = MagicMock()
    captured: list[list[str] | None] = []

    def fake_fetch(_sb, _cutoff, select="", symbols=None, should_continue=None):
        captured.append(symbols)
        return [
            {"symbol": "AAA", "date": "2026-01-01"},
            {"symbol": "ZZZ", "date": "2026-01-02"},
        ]

    with patch("pipeline.utils.price_repair.fetch_prices_since", side_effect=fake_fetch):
        out = latest_dates_by_symbol(sb, ["AAA"])

    assert captured == [["AAA"]]
    assert out == {"AAA": ["2026-01-01"]}