"""Refresh fundamentals_snapshot price / volume / 52-week range from prices_daily."""
from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any

from datetime import date, timedelta

from pipeline.utils.supabase import fetch_all, fetch_prices_since

logger = logging.getLogger(__name__)

_LOOKBACK_SESSIONS = 264


def _effective_high_low(rows: list[dict]) -> tuple[float | None, float | None, float | None, float | None, str | None, int | None]:
    """Return price, volume, week_low, week_high, as_of, avg_volume."""
    if not rows:
        return None, None, None, None, None, None
    series = sorted(rows, key=lambda r: str(r.get("date") or ""))[-_LOOKBACK_SESSIONS:]
    as_of = str(series[-1].get("date") or "")[:10]
    last = series[-1]
    try:
        price = float(last.get("adj_close") or last.get("close") or 0)
    except (TypeError, ValueError):
        price = 0.0
    if price <= 0:
        price = None
    try:
        vol = int(last.get("volume") or 0)
    except (TypeError, ValueError):
        vol = None
    if vol is not None and vol <= 0:
        vol = None
    highs: list[float] = []
    lows: list[float] = []
    vols: list[float] = []
    for r in series:
        for key, bucket in (("high", highs), ("low", lows)):
            try:
                v = float(r.get(key) or 0)
                if v > 0:
                    bucket.append(v)
            except (TypeError, ValueError):
                pass
        try:
            v = float(r.get("volume") or 0)
            if v > 0:
                vols.append(v)
        except (TypeError, ValueError):
            pass
    week_high = max(highs) if highs else None
    week_low = min(lows) if lows else None
    avg_volume = int(sum(vols) / len(vols)) if vols else None
    return price, vol, week_low, week_high, as_of, avg_volume


def _range_implausible(low: float | None, high: float | None, price: float | None) -> bool:
    if low is None or high is None or price is None or low <= 0 or high <= 0 or price <= 0:
        return True
    if high < low:
        return True
    if price > high * 1.05 or price < low * 0.95:
        return True
    if high > price * 2.5:
        return True
    if high > low * 2.2:
        return True
    return False


def patch_from_tape(existing: dict | None, tape: dict[str, Any]) -> dict[str, Any]:
    """Merge tape fields; overwrite stale vendor 52-week range and lagging price."""
    cur = existing or {}
    patch: dict[str, Any] = {}
    price = tape.get("price")
    if price is not None:
        snap_px = cur.get("price")
        if snap_px is None or abs(float(snap_px) - float(price)) / float(price) > 0.02:
            patch["price"] = round(float(price), 4)
    for key in ("volume", "average_volume"):
        val = tape.get(key)
        if val is not None and cur.get(key) != val:
            patch[key] = val
    w_low = tape.get("week_52_low")
    w_high = tape.get("week_52_high")
    if w_low is not None and w_high is not None:
        if _range_implausible(cur.get("week_52_low"), cur.get("week_52_high"), price or cur.get("price")):
            patch["week_52_low"] = round(float(w_low), 4)
            patch["week_52_high"] = round(float(w_high), 4)
        elif cur.get("week_52_high") and float(w_high) < float(cur["week_52_high"]) * 0.98:
            patch["week_52_low"] = round(float(w_low), 4)
            patch["week_52_high"] = round(float(w_high), 4)
    return patch


def sync_fundamentals_from_prices(sb) -> int:
    universe = fetch_all(
        sb,
        "universe_members",
        "symbol",
        filters=lambda q: q.eq("is_active", True),
    )
    symbols = [r["symbol"] for r in universe if r.get("symbol")]
    if not symbols:
        return 0
    snap = {
        r["symbol"]: r
        for r in fetch_all(sb, "fundamentals_snapshot", "symbol, price, volume, average_volume, week_52_low, week_52_high")
        if r.get("symbol")
    }
    cutoff = (date.today() - timedelta(days=400)).isoformat()
    all_rows = fetch_prices_since(
        sb,
        cutoff,
        select="symbol, date, open, high, low, close, adj_close, volume",
    )
    by: dict[str, list[dict]] = {}
    sym_set = {s.upper() for s in symbols}
    for r in all_rows:
        sym = (r.get("symbol") or "").upper()
        if sym not in sym_set:
            continue
        by.setdefault(sym, []).append(r)

    now = datetime.now(timezone.utc).isoformat()
    updates: list[dict] = []
    for sym in symbols:
        tape_rows = by.get(sym.upper(), [])
        if len(tape_rows) < 20:
            continue
        price, vol, wlow, whigh, _as_of, avg_vol = _effective_high_low(tape_rows)
        if price is None:
            continue
        tape = {
            "price": price,
            "volume": vol,
            "average_volume": avg_vol,
            "week_52_low": wlow,
            "week_52_high": whigh,
        }
        patch = patch_from_tape(snap.get(sym), tape)
        if not patch:
            continue
        patch["symbol"] = sym
        patch["updated_at"] = now
        updates.append(patch)

    for i in range(0, len(updates), 200):
        batch = updates[i : i + 200]
        sb.table("fundamentals_snapshot").upsert(batch, on_conflict="symbol").execute()
    logger.info("Tape snapshot refresh: %d symbols patched", len(updates))
    return len(updates)


if __name__ == "__main__":
    import os

    from dotenv import load_dotenv
    from supabase import create_client

    load_dotenv()
    logging.basicConfig(level=logging.INFO)
    sb = create_client(os.environ["SUPABASE_URL"], os.environ["SUPABASE_SERVICE_KEY"])
    sync_fundamentals_from_prices(sb)