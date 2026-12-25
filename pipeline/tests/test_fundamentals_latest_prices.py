"""Fundamentals ingest must not full-scan prices_daily for latest closes."""
from unittest.mock import MagicMock, patch


def test_fill_missing_uses_bounded_latest_prices():
    from pipeline.compute.fundamentals_derived import fill_missing_from_statements

    sb = MagicMock()
    universe = [{"symbol": "AAPL", "sector": "Tech", "industry": None, "is_active": True}]
    with patch("pipeline.compute.fundamentals_derived.fetch_all") as fetch_all:
        fetch_all.side_effect = [
            universe,
            [],
        ]
        with patch(
            "pipeline.compute.fundamentals_derived._statement_rows_by_symbol",
            return_value={},
        ):
            with patch(
                "pipeline.compute.fundamentals_derived._quarterly_income_by_symbol",
                return_value={},
            ):
                with patch(
                    "pipeline.compute.fundamentals_derived.fetch_latest_closes",
                    return_value={"AAPL": 150.0},
                ) as latest:
                    assert fill_missing_from_statements(sb) == 0
                    latest.assert_called_once()
                    assert latest.call_args[0][1] == ["AAPL"]