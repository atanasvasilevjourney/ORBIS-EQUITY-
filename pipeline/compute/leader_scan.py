"""Paper leader book for the charting-engine market scan.

Replays the ten-session rules on research-desk prices and replaces
``leader_scan_book`` with the book as of the last close. Names in
``queued`` are the next-open candidates. Nothing is sent to a broker.

Usage:
    python -m pipeline.compute.leader_scan
"""
from __future__ import annotations

import logging
import os
from collections import defaultdict
from datetime import date, datetime, timezone

import pandas as pd
from dotenv import load_dotenv
from supabase import create_client

from pipeline.compute.leader_scan_math import (
    SECTOR_ETF,
    adjusted_open,
    attach_sector_etfs,
    replay_book,
    sector_etf,
)
from pipeline.universe_filters import research_desk_symbols
from pipeline.utils.price_series import effective_close, has_adjustment_break
from pipeline.utils.supabase import fetch_all

load_dotenv()
load_dotenv(".env.local")
logger = logging.getLogger(__name__)


def _sb():
    url = os.getenv("SUPABASE_URL", "")
    key = os.getenv("SUPABASE_SERVICE_KEY", "")
    if not url or not key:
        raise RuntimeError("SUPABASE_URL and SUPABASE_SERVICE_KEY required")
    return create_client(url, key)


def _adjusted_open(raw_open, raw_close, adj_close) -> float | None:
    return adjusted_open(raw_open, raw_close, adj_close)


# About sixteen years of sessions. The held book is path-dependent, so the
# sector funds need the same span as the stock tape, not a short lookback.
ETF_HISTORY_BARS = 4000


def _load_sector_etfs(frames: dict[str, pd.DataFrame]) -> list[str]:
    from pipeline.clients.cash_eod import fetch_daily_bars

    def _fetch(symbol: str):
        bars, _source = fetch_daily_bars(symbol, country="US", bars=ETF_HISTORY_BARS)
        return [
            {
                "date": bar.date,
                "open": bar.open,
                "close": bar.close,
                "adj_close": bar.adj_close if bar.adj_close is not None else bar.close,
            }
            for bar in bars
        ]

    loaded = attach_sector_etfs(frames, _fetch)
    missing = sorted(set(SECTOR_ETF.values()) - set(loaded) - set(frames))
    if missing:
        logger.warning("Sector ETF prices missing for %s", ", ".join(missing))
    else:
        logger.info("Sector ETF prices loaded for %s", ", ".join(loaded))
    return loaded


def run() -> dict:
    today = date.today()
    run_id = f"ld-{today.isoformat()}-{datetime.now(timezone.utc).strftime('%H%M%S')}"
    sb = _sb()
    logger.info("=== Leader scan start ===")

    uni = fetch_all(
        sb,
        "universe_members",
        "symbol, company_name, tier, sector, industry, is_active",
        filters=lambda q: q.eq("is_active", True),
    )
    eligible = research_desk_symbols(uni)
    meta = {
        r["symbol"]: r
        for r in uni
        if r.get("symbol") in eligible and sector_etf(r.get("sector"))
    }
    etfs = sorted(set(SECTOR_ETF.values()))
    wanted = set(meta) | set(etfs)

    prices = fetch_all(
        sb,
        "prices_daily",
        "symbol, date, open, close, adj_close",
        order=("date", False),
    )
    by_sym: dict[str, list] = defaultdict(list)
    for row in prices:
        if row.get("symbol") in wanted:
            by_sym[row["symbol"]].append(row)

    frames: dict[str, pd.DataFrame] = {}
    for symbol, pts in by_sym.items():
        pts = sorted(pts, key=lambda r: r["date"])
        raw_close = [p.get("close") for p in pts]
        adjusted = [p.get("adj_close") for p in pts]
        if has_adjustment_break(raw_close, adjusted):
            logger.warning("Omitting %s from leader scan: adjustment break", symbol)
            continue
        rows = []
        for point in pts:
            closed = effective_close(point)
            opened = _adjusted_open(point.get("open"), point.get("close"), point.get("adj_close") or point.get("close"))
            if closed is None or opened is None:
                continue
            rows.append({"date": point["date"], "open": opened, "close": closed})
        if rows:
            frames[symbol] = pd.DataFrame(rows)

    _load_sector_etfs(frames)
    sectors = {symbol: row.get("sector") or "" for symbol, row in meta.items() if symbol in frames}
    book = replay_book(frames, sectors)
    if book is None:
        raise RuntimeError("Leader scan had no usable price history")

    names = {symbol: (row.get("company_name") or "") for symbol, row in meta.items()}
    now = datetime.now(timezone.utc).isoformat()
    book_rows: list[dict] = []
    for row in book.held:
        book_rows.append({
            "symbol": row.symbol,
            "run_id": run_id,
            "status": "HELD",
            "company_name": names.get(row.symbol) or None,
            "sector": row.sector,
            "etf": row.etf,
            "entry_date": row.entry_date,
            "entry_px": round(row.entry_px, 4),
            "last_px": round(row.last_px, 4),
            "ret_pct": round(row.ret_pct, 4),
            "ret20_pct": round(row.ret20_pct, 4),
            "ext_pct": round(row.ext_pct, 4),
            "session_n": row.session_n,
            "rank": None,
            "computed_at": now,
        })
    for row in book.queued:
        book_rows.append({
            "symbol": row.symbol,
            "run_id": run_id,
            "status": "QUEUED",
            "company_name": names.get(row.symbol) or None,
            "sector": row.sector,
            "etf": row.etf,
            "entry_date": None,
            "entry_px": None,
            "last_px": None,
            "ret_pct": None,
            "ret20_pct": round(row.ret20_pct, 4),
            "ext_pct": round(row.ext_pct, 4),
            "session_n": None,
            "rank": row.rank,
            "computed_at": now,
        })

    headline = (
        f"{book.as_of} · {len(book.held)} held · {len(book.queued)} for the next open · "
        "10-session leader book"
    )
    sb.table("leader_scan_runs").upsert({
        "run_id": run_id,
        "asof_date": book.as_of,
        "names_held": len(book.held),
        "names_queued": len(book.queued),
        "headline": headline,
        "computed_at": now,
    }).execute()
    existing = fetch_all(sb, "leader_scan_book", "symbol")
    keep = {row["symbol"] for row in book_rows}
    stale = [row["symbol"] for row in existing if row.get("symbol") not in keep]
    if book_rows:
        for i in range(0, len(book_rows), 40):
            sb.table("leader_scan_book").upsert(book_rows[i:i + 40]).execute()
    if stale:
        sb.table("leader_scan_book").delete().in_("symbol", stale).execute()
    logger.info("leader scan wrote %s", headline)
    return {
        "run_id": run_id,
        "as_of": book.as_of,
        "held": len(book.held),
        "queued": len(book.queued),
        "headline": headline,
    }


def main() -> None:
    from pipeline.utils.run_recorded import run_recorded

    def _body(_sb, rec) -> None:
        result = run()
        rec.set_headline(str(result.get("headline", "")))
        rec.set_row_counts(names=int(result.get("held", 0)) + int(result.get("queued", 0)))
        print(result["headline"])

    run_recorded("compute.leader_scan", _body)


if __name__ == "__main__":
    main()
