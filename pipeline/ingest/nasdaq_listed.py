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
import re
import uuid
from datetime import date, datetime, timezone

import requests
from dotenv import load_dotenv
from supabase import create_client

from pipeline.utils.supabase import fetch_all

load_dotenv()

logger = logging.getLogger(__name__)

NASDAQ_LISTED_URL = "https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqlisted.txt"

# Official nasdaqlisted.txt layout (header names are authoritative):
# Symbol|Security Name|Market Category|Test Issue|Financial Status|Round Lot Size|ETF|NextShares
INDEX_TIERS = frozenset({"us_large", "us_nasdaq100"})

# Word-bounded so "Community" / "Bright" / "United" stay listed.
_NON_COMMON_NAME = re.compile(
    r"\b(warrants?|units?|rights?|preferred|preference|debentures?)\b"
    r"|senior notes?"
    r"|notes due"
    r"|subordinated notes?",
    re.IGNORECASE,
)


def _header_index(header: list[str], name: str) -> int | None:
    lowered = [col.strip().lower() for col in header]
    key = name.lower()
    return lowered.index(key) if key in lowered else None


def _flag(parts: list[str], idx: int | None) -> str:
    if idx is None or idx >= len(parts):
        return "N"
    return parts[idx].strip().upper()


def _is_non_common_name(name: str) -> bool:
    return _NON_COMMON_NAME.search(name) is not None


def parse_nasdaq_listed_text(text: str) -> list[dict[str, str]]:
    """Parse pipe file; keep common stock, skip ETFs, test issues, and structured names."""
    lines = [ln.strip() for ln in text.strip().splitlines() if ln.strip()]
    if not lines:
        return []
    header = [col.strip() for col in lines[0].split("|")]
    idx_test = _header_index(header, "Test Issue")
    idx_etf = _header_index(header, "ETF")
    idx_next = _header_index(header, "NextShares")
    # Official positions when a file has no recognized header labels.
    if idx_test is None:
        idx_test = 3
    if idx_etf is None:
        idx_etf = 6

    out: list[dict[str, str]] = []
    for line in lines[1:]:
        if line.startswith("File Creation Time"):
            break
        parts = line.split("|")
        if len(parts) < 2:
            continue
        sym = parts[0].strip().upper().replace(".", "-")
        if not sym or sym == "Symbol":
            continue
        if _flag(parts, idx_test) == "Y" or _flag(parts, idx_etf) == "Y":
            continue
        if _flag(parts, idx_next) == "Y":
            continue
        name = parts[1].strip() if len(parts) > 1 else sym
        if _is_non_common_name(name):
            continue
        out.append({"symbol": sym, "company_name": name})
    return out


def partition_nasdaq_sync(
    listed_symbols: set[str],
    existing: list[dict],
) -> tuple[set[str], set[str], set[str]]:
    """Return ``(upsert_symbols, preserved_index_symbols, stale_symbols)``.

    Stale rows are ``us_nasdaq_listed`` names no longer in the common-stock file
    (ETFs and warrants stored by the old parser).
    """
    tier_by_symbol: dict[str, str] = {}
    for row in existing:
        sym = row.get("symbol")
        if sym:
            tier_by_symbol[str(sym)] = str(row.get("tier") or "")
    preserved = {s for s in listed_symbols if tier_by_symbol.get(s) in INDEX_TIERS}
    upserts = listed_symbols - preserved
    stale = {
        sym
        for sym, tier in tier_by_symbol.items()
        if tier == "us_nasdaq_listed" and sym not in listed_symbols
    }
    return upserts, preserved, stale


def fetch_nasdaq_listed_symbols() -> list[dict[str, str]]:
    resp = requests.get(
        NASDAQ_LISTED_URL,
        timeout=60,
        headers={"User-Agent": "IskrelEquity-Universe/1.0"},
    )
    resp.raise_for_status()
    return parse_nasdaq_listed_text(resp.text)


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
        raise RuntimeError("Nasdaq listed sync returned zero symbols")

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
            "tier": "us_nasdaq_listed",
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
