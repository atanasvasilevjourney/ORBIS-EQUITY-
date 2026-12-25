"""PostgREST pagination helpers."""
from unittest.mock import MagicMock


def test_fetch_prices_since_pages_past_1000_rows():
    from pipeline.utils.supabase import PAGE_SIZE, fetch_prices_since

    sb = MagicMock()
    calls: list[tuple[int, int]] = []
    keyset_filters: list[str] = []
    execute_calls = [0]

    def make_execute():
        call_idx = execute_calls[0]
        execute_calls[0] += 1
        if call_idx == 0:
            data = [{"symbol": "A", "date": f"2026-01-{i:02d}"} for i in range(1, PAGE_SIZE + 1)]
        elif call_idx == 1:
            data = [{"symbol": "B", "date": "2026-01-01"}]
        else:
            data = []
        resp = MagicMock()
        resp.data = data
        return resp

    query = MagicMock()
    query.select.return_value = query
    query.gte.return_value = query
    query.order.return_value = query
    query.limit.return_value = query
    query.or_.side_effect = lambda filt: (keyset_filters.append(filt) or query)
    query.execute = MagicMock(side_effect=make_execute)

    def range_(start, end):
        calls.append((start, end))
        return MagicMock(execute=make_execute)

    query.range = range_
    sb.table.return_value = query

    rows = fetch_prices_since(sb, "2025-01-01")
    assert len(rows) == PAGE_SIZE + 1
    assert len(calls) == 0
    assert query.limit.call_count == 2
    assert keyset_filters
    assert "symbol.gt.A" in keyset_filters[0]


def test_fetch_prices_since_symbol_batches_use_keyset_not_offset():
    from pipeline.utils.supabase import PAGE_SIZE, fetch_prices_since

    sb = MagicMock()
    execute_calls = [0]
    keyset_filters: list[str] = []

    def make_execute():
        call_idx = execute_calls[0]
        execute_calls[0] += 1
        resp = MagicMock()
        if call_idx == 0:
            resp.data = [{"symbol": "AAA", "date": f"2026-01-{i:02d}"} for i in range(1, PAGE_SIZE + 1)]
        else:
            resp.data = [{"symbol": "ZZZ", "date": "2026-01-01"}]
        return resp

    query = MagicMock()
    query.select.return_value = query
    query.gte.return_value = query
    query.in_.return_value = query
    query.order.return_value = query
    query.limit.return_value = query
    query.or_.side_effect = lambda filt: (keyset_filters.append(filt) or query)
    query.execute = MagicMock(side_effect=make_execute)
    query.range = MagicMock()
    sb.table.return_value = query

    rows = fetch_prices_since(sb, "2025-01-01", symbols=["AAA", "ZZZ"])
    assert len(rows) == PAGE_SIZE + 1
    query.range.assert_not_called()
    assert query.limit.call_count == 2
    assert keyset_filters
    query.in_.assert_called()


def test_fetch_latest_closes_picks_max_date_per_symbol():
    from unittest.mock import patch

    from pipeline.utils.supabase import fetch_latest_closes

    sb = MagicMock()
    rows = [
        {"symbol": "AAPL", "date": "2026-01-02", "close": 100.0, "adj_close": None},
        {"symbol": "AAPL", "date": "2026-01-05", "close": 105.0, "adj_close": None},
        {"symbol": "MSFT", "date": "2026-01-03", "close": 50.0, "adj_close": 51.0},
    ]
    with patch("pipeline.utils.supabase.fetch_prices_since", return_value=rows):
        px = fetch_latest_closes(sb, symbols=["AAPL", "MSFT"])
    assert px == {"AAPL": 105.0, "MSFT": 51.0}