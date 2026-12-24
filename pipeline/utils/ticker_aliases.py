"""Legacy ticker aliases shared with the Next.js app (shared/ticker_aliases.json)."""
from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

_ALIASES_PATH = Path(__file__).resolve().parents[2] / "shared" / "ticker_aliases.json"


@lru_cache(maxsize=1)
def _alias_map() -> dict[str, str]:
    if not _ALIASES_PATH.is_file():
        return {}
    raw = json.loads(_ALIASES_PATH.read_text(encoding="utf-8"))
    out: dict[str, str] = {}
    for alias, canonical in raw.items():
        a = str(alias).strip().upper()
        c = str(canonical).strip().upper()
        if a and c:
            out[a] = c
    return out


def resolve_ticker_alias(symbol: str) -> str:
    sym = (symbol or "").strip().upper()
    if not sym:
        return sym
    return _alias_map().get(sym, sym)