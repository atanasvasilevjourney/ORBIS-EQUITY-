"""Nasdaq Trader symbol directory — shared parse/filter helpers for exchange listings."""
from __future__ import annotations

import logging
import re
import time

import requests

logger = logging.getLogger(__name__)

NASDAQ_LISTED_URL = "https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqlisted.txt"
NYSE_OTHER_LISTED_URL = "https://www.nasdaqtrader.com/dynamic/SymDir/otherlisted.txt"
NYSE_EXCHANGE_CODE = "N"

# Do not overwrite index / broad-listing tiers when syncing exchange files.
INDEX_TIERS = frozenset({"us_large", "us_nasdaq100"})
LISTING_TIERS = frozenset({"us_nasdaq_listed", "us_nyse_listed"})
PROTECTED_UNIVERSE_TIERS = INDEX_TIERS | LISTING_TIERS

# Word-bounded so "Community" / "Bright" / "United" stay listed.
_NON_COMMON_NAME = re.compile(
    r"\b(warrants?|units?|rights?|preferred|preference|debentures?)\b"
    r"|senior notes?"
    r"|notes due"
    r"|subordinated notes?"
    r"|depositary shares?",
    re.IGNORECASE,
)

_PREFERRED_SYMBOL = re.compile(r"-P[A-Z0-9]+$")


def _header_index(header: list[str], name: str) -> int | None:
    lowered = [col.strip().lower() for col in header]
    key = name.lower()
    return lowered.index(key) if key in lowered else None


def _flag(parts: list[str], idx: int | None) -> str:
    if idx is None or idx >= len(parts):
        return "N"
    return parts[idx].strip().upper()


def _is_non_common_name(name: str) -> bool:
    return _NON_COMMON_NAME.search(name) is not None


def _normalize_symbol(raw: str) -> str:
    return raw.strip().upper().replace(".", "-")


def parse_nasdaq_listed_text(text: str) -> list[dict[str, str]]:
    """Parse nasdaqlisted.txt; keep common stock, skip ETFs, test issues, structured names."""
    lines = [ln.strip() for ln in text.strip().splitlines() if ln.strip()]
    if not lines:
        return []
    header = [col.strip() for col in lines[0].split("|")]
    idx_test = _header_index(header, "Test Issue")
    idx_etf = _header_index(header, "ETF")
    idx_next = _header_index(header, "NextShares")
    if idx_test is None:
        idx_test = 3
    if idx_etf is None:
        idx_etf = 6

    out: list[dict[str, str]] = []
    for line in lines[1:]:
        if line.startswith("File Creation Time"):
            break
        parts = line.split("|")
        if len(parts) < 2:
            continue
        sym = _normalize_symbol(parts[0])
        if not sym or sym == "SYMBOL":
            continue
        if _flag(parts, idx_test) == "Y" or _flag(parts, idx_etf) == "Y":
            continue
        if _flag(parts, idx_next) == "Y":
            continue
        name = parts[1].strip() if len(parts) > 1 else sym
        if _is_non_common_name(name):
            continue
        out.append({"symbol": sym, "company_name": name})
    return out


def parse_nyse_otherlisted_text(text: str) -> list[dict[str, str]]:
    """Parse otherlisted.txt; keep NYSE (Exchange=N) common stocks only."""
    lines = [ln.strip() for ln in text.strip().splitlines() if ln.strip()]
    if not lines:
        return []
    header = [col.strip() for col in lines[0].split("|")]
    idx_ex = _header_index(header, "Exchange")
    idx_etf = _header_index(header, "ETF")
    idx_test = _header_index(header, "Test Issue")
    if idx_ex is None:
        idx_ex = 2
    if idx_etf is None:
        idx_etf = 4
    if idx_test is None:
        idx_test = 6

    out: list[dict[str, str]] = []
    for line in lines[1:]:
        if line.startswith("File Creation Time"):
            break
        parts = line.split("|")
        if len(parts) < 2:
            continue
        sym = _normalize_symbol(parts[0])
        if not sym or sym == "ACT SYMBOL":
            continue
        if _PREFERRED_SYMBOL.search(sym):
            continue
        ex = parts[idx_ex].strip().upper() if idx_ex < len(parts) else ""
        if ex != NYSE_EXCHANGE_CODE:
            continue
        if _flag(parts, idx_test) == "Y" or _flag(parts, idx_etf) == "Y":
            continue
        name = parts[1].strip() if len(parts) > 1 else sym
        if _is_non_common_name(name):
            continue
        out.append({"symbol": sym, "company_name": name})
    return out


def partition_listed_sync(
    listed_symbols: set[str],
    existing: list[dict],
    listing_tier: str,
) -> tuple[set[str], set[str], set[str]]:
    """Return ``(upsert_symbols, preserved_index_symbols, stale_symbols)``."""
    tier_by_symbol: dict[str, str] = {}
    for row in existing:
        sym = row.get("symbol")
        if sym:
            tier_by_symbol[str(sym)] = str(row.get("tier") or "")
    preserved = {s for s in listed_symbols if tier_by_symbol.get(s) in INDEX_TIERS}
    upserts = listed_symbols - preserved
    stale = {
        sym
        for sym, tier in tier_by_symbol.items()
        if tier == listing_tier and sym not in listed_symbols
    }
    return upserts, preserved, stale


def fetch_trader_listing_text(
    url: str,
    *,
    timeout: float = 60,
    retries: int = 3,
    backoff_sec: float = 2.0,
) -> str:
    """GET a Nasdaq Trader pipe file with retries on transient failures."""
    headers = {"User-Agent": "IskrelEquity-Universe/1.0"}
    last_err: Exception | None = None
    for attempt in range(1, retries + 1):
        try:
            resp = requests.get(url, timeout=timeout, headers=headers)
            resp.raise_for_status()
            return resp.text
        except (requests.RequestException, OSError) as err:
            last_err = err
            if attempt >= retries:
                break
            sleep = backoff_sec * attempt
            logger.warning(
                "Trader listing fetch failed (attempt %d/%d) %s — retry in %.1fs",
                attempt,
                retries,
                url,
                sleep,
            )
            time.sleep(sleep)
    assert last_err is not None
    raise last_err