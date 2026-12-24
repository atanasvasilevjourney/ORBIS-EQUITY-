"""Resolve company display names without requiring fundamentals_snapshot.company_name."""
from __future__ import annotations

from pipeline.utils.supabase import fetch_all
from pipeline.utils.supabase_errors import is_missing_column


def universe_company_names(sb) -> dict[str, str]:
    rows = fetch_all(sb, "universe_members", "symbol, company_name")
    return {
        (r.get("symbol") or "").upper(): (r.get("company_name") or "").strip()
        for r in rows
        if r.get("symbol")
    }


def fundamentals_company_names(sb) -> dict[str, str]:
    try:
        rows = fetch_all(sb, "fundamentals_snapshot", "symbol, company_name")
    except Exception as exc:
        if is_missing_column(exc):
            return {}
        raise
    return {
        (r.get("symbol") or "").upper(): (r.get("company_name") or "").strip()
        for r in rows
        if r.get("symbol") and r.get("company_name")
    }


def resolve_company_name(symbol: str, universe: dict[str, str], fundamentals: dict[str, str]) -> str:
    sym = (symbol or "").upper()
    return fundamentals.get(sym) or universe.get(sym) or ""