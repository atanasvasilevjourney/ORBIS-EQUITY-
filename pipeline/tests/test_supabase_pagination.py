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


def test_fetch_prices_since_symbol_batches_use_range_not_keyset():
    from pipeline.utils.supabase import PAGE_SIZE, fetch_prices_since

    sb = MagicMock()
    calls: list[tuple[int, int]] = []

    query = MagicMock()
    query.select.return_value = query
    query.gte.return_value = query
    query.in_.return_value = query
    query.order.return_value = query

    def range_(start, end):
        calls.append((start, end))
        resp = MagicMock()
        resp.data = [{"symbol": "ZZ", "date": "2026-01-01"}]
        return MagicMock(execute=lambda: resp)

    query.range = range_
    sb.table.return_value = query

    rows = fetch_prices_since(sb, "2025-01-01", symbols=["AAA", "ZZZ"])
    assert rows
    assert calls == [(0, PAGE_SIZE - 1)]
    query.in_.assert_called()