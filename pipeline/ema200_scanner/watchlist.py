"""Watchlist filter — single 200 EMA watchlist (WATCH | CONFIRMED)."""
from __future__ import annotations

from typing import Any

from pipeline.ema200_scanner.config.loader import load_config


def watchlist_thresholds(cfg: dict[str, Any] | None = None) -> dict[str, float | int | bool]:
    cfg = cfg or load_config()
    touch = cfg.get("touch", {})
    trend = cfg.get("trend", {})
    wl = cfg.get("watchlist", {})
    return {
        "shortlist_atr": float(touch.get("shortlist_atr", 1.5)),
        "min_days_above": int(wl.get("min_days_above", trend.get("min_days_above", 20))),
        "min_slope": float(wl.get("min_slope", trend.get("min_slope", 0.0))),
        "require_close_above_ema": bool(wl.get("require_close_above_ema", True)),
        "require_uptrend": bool(wl.get("require_uptrend", True)),
        "above60_min": float(wl.get("above60_min", 0.6)),
    }


def _watchlist_dist_atr(row: dict[str, Any]) -> float | None:
    """Proximity to the double EMA ribbon (close + high 200 EMA); falls back to close dist."""
    raw = row.get("ribbon_dist_atr")
    if raw is None:
        raw = row.get("dist_atr")
    if raw is None:
        return None
    try:
        return abs(float(raw))
    except (TypeError, ValueError):
        return None


def _is_watch(row: dict[str, Any], th: dict[str, float | int | bool]) -> bool:
    dist_f = _watchlist_dist_atr(row)
    if dist_f is None or dist_f > float(th["shortlist_atr"]):
        return False

    close = row.get("close")
    ema = row.get("ema200")
    if close is None or ema is None:
        return False
    close_f = float(close)
    ema_f = float(ema)
    held = close_f >= ema_f

    days_above = int(row.get("days_above") or 0)
    slope = float(row.get("ema200_slope") or 0)
    uptrend = days_above >= int(th["min_days_above"]) and slope > float(th["min_slope"])
    try:
        above60 = float(row.get("above60") if row.get("above60") is not None else float("nan"))
    except (TypeError, ValueError):
        above60 = float("nan")
    trend_ctx = above60 >= float(th["above60_min"])

    if th["require_uptrend"] and not uptrend:
        return False
    if th["require_close_above_ema"] and not held:
        return False
    if not trend_ctx:
        return False
    return True


def weekly_context(row: dict[str, Any]) -> str | None:
    """ABOVE | BELOW weekly EMA200 context (badge only)."""
    raw = row.get("weekly_above")
    if raw is None:
        return None
    if isinstance(raw, bool):
        return "ABOVE" if raw else "BELOW"
    if str(raw).lower() in {"t", "true", "1"}:
        return "ABOVE"
    if str(raw).lower() in {"f", "false", "0"}:
        return "BELOW"
    return None


def classify_setup(row: dict[str, Any], *, cfg: dict[str, Any] | None = None) -> str | None:
    """Return WATCH | CONFIRMED if on the unified watchlist, else None."""
    th = watchlist_thresholds(cfg)
    if not _is_watch(row, th):
        return None
    if row.get("confirm_reversal") in (True, "t", "true", 1, "1"):
        return "CONFIRMED"
    return "WATCH"


def row_for_display(row: dict[str, Any], setup: str) -> dict[str, Any]:
    sym = row.get("symbol", "")
    tv = sym.replace("-", "") if sym else ""
    return {
        "symbol": sym,
        "bar_date": row.get("bar_date"),
        "state": setup,
        "setup": setup,
        "weekly_context": weekly_context(row),
        "close": row.get("close"),
        "ema200": row.get("ema200"),
        "ema200_high": row.get("ema200_high"),
        "dist_atr": row.get("dist_atr"),
        "ribbon_dist_atr": row.get("ribbon_dist_atr"),
        "days_above": row.get("days_above"),
        "above60": row.get("above60"),
        "ema200_slope": row.get("ema200_slope"),
        "rvol": row.get("rvol"),
        "regime": row.get("regime"),
        "tradingview_url": f"https://www.tradingview.com/chart/?symbol={tv}",
    }