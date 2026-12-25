"""Sync US tradable universe: S&P 500 + Nasdaq-100, excluding pharma/biotech.

Upserts `universe_members` and deactivates names outside the merged index set
or flagged as pharmaceutical / biotechnology.

When live upstream sources fail, falls back to existing Supabase index tiers so
the nightly pipeline can continue with the last known good universe.

Usage:
    python -m pipeline.ingest.us_index_universe
"""
from __future__ import annotations

import logging
import os
import sys
import time
from dataclasses import dataclass
from datetime import date, datetime, timezone
from io import StringIO
from typing import Any

import pandas as pd
import requests
from dotenv import load_dotenv
from supabase import Client, create_client

from pipeline.ingest.listed_ticker import (
    deactivate_invalid_universe_symbol_rows,
    is_valid_listed_ticker,
    normalize_listed_ticker,
)
from pipeline.universe_filters import is_pharma_stock

load_dotenv()

logger = logging.getLogger(__name__)

SP500_URL = "https://en.wikipedia.org/wiki/List_of_S%26P_500_companies"
NDX100_API = "https://api.nasdaq.com/api/quote/list-type/nasdaq100"
# Constituents moved off the index overview page; try the dedicated list first.
NDX100_WIKI_URLS = (
    "https://en.wikipedia.org/wiki/List_of_NASDAQ-100_companies",
    "https://en.wikipedia.org/wiki/Nasdaq-100",
)

_NDX_HEADERS = {
    "User-Agent": "Mozilla/5.0 (compatible; IskrelEquity-Universe/1.0)",
    "Accept": "application/json",
}

_WIKI_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (compatible; IskrelEquity-Universe/1.0; "
        "+https://github.com/atanasvasilevjourney/ORBIS-EQUITY-)"
    ),
}


@dataclass(frozen=True)
class IndexFetchResult:
    rows: list[dict]
    live: bool
    source: str
    warning: str | None = None


def _parse_nasdaq100_api_payload(payload: dict) -> list[dict]:
    rows = payload.get("data", {}).get("data", {}).get("rows") or []
    out: list[dict] = []
    for row in rows:
        symbol = normalize_listed_ticker(str(row.get("symbol", "")))
        if not is_valid_listed_ticker(symbol):
            continue
        out.append(
            {
                "symbol": symbol,
                "company_name": str(row.get("companyName") or ""),
                "sector": str(row.get("sector") or ""),
                "industry": "",
            }
        )
    return out


def _fetch_nasdaq100_from_api(*, retries: int = 3) -> list[dict]:
    last_err: Exception | None = None
    for attempt in range(1, retries + 1):
        try:
            resp = requests.get(
                NDX100_API,
                timeout=45,
                headers=_NDX_HEADERS,
            )
            resp.raise_for_status()
            out = _parse_nasdaq100_api_payload(resp.json())
            if out:
                logger.info("Fetched %d Nasdaq-100 symbols from Nasdaq API", len(out))
                return out
            raise RuntimeError("Nasdaq API returned zero Nasdaq-100 rows")
        except Exception as err:
            last_err = err
            if attempt >= retries:
                break
            sleep = 2.0 * attempt
            logger.warning(
                "Nasdaq-100 API attempt %d/%d failed: %s — retry in %.1fs",
                attempt,
                retries,
                err,
                sleep,
            )
            time.sleep(sleep)
    assert last_err is not None
    raise last_err


def _fetch_nasdaq100_from_wikipedia() -> list[dict]:
    """Fallback when api.nasdaq.com times out or is unavailable."""
    for url in NDX100_WIKI_URLS:
        rows = _scrape_table(url, min_valid_symbols=90)
        if rows:
            logger.info(
                "Fetched %d Nasdaq-100 symbols from Wikipedia (%s)", len(rows), url
            )
            return rows
        logger.warning("Wikipedia Nasdaq-100 scrape returned no symbols at %s", url)
    return []


def _fetch_nasdaq100_live() -> IndexFetchResult:
    """Official Nasdaq-100 list with API retries and Wikipedia fallback."""
    try:
        rows = _fetch_nasdaq100_from_api()
        return IndexFetchResult(rows, live=True, source="nasdaq_api")
    except Exception as err:
        logger.exception("Nasdaq-100 API failed after retries — using Wikipedia fallback")
        rows = _fetch_nasdaq100_from_wikipedia()
        if rows:
            return IndexFetchResult(rows, live=True, source="wikipedia")
        return IndexFetchResult(
            [],
            live=False,
            source="failed",
            warning=f"Nasdaq-100 live sources failed: {err}",
        )


def _fetch_sp500_live() -> IndexFetchResult:
    rows = _scrape_table(SP500_URL, min_valid_symbols=400)
    if rows:
        return IndexFetchResult(rows, live=True, source="wikipedia")
    return IndexFetchResult(
        [],
        live=False,
        source="failed",
        warning="S&P 500 Wikipedia scrape returned insufficient symbols",
    )


def _stock_row_from_supabase(record: dict, *, tier: str) -> dict:
    exchange = str(record.get("exchange") or ("NASDAQ" if tier == "us_nasdaq100" else "NYSE"))
    return {
        "symbol": str(record["symbol"]),
        "company_name": str(record.get("company_name") or ""),
        "sector": str(record.get("sector") or ""),
        "industry": str(record.get("industry") or ""),
        "tier": tier,
        "exchange": exchange,
    }


def _load_index_tier_from_supabase(sb: Client, tier: str) -> list[dict]:
    try:
        data = (
            sb.table("universe_members")
            .select("symbol,company_name,sector,industry,exchange,tier,is_active")
            .eq("tier", tier)
            .eq("is_active", True)
            .execute()
            .data
            or []
        )
    except Exception:
        logger.exception("Failed to load tier %s from Supabase", tier)
        return []
    out = [_stock_row_from_supabase(r, tier=tier) for r in data if r.get("symbol")]
    if out:
        logger.warning(
            "Using Supabase fallback for tier %s (%d active members)", tier, len(out)
        )
    return out


def _resolve_index_fetch(
    sb: Client | None,
    live_result: IndexFetchResult,
    *,
    tier: str,
    label: str,
) -> IndexFetchResult:
    if live_result.live and live_result.rows:
        return live_result
    if sb is None:
        return live_result
    preserved = _load_index_tier_from_supabase(sb, tier)
    if not preserved:
        return IndexFetchResult(
            [],
            live=False,
            source="failed",
            warning=live_result.warning
            or f"{label} live fetch failed and no Supabase fallback rows",
        )
    return IndexFetchResult(
        preserved,
        live=False,
        source="supabase",
        warning=live_result.warning or f"{label} live fetch failed — preserved Supabase tier",
    )


def _rows_from_constituent_df(df: pd.DataFrame) -> list[dict]:
    colmap = {str(c).lower(): c for c in df.columns}
    sym_col = (
        colmap.get("symbol")
        or colmap.get("ticker")
        or colmap.get("ticker symbol")
    )
    if sym_col is None:
        return []
    name_col = (
        colmap.get("security")
        or colmap.get("company")
        or colmap.get("name")
    )
    sector_col = colmap.get("gics sector") or colmap.get("sector") or colmap.get("icb industry[2]")
    industry_col = (
        colmap.get("gics sub-industry")
        or colmap.get("gics sub industry")
        or colmap.get("sub-industry")
        or colmap.get("icb subsector[2]")
    )

    rows: list[dict] = []
    for _, row in df.iterrows():
        symbol = normalize_listed_ticker(str(row.get(sym_col, "")))
        if not is_valid_listed_ticker(symbol):
            continue
        rows.append(
            {
                "symbol": symbol,
                "company_name": str(row.get(name_col, "")) if name_col is not None else "",
                "sector": str(row.get(sector_col, "")) if sector_col is not None else "",
                "industry": str(row.get(industry_col, "")) if industry_col is not None else "",
            }
        )
    return rows


def _scrape_table(
    url: str,
    *,
    user_agent: str | None = None,
    min_valid_symbols: int = 1,
) -> list[dict]:
    headers = {"User-Agent": user_agent or _WIKI_HEADERS["User-Agent"]}
    resp = requests.get(url, timeout=30, headers=headers)
    resp.raise_for_status()
    tables = pd.read_html(StringIO(resp.text))
    if not tables:
        return []

    best: list[dict] = []
    for df in tables:
        parsed = _rows_from_constituent_df(df)
        if len(parsed) > len(best):
            best = parsed

    if len(best) < min_valid_symbols:
        return []
    return best


def _merge_index_rows(
    sp500: list[dict],
    ndx: list[dict],
) -> tuple[list[dict], dict[str, int]]:
    merged: dict[str, dict] = {}
    for s in sp500:
        merged[s["symbol"]] = {**s, "tier": "us_large", "exchange": "NYSE"}
    ndx_only = 0
    for s in ndx:
        if s["symbol"] in merged:
            merged[s["symbol"]]["exchange"] = "NASDAQ"
            continue
        merged[s["symbol"]] = {**s, "tier": "us_nasdaq100", "exchange": "NASDAQ"}
        ndx_only += 1

    stats = {
        "sp500": len(sp500),
        "nasdaq100": len(ndx),
        "merged": len(merged),
        "nasdaq100_only": ndx_only,
        "pharma_excluded": 0,
    }
    return list(merged.values()), stats


def build_merged_universe(sb: Client | None = None) -> tuple[list[dict], dict[str, int], dict[str, Any]]:
    """Build merged S&P 500 + Nasdaq-100 universe with live + Supabase fallbacks."""
    sp_live = _fetch_sp500_live()
    ndx_live = _fetch_nasdaq100_live()
    sp_res = _resolve_index_fetch(sb, sp_live, tier="us_large", label="S&P 500")
    ndx_res = _resolve_index_fetch(sb, ndx_live, tier="us_nasdaq100", label="Nasdaq-100")

    meta = {
        "sp500_source": sp_res.source,
        "sp500_live": sp_res.live,
        "nasdaq100_source": ndx_res.source,
        "nasdaq100_live": ndx_res.live,
        "warnings": [w for w in (sp_res.warning, ndx_res.warning) if w],
        "preserve_only": not sp_res.live and not ndx_res.live,
    }

    if not sp_res.rows and not ndx_res.rows:
        return [], {"sp500": 0, "nasdaq100": 0, "merged": 0, "nasdaq100_only": 0, "pharma_excluded": 0}, meta

    stocks, stats = _merge_index_rows(sp_res.rows, ndx_res.rows)
    return stocks, stats, meta


def _fetch_nasdaq100() -> list[dict]:
    """Official Nasdaq-100 list with API retries and Wikipedia fallback."""
    try:
        return _fetch_nasdaq100_from_api()
    except Exception:
        logger.exception("Nasdaq-100 API failed after retries — using Wikipedia fallback")
        return _fetch_nasdaq100_from_wikipedia()


def main() -> None:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    )
    logger.info("=== US Index Universe Sync (S&P 500 + Nasdaq-100, no pharma) ===")

    sb_url = os.getenv("SUPABASE_URL", "")
    sb_key = os.getenv("SUPABASE_SERVICE_KEY") or os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")
    if not sb_url or not sb_key:
        raise RuntimeError("SUPABASE_URL and SUPABASE_SERVICE_KEY required")
    sb = create_client(sb_url, sb_key)

    from pipeline.utils.pipeline_runs import PipelineRunRecorder

    with PipelineRunRecorder(sb, "us_index_universe", asof_date=date.today()) as run:
        stocks, stats, meta = build_merged_universe(sb)
        run.set_row_counts(
            sp500=stats.get("sp500", 0),
            nasdaq100=stats.get("nasdaq100", 0),
            merged=stats.get("merged", 0),
        )

        warnings = list(meta.get("warnings") or [])
        if warnings:
            run.mark_partial("; ".join(warnings))

        if not stocks:
            msg = "No index universe rows from live sources or Supabase — leaving universe_members unchanged"
            logger.error(msg)
            run.mark_partial(msg)
            run.set_headline("skipped: no index data")
            return

        if meta.get("preserve_only"):
            msg = (
                "All live index sources failed — preserved existing Supabase index tiers; "
                "skipping upsert/deactivate"
            )
            logger.warning(msg)
            run.set_headline("preserved: live index sources unavailable")
            if not warnings:
                run.mark_partial(msg)
            return

        logger.info(
            "Index sources sp500=%s (live=%s) nasdaq100=%s (live=%s) merged=%d (+%d Nasdaq-only)",
            meta.get("sp500_source"),
            meta.get("sp500_live"),
            meta.get("nasdaq100_source"),
            meta.get("nasdaq100_live"),
            stats["merged"],
            stats["nasdaq100_only"],
        )

        cleaned = deactivate_invalid_universe_symbol_rows(sb)
        if cleaned:
            logger.warning(
                "Deactivated %d invalid universe symbols before sync: %s",
                len(cleaned),
                cleaned[:8],
            )

        now = datetime.now(timezone.utc).isoformat()
        allowed: set[str] = set()
        rows: list[dict] = []
        for s in stocks:
            pharma = is_pharma_stock(s)
            if pharma:
                stats["pharma_excluded"] += 1
            active = not pharma
            if active:
                allowed.add(s["symbol"])
            rows.append(
                {
                    "symbol": s["symbol"],
                    "company_name": s["company_name"],
                    "sector": s["sector"],
                    "industry": s["industry"],
                    "country": "US",
                    "exchange": s["exchange"],
                    "currency": "USD",
                    "tier": s["tier"],
                    "data_source": "yfinance",
                    "fundamentals_source": "yfinance",
                    "is_active": active,
                    "updated_at": now,
                }
            )

        batch_size = 500
        for i in range(0, len(rows), batch_size):
            sb.table("universe_members").upsert(rows[i : i + batch_size], on_conflict="symbol").execute()

        sp_live = bool(meta.get("sp500_live"))
        ndx_live = bool(meta.get("nasdaq100_live"))
        deactivatable_tiers: set[str] = set()
        if sp_live:
            deactivatable_tiers.add("us_large")
        if ndx_live:
            deactivatable_tiers.add("us_nasdaq100")

        to_deactivate: list[str] = []
        if deactivatable_tiers:
            existing = (
                sb.table("universe_members")
                .select("symbol, tier")
                .in_("tier", ["us_large", "us_nasdaq100", "us_mid", "us_small", "us_micro"])
                .execute()
                .data
                or []
            )
            to_deactivate = [
                r["symbol"]
                for r in existing
                if r["symbol"] not in allowed and r.get("tier") in deactivatable_tiers
            ]
            for i in range(0, len(to_deactivate), batch_size):
                sb.table("universe_members").update({"is_active": False, "updated_at": now}).in_(
                    "symbol", to_deactivate[i : i + batch_size]
                ).execute()
        else:
            logger.warning(
                "Skipping index deactivations — no live index fetch succeeded this run"
            )

        from pipeline.research.pit_universe import write_universe_snapshot

        if sp_live and ndx_live:
            snap_n = write_universe_snapshot(sb, date.today(), stocks)
            logger.info(
                "Wrote universe_member_snapshots for %s (%d rows)", date.today(), snap_n
            )
        else:
            logger.warning(
                "Skipping universe_member_snapshots — partial live index fetch "
                "(sp500_live=%s nasdaq100_live=%s)",
                sp_live,
                ndx_live,
            )

        headline = "ok"
        if warnings:
            headline = "partial: upstream index source degraded"
        run.set_headline(headline)

        logger.info(
            "=== Universe sync complete: %d active index names, %d pharma excluded, "
            "%d deactivated stale ===",
            len(allowed),
            stats["pharma_excluded"],
            len(to_deactivate),
        )


if __name__ == "__main__":
    try:
        main()
    except Exception:
        logger.exception("US index universe sync failed")
        sys.exit(1)