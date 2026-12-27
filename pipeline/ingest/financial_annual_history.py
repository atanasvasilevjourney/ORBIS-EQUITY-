"""Backfill normalized annual fundamentals from SEC EDGAR companyfacts.

Usage:
    python -m pipeline.ingest.financial_annual_history --universe us_large
    python -m pipeline.ingest.financial_annual_history --universe all --max-symbols 500
    python -m pipeline.ingest.financial_annual_history --symbols AAPL,MSFT
"""
from __future__ import annotations

import argparse
import logging
import sys

from dotenv import load_dotenv
from supabase import Client, create_client

from pipeline.clients.sec_edgar import (
    companyfacts_to_annual_history_rows,
    fetch_companyfacts,
    load_company_tickers,
    resolve_cik,
)
from pipeline.config.settings import SupabaseConfig
from pipeline.utils.supabase import fetch_active_symbols

load_dotenv()

logger = logging.getLogger(__name__)

BATCH_UPSERT = 200
DEFAULT_MAX_FY = 12

UNIVERSE_TIERS = {
    "us_large": ("us_large", "us_nasdaq100"),
    "all": ("us_large", "us_nasdaq100", "us_mid", "us_small", "us_micro", "us_nasdaq_listed", "us_nyse_listed"),
}


def _client() -> Client:
    cfg = SupabaseConfig()
    if not cfg.url or not cfg.service_key:
        raise RuntimeError("SUPABASE_URL and SUPABASE_SERVICE_KEY required")
    return create_client(cfg.url, cfg.service_key)


def resolve_symbol_list(
    sb: Client,
    *,
    universe: str,
    symbols: list[str] | None,
    max_symbols: int | None,
    max_market_cap: float | None,
) -> list[str]:
    if symbols:
        return [s.upper().strip() for s in symbols if s.strip()]

    tiers = UNIVERSE_TIERS.get(universe)
    if tiers is None:
        raise ValueError(f"Unknown universe {universe!r}; use us_large or all")

    from pipeline.utils.supabase import fetch_all

    members = fetch_all(
        sb,
        "universe_members",
        "symbol, tier, is_active",
        filters=lambda q: q.eq("is_active", True).in_("tier", list(tiers)),
        order=("symbol", False),
    )
    sym_list = sorted({m["symbol"] for m in members if m.get("symbol")})

    if max_market_cap is not None:
        caps = fetch_all(sb, "fundamentals_snapshot", "symbol, market_cap")
        cap_map = {r["symbol"]: r.get("market_cap") for r in caps}
        sym_list = [s for s in sym_list if (cap_map.get(s) or float("inf")) <= max_market_cap]

    if max_symbols is not None and len(sym_list) > max_symbols:
        sym_list = sym_list[: max_symbols]
    return sym_list


def replace_symbol_rows(sb: Client, symbol: str, rows: list[dict]) -> int:
    """Replace all annual history for ``symbol`` (drops stale quarterly/mislabeled rows)."""
    sb.table("financial_annual_history").delete().eq("symbol", symbol).execute()
    if not rows:
        return 0
    n = 0
    for i in range(0, len(rows), BATCH_UPSERT):
        batch = rows[i : i + BATCH_UPSERT]
        sb.table("financial_annual_history").upsert(
            batch, on_conflict="symbol,fiscal_year_end"
        ).execute()
        n += len(batch)
    return n


def run_backfill(
    sb: Client,
    symbols: list[str],
    *,
    max_fy: int = DEFAULT_MAX_FY,
) -> tuple[int, int, int]:
    index = load_company_tickers()
    upserted = 0
    ok = skip = fail = 0
    for sym in symbols:
        cik = resolve_cik(sym, index)
        if cik is None:
            skip += 1
            continue
        try:
            facts = fetch_companyfacts(cik)
            rows = companyfacts_to_annual_history_rows(sym, facts, cik=cik, max_fy=max_fy)
            if not rows:
                skip += 1
                continue
            upserted += replace_symbol_rows(sb, sym, rows)
            ok += 1
        except Exception:
            logger.warning("SEC annual history failed for %s", sym, exc_info=True)
            fail += 1
    return ok, skip, upserted


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
    p = argparse.ArgumentParser(description="SEC annual fundamentals history backfill")
    p.add_argument("--universe", choices=list(UNIVERSE_TIERS), default="us_large")
    p.add_argument("--symbols", type=str, default="", help="Comma-separated tickers")
    p.add_argument("--max-symbols", type=int, default=None)
    p.add_argument("--max-market-cap", type=float, default=None, help="Filter by market cap (USD)")
    p.add_argument("--max-fy", type=int, default=DEFAULT_MAX_FY)
    args = p.parse_args()

    sym_arg = [s.strip() for s in args.symbols.split(",") if s.strip()] if args.symbols else None
    sb = _client()
    if not sym_arg:
        _ = fetch_active_symbols(sb)
    symbols = resolve_symbol_list(
        sb,
        universe=args.universe,
        symbols=sym_arg,
        max_symbols=args.max_symbols,
        max_market_cap=args.max_market_cap,
    )
    logger.info("Annual history backfill for %d symbols (max_fy=%d)", len(symbols), args.max_fy)
    ok, skip, rows = run_backfill(sb, symbols, max_fy=args.max_fy)
    logger.info("Done: symbols_ok=%d skip=%d rows_upserted=%d", ok, skip, rows)
    if ok == 0 and sym_arg:
        sys.exit(1)


if __name__ == "__main__":
    main()