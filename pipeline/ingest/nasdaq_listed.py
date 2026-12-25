"""Sync Nasdaq-listed symbols from Nasdaq Trader symbol directory.

Upserts ``universe_members`` with tier ``us_nasdaq_listed`` (common stocks).
Run weekly after index universe sync so NDAQ ALL desk / watchlist screener resolve
the full exchange listing stored in Supabase.

Index tiers (``us_large``, ``us_nasdaq100``) are left alone. This job runs after
``us_index_universe``; rewriting those rows would drop S&P / Nasdaq-100 names
back to the broad listing tier and reactivate pharma the index sync just excluded.

Usage:
    python -m pipeline.ingest.nasdaq_listed
"""
from __future__ import annotations

import logging
import os
import uuid
from datetime import date, datetime, timezone

from dotenv import load_dotenv
from supabase import create_client

from pipeline.ingest.trader_listed import (
    NASDAQ_LISTED_URL,
    fetch_trader_listing_text,
    parse_nasdaq_listed_text,
    partition_listed_sync,
)
from pipeline.utils.supabase import fetch_all

load_dotenv()

logger = logging.getLogger(__name__)

LISTING_TIER = "us_nasdaq_listed"


def partition_nasdaq_sync(
    listed_symbols: set[str],
    existing: list[dict],
) -> tuple[set[str], set[str], set[str]]:
    return partition_listed_sync(listed_symbols, existing, LISTING_TIER)


def fetch_nasdaq_listed_symbols() -> list[dict[str, str]]:
    text = fetch_trader_listing_text(NASDAQ_LISTED_URL)
    return parse_nasdaq_listed_text(text)


def main() -> None:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    )
    url = os.getenv("SUPABASE_URL")
    key = os.getenv("SUPABASE_SERVICE_KEY") or os.getenv("SUPABASE_SERVICE_ROLE_KEY")
    if not url or not key:
        raise RuntimeError("SUPABASE_URL and SUPABASE_SERVICE_KEY required")

    run_id = str(uuid.uuid4())
    started = datetime.now(timezone.utc)

    stocks = fetch_nasdaq_listed_symbols()
    if not stocks:
        logger.error(
            "Nasdaq listed sync returned zero symbols — keeping existing universe_members"
        )
        return

    logger.info("Fetched %d Nasdaq common stocks from Trader directory", len(stocks))
    sb = create_client(url, key)
    now = datetime.now(timezone.utc).isoformat()
    allowed = {s["symbol"] for s in stocks}
    existing = fetch_all(
        sb,
        "universe_members",
        "symbol,tier",
        order=("symbol", False),
    )
    upsert_symbols, preserved, stale_symbols = partition_nasdaq_sync(allowed, existing)
    stale = sorted(stale_symbols)

    rows = [
        {
            "symbol": s["symbol"],
            "company_name": s["company_name"],
            "sector": None,
            "industry": None,
            "country": "US",
            "exchange": "NASDAQ",
            "currency": "USD",
            "tier": LISTING_TIER,
            "data_source": "nasdaq_trader",
            "fundamentals_source": None,
            "is_active": True,
            "updated_at": now,
        }
        for s in stocks
        if s["symbol"] in upsert_symbols
    ]

    batch_size = 500
    for i in range(0, len(rows), batch_size):
        sb.table("universe_members").upsert(rows[i : i + batch_size], on_conflict="symbol").execute()

    for i in range(0, len(stale), batch_size):
        sb.table("universe_members").update({"is_active": False, "updated_at": now}).in_(
            "symbol", stale[i : i + batch_size]
        ).execute()

    headline = (
        f"nasdaq_listed upsert={len(rows)} preserved_index={len(preserved)} "
        f"deactivated={len(stale)}"
    )
    logger.info("Nasdaq listed sync done: %s", headline)

    finished = datetime.now(timezone.utc)
    try:
        sb.table("ingest_runs").upsert(
            {
                "run_id": run_id,
                "module": "ingest.nasdaq_listed",
                "started_at": started.isoformat(),
                "finished_at": finished.isoformat(),
                "asof_date": date.today().isoformat(),
                "symbols_ok": len(allowed),
                "symbols_fail": len(stale),
                "rows_upserted": len(rows),
                "source": "nasdaq_trader",
                "headline": headline,
                "config": {"url": NASDAQ_LISTED_URL},
            },
            on_conflict="run_id",
        ).execute()
    except Exception:
        logger.warning("ingest_runs write skipped (migration 020?)", exc_info=True)


if __name__ == "__main__":
    main()