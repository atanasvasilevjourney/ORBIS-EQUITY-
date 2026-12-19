"""Stateful paper harness for the CASH desk (TEMA + Carver sleeves).

Reconciles nightly `perps_desk` targets against `paper_cash_book`, writes
`paper_cash_orders`, and refreshes realized / unrealized P&L on each run.

Paper only — EOD close fills, no slippage model (extend later like LOOP costs).

Usage (normally invoked from perps_desk):
    python -m pipeline.compute.portfolio_cash
"""
from __future__ import annotations

import logging
import uuid
from collections import defaultdict
from datetime import date, datetime, timezone
from typing import Any

from supabase import Client

from pipeline.compute.perps_math import EQUITY
from pipeline.compute.sync_cash_journal import sync_cash_trading_journal
from pipeline.utils.supabase import fetch_all

logger = logging.getLogger(__name__)


def _parse_date(v) -> date | None:
    if not v:
        return None
    if isinstance(v, date) and not isinstance(v, datetime):
        return v
    try:
        return date.fromisoformat(str(v)[:10])
    except ValueError:
        return None


def _lot_key(sleeve: str, symbol: str) -> str:
    return f"{sleeve}:{symbol}"


def _targets_from_rows(rows: list[dict]) -> dict[tuple[str, str], dict]:
    out: dict[tuple[str, str], dict] = {}
    for r in rows:
        sym = r["symbol"]
        last = float(r.get("last_px") or 0)
        if r.get("in_tema_book") and float(r.get("tema_shares") or 0) > 0:
            out[("tema", sym)] = {
                "shares": float(r["tema_shares"]),
                "last": last,
                "stop": r.get("tema_stop"),
                "sector": r.get("sector"),
                "company_name": r.get("company_name"),
            }
        if r.get("in_carver_book") and float(r.get("carver_shares") or 0) > 0:
            out[("carver", sym)] = {
                "shares": float(r["carver_shares"]),
                "last": last,
                "stop": None,
                "sector": r.get("sector"),
                "company_name": r.get("company_name"),
            }
    return out


def _apply_tema_stops(
    book: list[dict],
    price_by_sym: dict[str, float],
) -> set[tuple[str, str]]:
    blocked: set[tuple[str, str]] = set()
    for pos in book:
        if pos.get("sleeve") != "tema":
            continue
        sym = pos["symbol"]
        stop = pos.get("stop")
        last = price_by_sym.get(sym)
        if stop is None or last is None:
            continue
        try:
            stop_f = float(stop)
        except (TypeError, ValueError):
            continue
        if last <= stop_f:
            blocked.add(("tema", sym))
    return blocked


def _replay_state(orders: list[dict], today: date) -> tuple[float, dict[str, list[dict]], dict[str, date]]:
    """Return (cash_usd, open_lots per sleeve:symbol, opened_at)."""
    cash = EQUITY
    open_lots: dict[str, list[dict]] = defaultdict(list)
    opened_at: dict[str, date] = {}
    for o in sorted(orders, key=lambda x: x["created_at"]):
        key = _lot_key(o["sleeve"], o["ticker"])
        sh = float(o["shares"])
        px = float(o["limit_price"] or 0)
        if o["action"] == "BUY":
            cash -= sh * px
            open_lots[key].append({"shares": sh, "entry": px})
            if key not in opened_at:
                opened_at[key] = _parse_date(o["created_at"]) or today
        elif o["action"] == "SELL" and px > 0:
            cash += sh * px
            rem = sh
            while rem > 1e-8 and open_lots[key]:
                lot = open_lots[key][0]
                take = min(rem, lot["shares"])
                lot["shares"] -= take
                rem -= take
                if lot["shares"] <= 1e-8:
                    open_lots[key].pop(0)
    return cash, open_lots, opened_at


def reconcile_paper_book(
    sb: Client,
    *,
    run_id: str,
    asof_date: str,
    desk_rows: list[dict],
    desk_config: dict[str, Any],
) -> dict[str, Any]:
    today = _parse_date(asof_date) or date.today()
    now = datetime.now(timezone.utc).isoformat()
    price_by_sym = {r["symbol"]: float(r.get("last_px") or 0) for r in desk_rows}

    book = fetch_all(sb, "paper_cash_book", "*")
    targets = _targets_from_rows(desk_rows)
    stop_out = _apply_tema_stops(book, price_by_sym)
    for key in stop_out:
        targets.pop(key, None)

    book_map = {(p["sleeve"], p["symbol"]): p for p in book}
    orders: list[dict] = []

    def emit(
        sleeve: str,
        sym: str,
        action: str,
        otype: str,
        shares: float,
        px: float,
        reason: str,
        sector: str | None,
    ) -> None:
        if shares <= 1e-8 or px <= 0:
            return
        orders.append(
            {
                "id": f"cash-{uuid.uuid4().hex[:20]}",
                "run_id": run_id,
                "ticker": sym,
                "sleeve": sleeve,
                "action": action,
                "type": otype,
                "shares": round(shares, 4),
                "limit_price": round(px, 4),
                "reason": reason,
                "sector": sector,
                "created_at": now,
            }
        )

    keys = set(book_map.keys()) | set(targets.keys())
    for sleeve, sym in sorted(keys):
        cur = book_map.get((sleeve, sym))
        tgt = targets.get((sleeve, sym))
        cur_sh = float(cur["shares"]) if cur else 0.0
        tgt_sh = float(tgt["shares"]) if tgt else 0.0
        px = float(
            (tgt or {}).get("last")
            or (cur or {}).get("last")
            or price_by_sym.get(sym, 0)
        )
        sector = (tgt or cur or {}).get("sector")

        if (sleeve, sym) in stop_out and cur_sh > 0:
            emit(sleeve, sym, "SELL", "EXIT", cur_sh, px, "tema_atr_stop", sector)
            continue

        delta = tgt_sh - cur_sh
        if abs(delta) < 1e-6:
            continue
        if delta > 0:
            reason = "tema_enter" if sleeve == "tema" else "carver_rebal"
            emit(sleeve, sym, "BUY", "ENTER" if cur_sh <= 0 else "RESIZE", delta, px, reason, sector)
        else:
            if tgt_sh <= 0:
                reason = (
                    "tema_atr_stop"
                    if (sleeve, sym) in stop_out
                    else ("macd_close" if sleeve == "tema" else "carver_flat")
                )
                emit(sleeve, sym, "SELL", "EXIT", -delta, px, reason, sector)
            else:
                emit(sleeve, sym, "SELL", "RESIZE", -delta, px, "carver_resize", sector)

    if orders:
        sb.table("paper_cash_orders").upsert(orders, on_conflict="id").execute()

    all_orders = fetch_all(
        sb,
        "paper_cash_orders",
        "id, run_id, ticker, sleeve, action, type, shares, limit_price, reason, sector, created_at",
        order=("created_at", False),
    )
    cash_usd, open_lots, opened_at = _replay_state(all_orders, today)

    new_book: list[dict] = []
    deployed = 0.0
    unrealized = 0.0
    for key, lot_list in open_lots.items():
        if not lot_list:
            continue
        sleeve, sym = key.split(":", 1)
        total_sh = sum(l["shares"] for l in lot_list)
        if total_sh <= 1e-8:
            continue
        w_entry = sum(l["shares"] * l["entry"] for l in lot_list) / total_sh
        meta = targets.get((sleeve, sym), {})
        last = float(meta.get("last") or price_by_sym.get(sym, 0) or w_entry)
        u = (last - w_entry) * total_sh
        unrealized += u
        deployed += last * total_sh
        opened = opened_at.get(key) or today
        new_book.append(
            {
                "symbol": sym,
                "sleeve": sleeve,
                "run_id": run_id,
                "company_name": meta.get("company_name"),
                "side": "LONG",
                "shares": round(total_sh, 4),
                "entry": round(w_entry, 4),
                "last": round(last, 4),
                "stop": meta.get("stop"),
                "sector": meta.get("sector"),
                "reason": f"{sleeve}_book",
                "unrealized_pnl_usd": round(u, 2),
                "days_held": (today - opened).days,
                "opened_at": opened.isoformat(),
                "updated_at": now,
            }
        )

    realized = 0.0
    try:
        sync_cash_trading_journal(sb)
        journal = fetch_all(
            sb,
            "trading_journal",
            "pnl_usd",
            filters=lambda q: q.eq("desk", "cash"),
        )
        realized = sum(float(r.get("pnl_usd") or 0) for r in journal)
    except Exception:
        logger.exception("cash journal sync failed")

    equity = cash_usd + deployed
    headline = (
        f"CASH paper · equity ${equity:,.0f} · realized ${realized:,.0f} · "
        f"unrealized ${unrealized:,.0f} · deployed ${deployed:,.0f}"
    )
    sb.table("paper_cash_runs").upsert(
        {
            "run_id": run_id,
            "asof_date": asof_date,
            "equity": round(equity, 2),
            "cash_usd": round(cash_usd, 2),
            "realized_pnl": round(realized, 2),
            "unrealized_pnl": round(unrealized, 2),
            "deployed_usd": round(deployed, 2),
            "names": len(new_book),
            "headline": headline,
            "config": desk_config,
            "computed_at": now,
        },
        on_conflict="run_id",
    ).execute()

    existing = {(r["symbol"], r["sleeve"]) for r in fetch_all(sb, "paper_cash_book", "symbol, sleeve")}
    keep = {(r["symbol"], r["sleeve"]) for r in new_book}
    for sym, sleeve in existing - keep:
        sb.table("paper_cash_book").delete().eq("symbol", sym).eq("sleeve", sleeve).execute()
    if new_book:
        sb.table("paper_cash_book").upsert(new_book).execute()

    logger.info("CASH harness: %d orders this run, %d open lots, %s", len(orders), len(new_book), headline)
    return {
        "orders": len(orders),
        "open_lots": len(new_book),
        "equity": equity,
        "realized_pnl": realized,
        "unrealized_pnl": unrealized,
        "headline": headline,
    }


def main() -> None:
    import os

    from dotenv import load_dotenv
    from supabase import create_client

    from pipeline.compute.perps_desk import run as run_desk

    load_dotenv()
    load_dotenv(".env.local")
    url = os.getenv("SUPABASE_URL", "")
    key = os.getenv("SUPABASE_SERVICE_KEY", "")
    if not url or not key:
        raise SystemExit("Set SUPABASE_URL and SUPABASE_SERVICE_KEY")
    sb = create_client(url, key)
    result = run_desk()
    if not result.get("run_id"):
        print(result)
        return
    rows = fetch_all(sb, "perp_names", "*", filters=lambda q: q.eq("run_id", result["run_id"]))
    runs = fetch_all(sb, "perp_runs", "config", filters=lambda q: q.eq("run_id", result["run_id"]))
    cfg = (runs[0] or {}).get("config") if runs else {}
    harness = reconcile_paper_book(
        sb,
        run_id=result["run_id"],
        asof_date=str(date.today()),
        desk_rows=rows,
        desk_config=cfg or {},
    )
    print(harness["headline"])


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    main()