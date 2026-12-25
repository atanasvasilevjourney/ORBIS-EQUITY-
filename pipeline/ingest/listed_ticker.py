"""Validate US-style listing tickers parsed from Wikipedia / vendor feeds."""
from __future__ import annotations

import re

_LISTED_TICKER = re.compile(r"^[A-Z][A-Z0-9.\-]{0,14}$")

_HEADER_TOKENS = frozenset(
    {
        "symbol",
        "ticker",
        "constituents",
        "type",
        "operator",
        "foundation",
        "exchanges",
        "trading symbol",
        "market cap",
        "weighting method",
        "related indices",
        "website",
    }
)


def normalize_listed_ticker(raw: str) -> str:
    return str(raw or "").strip().upper().replace(".", "-")


def is_valid_listed_ticker(symbol: str) -> bool:
    """Reject Wikipedia captions, section labels, and other non-ticker table cells."""
    s = normalize_listed_ticker(symbol)
    if not s or len(s) > 15:
        return False
    if any(ch.isspace() for ch in s):
        return False
    if any(ch in s for ch in "(),[]/\\'\""):
        return False
    if s.lower() in _HEADER_TOKENS:
        return False
    if "NASDAQ" in s and "-" in s and len(s) > 6:
        return False
    return bool(_LISTED_TICKER.match(s))


def deactivate_invalid_universe_symbol_rows(sb, *, tiers: tuple[str, ...] | None = None) -> list[str]:
    """Deactivate active rows whose symbol fails validation (idempotent)."""
    tiers = tiers or ("us_large", "us_nasdaq100", "us_mid", "us_small", "us_micro")
    from datetime import datetime, timezone

    from pipeline.utils.supabase import fetch_all

    rows = fetch_all(
        sb,
        "universe_members",
        "symbol, tier, is_active",
        filters=lambda q: q.in_("tier", list(tiers)).eq("is_active", True),
    )
    bad = [r["symbol"] for r in rows if r.get("symbol") and not is_valid_listed_ticker(r["symbol"])]
    if not bad:
        return []
    now = datetime.now(timezone.utc).isoformat()
    batch_size = 100
    for i in range(0, len(bad), batch_size):
        chunk = bad[i : i + batch_size]
        sb.table("universe_members").update({"is_active": False, "updated_at": now}).in_(
            "symbol", chunk
        ).execute()
    return bad