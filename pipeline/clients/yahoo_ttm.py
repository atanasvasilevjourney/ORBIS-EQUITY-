"""Trailing twelve-month income metrics from Yahoo quarterly statements."""
from __future__ import annotations

import logging
from typing import Any

logger = logging.getLogger(__name__)


def _finite(val: Any) -> float | None:
    if val is None:
        return None
    try:
        f = float(val)
        if f != f:
            return None
        return f
    except (TypeError, ValueError):
        return None


def ttm_net_income_from_quarterly(symbol: str) -> tuple[float | None, str | None]:
    """Sum net income over the last four reported fiscal quarters."""
    try:
        from pipeline.clients.cash_eod import yahoo_ticker
        import yfinance as yf
    except ImportError:
        return None, None

    ticker = yahoo_ticker(symbol)
    try:
        t = yf.Ticker(ticker)
        df = t.quarterly_income_stmt
    except Exception:
        logger.debug("Yahoo quarterly income unavailable for %s", symbol, exc_info=True)
        return None, None
    if df is None or df.empty:
        return None, None
    row = None
    for label in ("Net Income", "Net Income Common Stockholders"):
        if label in df.index:
            row = df.loc[label]
            break
    if row is None:
        return None, None
    cols = list(row.index)[:4]
    if len(cols) < 4:
        return None, None
    total = 0.0
    for col in cols:
        v = _finite(row[col])
        if v is None:
            return None, None
        total += v
    latest = str(cols[0])[:10] if cols else None
    return total, latest