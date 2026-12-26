"""Yahoo-adjusted daily price backfill (~11 calendar years) into prices_daily.

Uses chunked yfinance downloads and upserts with ON CONFLICT (symbol, date).

Usage:
    python -m pipeline.ingest.prices_history_backfill --universe us_large
    python -m pipeline.ingest.prices_history_backfill --universe all --chunk-size 40
"""
from __future__ import annotations

import argparse
import logging
from datetime import datetime, timedelta, timezone

from dotenv import load_dotenv
from supabase import Client, create_client

from pipeline.config.settings import SupabaseConfig
from pipeline.ingest.financial_annual_history import UNIVERSE_TIERS, resolve_symbol_list
from pipeline.utils.price_series import finalize_price_row

load_dotenv()

logger = logging.getLogger(__name__)

YEARS_BACK = 11
UPSERT_BATCH = 500


def _client() -> Client:
    cfg = SupabaseConfig()
    if not cfg.url or not cfg.service_key:
        raise RuntimeError("SUPABASE_URL and SUPABASE_SERVICE_KEY required")
    return create_client(cfg.url, cfg.service_key)


def fetch_yahoo_history(symbols: list[str], *, years: int = YEARS_BACK) -> list[dict]:
    import yfinance as yf

    end = datetime.now(timezone.utc).date()
    start = end - timedelta(days=int(years * 365.25) + 30)
    rows: list[dict] = []
    data = yf.download(
        tickers=symbols if len(symbols) > 1 else symbols[0],
        start=start.isoformat(),
        end=end.isoformat(),
        interval="1d",
        group_by="ticker",
        auto_adjust=True,
        threads=True,
        progress=False,
    )
    if data is None or data.empty:
        return rows

    for symbol in symbols:
        try:
            if len(symbols) == 1:
                td = data
            else:
                if symbol not in data.columns.get_level_values(0):
                    continue
                td = data[symbol]
            td = td.dropna(subset=["Close"])
            for date_idx, row in td.iterrows():
                date_str = date_idx.strftime("%Y-%m-%d")
                close = float(row["Close"])
                rows.append(
                    finalize_price_row(
                        {
                            "symbol": symbol,
                            "date": date_str,
                            "open": float(row.get("Open") or 0) or None,
                            "high": float(row.get("High") or 0) or None,
                            "low": float(row.get("Low") or 0) or None,
                            "close": close,
                            "adj_close": close,
                            "volume": int(row.get("Volume") or 0) or None,
                            "source": "yfinance_history",
                        }
                    )
                )
        except Exception:
            logger.warning("Yahoo history parse failed for %s", symbol, exc_info=True)
    return rows


def upsert_prices(sb: Client, rows: list[dict]) -> int:
    n = 0
    for i in range(0, len(rows), UPSERT_BATCH):
        batch = rows[i : i + UPSERT_BATCH]
        sb.table("prices_daily").upsert(batch, on_conflict="symbol,date").execute()
        n += len(batch)
    return n


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
    p = argparse.ArgumentParser()
    p.add_argument("--universe", choices=list(UNIVERSE_TIERS), default="us_large")
    p.add_argument("--max-symbols", type=int, default=None)
    p.add_argument("--chunk-size", type=int, default=35)
    p.add_argument("--years", type=int, default=YEARS_BACK)
    args = p.parse_args()

    sb = _client()
    symbols = resolve_symbol_list(sb, universe=args.universe, symbols=None, max_symbols=args.max_symbols, max_market_cap=None)
    total_rows = 0
    for i in range(0, len(symbols), args.chunk_size):
        chunk = symbols[i : i + args.chunk_size]
        logger.info("Yahoo history chunk %d-%d (%d tickers)", i, i + len(chunk), len(chunk))
        rows = fetch_yahoo_history(chunk, years=args.years)
        total_rows += upsert_prices(sb, rows) if rows else 0
    logger.info("Price history backfill complete: %d rows upserted", total_rows)


if __name__ == "__main__":
    main()