"""Universe sync: classify LSE screener stocks into tiers, upsert to Supabase.

Fetches all stocks from the LSE screener API, classifies US stocks by
S&P 500/400/600 index membership (scraped from Wikipedia), tags UK and EU
stocks by country code, and upserts the full universe into the
universe_members table.

Usage:
    python -m pipeline.ingest.universe
"""
import logging
import os
from datetime import datetime, timezone

import pandas as pd
import requests
from dotenv import load_dotenv
from supabase import create_client, Client

from pipeline.config.settings import LSEConfig, SupabaseConfig, UNIVERSE_TIERS
from pipeline.clients.lse_api import LSEClient
from pipeline.ingest.listed_ticker import is_valid_listed_ticker, normalize_listed_ticker
from pipeline.ingest.trader_listed import PROTECTED_UNIVERSE_TIERS

load_dotenv()

logger = logging.getLogger(__name__)

# Wikipedia pages for S&P constituent lists
SP500_URL = "https://en.wikipedia.org/wiki/List_of_S%26P_500_companies"
SP400_URL = "https://en.wikipedia.org/wiki/List_of_S%26P_400_companies"
SP600_URL = "https://en.wikipedia.org/wiki/List_of_S%26P_600_companies"

EU_COUNTRIES = {"DE", "FR", "NL", "ES", "IT", "CH", "IE"}


def _scrape_sp_tickers(url: str) -> set[str]:
    """Scrape S&P constituent tickers from a Wikipedia page using pandas.

    Uses pd.read_html() for robust table parsing instead of manual HTML
    string manipulation.
    """
    tickers: set[str] = set()
    try:
        resp = requests.get(url, timeout=30, headers={
            "User-Agent": "IskrelEquity-Pipeline/1.0"
        })
        resp.raise_for_status()
        from io import StringIO
        tables = pd.read_html(StringIO(resp.text))
        if not tables:
            logger.warning("No tables found at %s", url)
            return tickers
        df = tables[0]
        # First column typically contains tickers (Symbol column)
        col = df.columns[0]
        for val in df[col]:
            ticker = normalize_listed_ticker(str(val))
            if is_valid_listed_ticker(ticker):
                tickers.add(ticker)
        logger.info("Scraped %d tickers from %s", len(tickers), url)
    except Exception:
        logger.exception("Failed to scrape S&P tickers from %s", url)
    return tickers


def _build_sp_indices() -> dict[str, set[str]]:
    """Scrape S&P 500, 400, 600 constituent lists from Wikipedia."""
    logger.info("Scraping S&P index constituents from Wikipedia...")
    return {
        "us_large": _scrape_sp_tickers(SP500_URL),
        "us_mid": _scrape_sp_tickers(SP400_URL),
        "us_small": _scrape_sp_tickers(SP600_URL),
    }


def classify_stock(stock: dict, sp_indices: dict[str, set[str]]) -> str:
    """Determine the universe tier for a single stock.

    Priority:
        1. country == 'GB' -> 'uk'
        2. country in EU_COUNTRIES -> 'eu'
        3. symbol in S&P 500 -> 'us_large'
        4. symbol in S&P 400 -> 'us_mid'
        5. symbol in S&P 600 -> 'us_small'
        6. country == 'US' -> 'us_micro'
        7. everything else -> 'other'
    """
    country = (stock.get("country") or "").upper()
    symbol = stock.get("symbol", "")

    if country == "GB":
        return "uk"
    if country in EU_COUNTRIES:
        return "eu"

    # US classification by index membership
    if symbol in sp_indices.get("us_large", set()):
        return "us_large"
    if symbol in sp_indices.get("us_mid", set()):
        return "us_mid"
    if symbol in sp_indices.get("us_small", set()):
        return "us_small"

    if country == "US":
        return "us_micro"

    return "other"


def _get_supabase_client() -> Client:
    """Create and return a Supabase client from env config."""
    cfg = SupabaseConfig()
    if not cfg.url or not cfg.service_key:
        raise RuntimeError(
            "SUPABASE_URL and SUPABASE_SERVICE_KEY must be set in environment"
        )
    return create_client(cfg.url, cfg.service_key)


def main() -> None:
    """Fetch LSE screener, classify tickers, upsert into universe_members."""
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    )
    logger.info("=== Universe Sync Start ===")

    # 1. Fetch all stocks from LSE screener
    lse = LSEClient()
    logger.info("Fetching all screener data from LSE API...")
    try:
        stocks = lse.get_all_screener_data()
    except requests.HTTPError as err:
        logger.error(
            "LSE screener failed (%s) — keeping existing universe_members and continuing",
            err,
        )
        return
    logger.info("Received %d stocks from screener", len(stocks))

    if not stocks:
        logger.error("No stocks returned from screener — aborting.")
        return

    # 2. Scrape S&P index constituents for US tier classification
    sp_indices = _build_sp_indices()

    # 3. Classify each stock (skip symbols owned by index / exchange listing syncs)
    sb = _get_supabase_client()
    existing_tiers: dict[str, str] = {}
    try:
        prior = sb.table("universe_members").select("symbol,tier").execute().data or []
        existing_tiers = {str(r["symbol"]): str(r.get("tier") or "") for r in prior if r.get("symbol")}
    except Exception:
        logger.warning("Could not load existing tiers — LSE upsert may touch protected names", exc_info=True)

    now = datetime.now(timezone.utc).isoformat()
    rows: list[dict] = []
    tier_counts: dict[str, int] = {}
    skipped_protected = 0

    for stock in stocks:
        symbol = stock.get("symbol")
        if not symbol:
            continue

        if existing_tiers.get(symbol) in PROTECTED_UNIVERSE_TIERS:
            skipped_protected += 1
            continue

        tier = classify_stock(stock, sp_indices)
        tier_counts[tier] = tier_counts.get(tier, 0) + 1

        tier_info = UNIVERSE_TIERS.get(tier)
        price_source = tier_info.source if tier_info else "lse"
        fundamentals_source = tier_info.fundamentals_source if tier_info else "lse"

        rows.append({
            "symbol": symbol,
            "company_name": stock.get("company_name"),
            "sector": stock.get("sector"),
            "industry": stock.get("industry"),
            "country": stock.get("country"),
            "exchange": stock.get("exchange"),
            "currency": stock.get("currency"),
            "tier": tier,
            "data_source": price_source,
            "fundamentals_source": fundamentals_source,
            "is_active": stock.get("is_actively_trading", True),
            "updated_at": now,
        })

    logger.info(
        "Tier distribution: %s (skipped %d protected index/listing symbols)",
        tier_counts,
        skipped_protected,
    )

    # 4. Upsert into Supabase universe_members table
    batch_size = 500
    upserted = 0

    for i in range(0, len(rows), batch_size):
        batch = rows[i : i + batch_size]
        try:
            sb.table("universe_members").upsert(
                batch, on_conflict="symbol"
            ).execute()
            upserted += len(batch)
            logger.info(
                "Upserted batch %d-%d (%d/%d)",
                i, i + len(batch), upserted, len(rows),
            )
        except Exception:
            logger.exception(
                "Failed to upsert batch %d-%d", i, i + len(batch)
            )

    logger.info(
        "=== Universe Sync Complete: %d/%d upserted ===", upserted, len(rows)
    )

    # Deactivate symbols no longer in screener
    current_symbols = {r["symbol"] for r in rows}
    try:
        all_members = sb.table("universe_members").select("symbol,tier").execute()
        stale = [
            r["symbol"]
            for r in (all_members.data or [])
            if r["symbol"] not in current_symbols
            and r.get("tier") not in PROTECTED_UNIVERSE_TIERS
        ]
        if stale:
            for i in range(0, len(stale), batch_size):
                batch_syms = stale[i : i + batch_size]
                sb.table("universe_members").update({"is_active": False}).in_("symbol", batch_syms).execute()
            logger.info("Deactivated %d stale universe members", len(stale))
    except Exception:
        logger.exception("Failed to deactivate stale universe members")


if __name__ == "__main__":
    main()
