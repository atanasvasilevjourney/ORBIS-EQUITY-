"""Paginated Supabase helpers — avoids PostgREST 1000-row default cap."""
from __future__ import annotations

import re
from typing import Any, Callable

from supabase import Client

PAGE_SIZE = 1000

_POSTGREST_QUOTED = re.compile(r"[^A-Za-z0-9._\-]")


def _postgrest_quote(value: str) -> str:
    """Quote filter literals that are not simple identifiers."""
    if _POSTGREST_QUOTED.search(value):
        escaped = value.replace('"', '\\"')
        return f'"{escaped}"'
    return value


def fetch_all(
    sb: Client,
    table: str,
    select: str = "*",
    *,
    filters: Callable[[Any], Any] | None = None,
    order: tuple[str, bool] | None = None,
    page_size: int = PAGE_SIZE,
) -> list[dict]:
    """Fetch all rows from a table with automatic pagination."""
    offset = 0
    all_rows: list[dict] = []

    while True:
        query = sb.table(table).select(select)
        if filters:
            query = filters(query)
        if order:
            col, desc = order
            query = query.order(col, desc=desc)
        resp = query.range(offset, offset + page_size - 1).execute()
        rows = resp.data or []
        all_rows.extend(rows)
        if len(rows) < page_size:
            break
        offset += page_size

    return all_rows


def price_history_cutoff(as_of_date, lookback_bars: int, *, calendar_factor: float = 1.6) -> str:
    """ISO date string for ``prices_daily.date`` lower bound (weekends/holidays buffer)."""
    from datetime import date, timedelta

    if not isinstance(as_of_date, date):
        as_of_date = date.fromisoformat(str(as_of_date)[:10])
    span = int(lookback_bars * calendar_factor) + 15
    return (as_of_date - timedelta(days=span)).isoformat()


def fetch_prices_since(
    sb: Client,
    cutoff: str,
    *,
    select: str = "symbol,date,open,high,low,close,volume",
    page_size: int = PAGE_SIZE,
    symbols: list[str] | None = None,
    should_continue: Callable[[], bool] | None = None,
) -> list[dict]:
    """Paginated ``prices_daily`` rows on or after ``cutoff`` (stable symbol/date order).

    Uses keyset pagination on (symbol, date) so large tables do not scan with high OFFSET.
    Optional ``symbols`` restricts the query to IN-batches (also avoids OFFSET scans).
    """
    if symbols:
        return _fetch_prices_since_symbol_batches(
            sb,
            cutoff,
            select=select,
            symbols=symbols,
            page_size=page_size,
            should_continue=should_continue,
        )
    return _fetch_prices_since_keyset(
        sb, cutoff, select=select, page_size=page_size, should_continue=should_continue
    )


def _fetch_prices_since_symbol_batches(
    sb: Client,
    cutoff: str,
    *,
    select: str,
    symbols: list[str],
    page_size: int,
    batch_size: int = 250,
    should_continue: Callable[[], bool] | None = None,
) -> list[dict]:
    sym_list = sorted({s for s in symbols if s})
    all_rows: list[dict] = []
    for i in range(0, len(sym_list), batch_size):
        if should_continue is not None and not should_continue():
            break
        chunk = sym_list[i : i + batch_size]
        last_symbol: str | None = None
        last_date: str | None = None
        while True:
            if should_continue is not None and not should_continue():
                return all_rows
            query = (
                sb.table("prices_daily")
                .select(select)
                .gte("date", cutoff)
                .in_("symbol", chunk)
                .order("symbol")
                .order("date")
                .limit(page_size)
            )
            if last_symbol is not None and last_date is not None:
                sym = _postgrest_quote(last_symbol)
                date_lit = _postgrest_quote(last_date)
                query = query.or_(f"symbol.gt.{sym},and(symbol.eq.{sym},date.gt.{date_lit})")
            resp = query.execute()
            rows = resp.data or []
            all_rows.extend(rows)
            if len(rows) < page_size:
                break
            tail = rows[-1]
            last_symbol = str(tail.get("symbol") or "")
            last_date = str(tail.get("date") or "")[:10]
            if not last_symbol or not last_date:
                break
    return all_rows


def _fetch_prices_since_keyset(
    sb: Client,
    cutoff: str,
    *,
    select: str,
    page_size: int,
    should_continue: Callable[[], bool] | None = None,
) -> list[dict]:
    all_rows: list[dict] = []
    last_symbol: str | None = None
    last_date: str | None = None

    while True:
        if should_continue is not None and not should_continue():
            break
        query = (
            sb.table("prices_daily")
            .select(select)
            .gte("date", cutoff)
            .order("symbol")
            .order("date")
            .limit(page_size)
        )
        if last_symbol is not None and last_date is not None:
            sym = _postgrest_quote(last_symbol)
            date_lit = _postgrest_quote(last_date)
            query = query.or_(f"symbol.gt.{sym},and(symbol.eq.{sym},date.gt.{date_lit})")
        resp = query.execute()
        rows = resp.data or []
        all_rows.extend(rows)
        if len(rows) < page_size:
            break
        tail = rows[-1]
        last_symbol = str(tail.get("symbol") or "")
        last_date = str(tail.get("date") or "")[:10]
        if not last_symbol or not last_date:
            break

    return all_rows


# Calendar-day buffer so the latest session is found through long weekends/holidays.
LATEST_CLOSE_LOOKBACK_DAYS = 21


def fetch_latest_closes(
    sb: Client,
    symbols: list[str] | None = None,
    *,
    lookback_days: int = LATEST_CLOSE_LOOKBACK_DAYS,
) -> dict[str, float]:
    """Latest adj_close/close per symbol without scanning all of prices_daily.

    Uses a short recent date window plus batched keyset pagination (same as
    fetch_prices_since), not OFFSET over the full table sorted by date.
    """
    from datetime import date, timedelta

    cutoff = (date.today() - timedelta(days=lookback_days)).isoformat()
    if symbols is None:
        symbols = fetch_active_symbols(sb)
    select = "symbol, date, close, adj_close"
    rows = fetch_prices_since(sb, cutoff, select=select, symbols=symbols)
    best: dict[str, tuple[str, float]] = {}
    for r in rows:
        sym = r.get("symbol")
        if not sym:
            continue
        d = str(r.get("date") or "")[:10]
        try:
            c = float(r.get("adj_close") or r.get("close") or 0)
        except (TypeError, ValueError):
            continue
        if c <= 0:
            continue
        prior = best.get(sym)
        if prior is None or d > prior[0]:
            best[sym] = (d, c)
    return {s: v[1] for s, v in best.items()}


def fetch_active_symbols(sb: Client) -> list[str]:
    """All active universe symbols (paginated)."""
    rows = fetch_all(
        sb,
        "universe_members",
        "symbol",
        filters=lambda q: q.eq("is_active", True),
        order=("symbol", False),
    )
    return [r["symbol"] for r in rows if r.get("symbol")]