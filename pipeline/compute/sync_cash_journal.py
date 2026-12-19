"""Persist closed CASH desk trades into trading_journal from paper_cash_orders."""
from __future__ import annotations

import hashlib
import logging
from collections import defaultdict

from supabase import Client

from pipeline.utils.supabase import fetch_all

logger = logging.getLogger(__name__)

DESK = "cash"


def _journal_id(row: dict) -> str:
    key = (
        f"{row.get('exit_order_id')}|{row['sleeve']}|{row['ticker']}|{row.get('entered_at')}|"
        f"{row['shares']}|{row['entry']}"
    )
    digest = hashlib.sha256(key.encode()).hexdigest()[:24]
    return f"cash-{digest}"


def closed_cash_trades(orders: list[dict]) -> list[dict]:
    lots: dict[str, list[dict]] = defaultdict(list)
    closed: list[dict] = []
    for o in sorted(orders, key=lambda x: x["created_at"]):
        sleeve = o.get("sleeve") or "tema"
        ticker = o["ticker"]
        lot_key = f"{sleeve}:{ticker}"
        shares = float(o["shares"])
        if o["action"] == "BUY":
            lots[lot_key].append(
                {
                    "shares": shares,
                    "entry": float(o["limit_price"] or 0),
                    "entry_reason": o.get("reason"),
                    "entered_at": o["created_at"],
                    "sleeve": sleeve,
                }
            )
            continue
        exit_px = float(o["limit_price"] or 0)
        if exit_px <= 0:
            continue
        remaining = shares
        while remaining > 1e-8 and lots[lot_key]:
            lot = lots[lot_key][0]
            take = min(remaining, lot["shares"])
            pnl = (exit_px - lot["entry"]) * take
            closed.append(
                {
                    "ticker": ticker,
                    "sleeve": sleeve,
                    "shares": take,
                    "entry": lot["entry"],
                    "exit": exit_px,
                    "pnl_usd": pnl,
                    "return_pct": (exit_px / lot["entry"] - 1) * 100 if lot["entry"] else 0,
                    "entry_reason": lot["entry_reason"],
                    "exit_reason": o.get("reason"),
                    "entered_at": lot["entered_at"],
                    "exited_at": o["created_at"],
                    "exit_order_id": o.get("id"),
                    "sector": o.get("sector"),
                }
            )
            lot["shares"] -= take
            remaining -= take
            if lot["shares"] <= 1e-8:
                lots[lot_key].pop(0)
    return closed


def closed_trades_to_journal_rows(closed: list[dict]) -> list[dict]:
    rows: list[dict] = []
    for rec in closed:
        sh = int(round(rec["shares"]))
        if sh <= 0:
            continue
        rows.append(
            {
                "id": _journal_id(rec),
                "desk": DESK,
                "symbol": rec["ticker"],
                "side": "LONG",
                "shares": sh,
                "entry_price": float(rec["entry"]),
                "exit_price": float(rec["exit"]),
                "pnl_usd": round(float(rec["pnl_usd"]), 2),
                "return_pct": round(float(rec["return_pct"]), 4),
                "sector": rec.get("sector"),
                "entry_reason": rec.get("entry_reason"),
                "exit_reason": rec.get("exit_reason"),
                "entered_at": rec.get("entered_at"),
                "exited_at": rec.get("exited_at"),
                "exit_order_id": rec.get("exit_order_id"),
            }
        )
    return rows


def sync_cash_trading_journal(sb: Client) -> int:
    orders = fetch_all(
        sb,
        "paper_cash_orders",
        "id, run_id, ticker, sleeve, action, type, shares, limit_price, reason, sector, created_at",
        order=("created_at", False),
    )
    closed = closed_cash_trades(orders)
    rows = closed_trades_to_journal_rows(closed)
    if not rows:
        return 0
    sb.table("trading_journal").upsert(rows, on_conflict="id").execute()
    logger.info("trading_journal: upserted %s CASH closed trade(s)", len(rows))
    return len(rows)


def main() -> None:
    import os

    from dotenv import load_dotenv
    from supabase import create_client

    load_dotenv()
    load_dotenv(".env.local")
    url = os.getenv("SUPABASE_URL", "")
    key = os.getenv("SUPABASE_SERVICE_KEY", "")
    if not url or not key:
        raise SystemExit("Set SUPABASE_URL and SUPABASE_SERVICE_KEY")
    sb = create_client(url, key)
    n = sync_cash_trading_journal(sb)
    print(f"Upserted {n} trading_journal row(s) for desk={DESK}")


if __name__ == "__main__":
    main()