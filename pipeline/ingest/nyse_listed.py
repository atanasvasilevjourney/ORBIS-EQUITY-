"""Sync NYSE-listed symbols from Nasdaq Trader ``otherlisted.txt``.

Upserts ``universe_members`` with tier ``us_nyse_listed`` (NYSE common stocks).
Run weekly after index universe sync so S&P 500 names keep tier ``us_large``.

Usage:
    python -m pipeline.ingest.nyse_listed
"""
from __future__ import annotations

import logging
import os
import uuid
from datetime import date, datetime, timezone

from dotenv import load_dotenv
from supabase import create_client

from pipeline.ingest.trader_listed import (
    NYSE_OTHER_LISTED_URL,
    fetch_trader_listing_text,
    parse_nyse_otherlisted_text,
    partition_listed_sync,
)
from pipeline.utils.supabase import fetch_all

load_dotenv()

logger = logging.getLogger(__name__)

LISTING_TIER = "us_nyse_listed"


def fetch_nyse_listed_symbols() -> list[dict[str, str]]:
    text = fetch_trader_listing_text(NYSE_OTHER_LISTED_URL)
    return parse_nyse_otherlisted_text(text)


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

    stocks = fetch_nyse_listed_symbols()
    if not stocks:
        logger.error(
            "NYSE listed sync returned zero symbols — keeping existing universe_members"
        )
        return

    logger.info("Fetched %d NYSE common stocks from Trader otherlisted.txt", len(stocks))
    sb = create_client(url, key)
    now = datetime.now(timezone.utc).isoformat()
    allowed = {s["symbol"] for s in stocks}
    existing = fetch_all(
        sb,
        "universe_members",
        "symbol,tier",
        order=("symbol", False),
    )
    upsert_symbols, preserved, stale_symbols = partition_listed_sync(
        allowed, existing, LISTING_TIER
    )
    stale = sorted(stale_symbols)

    rows = [
        {
            "symbol": s["symbol"],
            "company_name": s["company_name"],
            "sector": None,
            "industry": None,
            "country": "US",
            "exchange": "NYSE",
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
        f"nyse_listed upsert={len(rows)} preserved_index={len(preserved)} "
        f"deactivated={len(stale)} total_nyse_common={len(allowed)}"
    )
    logger.info("NYSE listed sync done: %s", headline)

    finished = datetime.now(timezone.utc)
    try:
        sb.table("ingest_runs").upsert(
            {
                "run_id": run_id,
                "module": "ingest.nyse_listed",
                "started_at": started.isoformat(),
                "finished_at": finished.isoformat(),
                "asof_date": date.today().isoformat(),
                "symbols_ok": len(allowed),
                "symbols_fail": len(stale),
                "rows_upserted": len(rows),
                "source": "nasdaq_trader",
                "headline": headline,
                "config": {"url": NYSE_OTHER_LISTED_URL},
            },
            on_conflict="run_id",
        ).execute()
    except Exception:
        logger.warning("ingest_runs write skipped (migration 020?)", exc_info=True)


if __name__ == "__main__":
    main()