"""Detect thin/stale/gappy prices_daily series and repair via cash EOD."""
from __future__ import annotations

import logging
import os
import time
from collections.abc import Callable
from datetime import datetime, timezone

from pipeline.clients.cash_eod import bars_to_rows, fetch_daily_bars
from pipeline.utils.price_series import finalize_price_row
from datetime import date, timedelta

from pipeline.utils.supabase import fetch_prices_since
from pipeline.utils.trading_session import series_needs_repair

logger = logging.getLogger(__name__)

MIN_HISTORY_BARS = int(os.environ.get("PRICE_REPAIR_MIN_BARS", "200"))


def latest_dates_by_symbol(
    sb,
    symbols: list[str] | None = None,
    *,
    should_continue: Callable[[], bool] | None = None,
) -> dict[str, list[str]]:
    """Pull recent dates per symbol (one paginated scan)."""
    cutoff = (date.today() - timedelta(days=420)).isoformat()
    sym_list = sorted({s for s in symbols if s}) if symbols else None
    rows = fetch_prices_since(
        sb,
        cutoff,
        select="symbol,date",
        symbols=sym_list,
        should_continue=should_continue,
    )
    want = {s.upper() for s in sym_list} if sym_list else None
    by: dict[str, list[str]] = {}
    for r in rows:
        sym = (r.get("symbol") or "").strip().upper()
        if not sym:
            continue
        if want is not None and sym not in want:
            continue
        d = str(r.get("date") or "")[:10]
        if not d:
            continue
        by.setdefault(sym, []).append(d)
    return by


def symbols_needing_repair(
    members: list[dict],
    dates_by_symbol: dict[str, list[str]],
    *,
    max_internal_gaps: int = 2,
) -> list[tuple[str, str]]:
    """Ordered list of (symbol, reason) for active universe members."""
    out: list[tuple[str, str]] = []
    for m in members:
        sym = (m.get("symbol") or "").strip().upper()
        if not sym:
            continue
        dates = dates_by_symbol.get(sym, [])
        if len(dates) < MIN_HISTORY_BARS:
            need, why = True, f"thin:{len(dates)}<{MIN_HISTORY_BARS}"
        else:
            need, why = series_needs_repair(dates, max_internal_gaps=max_internal_gaps)
        if need:
            out.append((sym, why))
    return out


def repair_symbol(
    sb,
    symbol: str,
    *,
    country: str | None,
    bars: int,
    sleep_s: float = 0.0,
) -> int:
    series, _source = fetch_daily_bars(symbol, country=country, bars=bars, sleep_s=0.0)
    rows = [finalize_price_row(r) for r in bars_to_rows(series)]
    if not rows:
        raise RuntimeError("no bars after fetch")
    sb.table("prices_daily").upsert(rows, on_conflict="symbol,date").execute()
    if sleep_s:
        time.sleep(sleep_s)
    return len(rows)


def run_price_repair(
    sb,
    members: list[dict],
    *,
    limit: int | None = None,
    bars: int = 300,
    max_internal_gaps: int = 2,
    sleep_s: float = 0.12,
    max_sec: float = 0,
) -> dict[str, int]:
    symbols = [m["symbol"] for m in members if m.get("symbol")]
    country_map = {
        (m.get("symbol") or "").upper(): m.get("country")
        for m in members
        if m.get("symbol")
    }
    t0 = time.monotonic()

    def within_budget() -> bool:
        return max_sec <= 0 or (time.monotonic() - t0) < max_sec

    dates_by = latest_dates_by_symbol(sb, symbols, should_continue=within_budget)
    if max_sec > 0 and not within_budget():
        logger.warning("price repair scan budget exhausted before planning")
        return {
            "queued": 0,
            "ok": 0,
            "fail": 0,
            "rows": 0,
            "started_at": datetime.now(timezone.utc).isoformat(),
            "stopped_early": True,
        }
    queue = symbols_needing_repair(members, dates_by, max_internal_gaps=max_internal_gaps)
    if limit and limit > 0:
        queue = queue[:limit]
    ok = 0
    fail = 0
    rows = 0
    stopped_early = False
    for idx, (sym, why) in enumerate(queue, 1):
        if not within_budget():
            logger.warning("price repair budget exhausted after %d symbols", idx - 1)
            stopped_early = True
            break
        try:
            n = repair_symbol(sb, sym, country=country_map.get(sym), bars=bars, sleep_s=sleep_s)
            ok += 1
            rows += n
            logger.info("[%d/%d] repaired %s (%s) %d bars", idx, len(queue), sym, why, n)
        except Exception:
            fail += 1
            logger.warning("[%d/%d] repair failed %s (%s)", idx, len(queue), sym, why, exc_info=True)
    out = {
        "queued": len(queue),
        "ok": ok,
        "fail": fail,
        "rows": rows,
        "started_at": datetime.now(timezone.utc).isoformat(),
    }
    if stopped_early:
        out["stopped_early"] = True
    return out