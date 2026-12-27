"""Compute Find Great Stocks quality & valuation metrics per symbol.

Usage:
    python -m pipeline.compute.quality_valuation
    python -m pipeline.compute.quality_valuation --symbols AAPL,MSFT
"""
from __future__ import annotations

import argparse
import logging
import statistics
from collections import defaultdict
from datetime import date
from typing import Any

from dotenv import load_dotenv
from supabase import Client, create_client

from pipeline.compute.quality_valuation_math import (
    MIN_HISTORY_YEARS,
    cap_growth_rate,
    cagr,
    compute_roic,
    dcf_value_from_fcf,
    dupont_roe,
    margin_of_safety,
    return_on_risk,
    reverse_dcf_implied_growth,
    reverse_dcf_verdict,
    roic_stability_score,
    std_dev,
)
from pipeline.config.settings import SupabaseConfig
from pipeline.fundamentals.sector_class import is_financial_sector

load_dotenv()

logger = logging.getLogger(__name__)

UPSERT_BATCH = 150


def _client() -> Client:
    cfg = SupabaseConfig()
    if not cfg.url or not cfg.service_key:
        raise RuntimeError("SUPABASE_URL and SUPABASE_SERVICE_KEY required")
    return create_client(cfg.url, cfg.service_key)


def _median(vals: list[float]) -> float | None:
    if not vals:
        return None
    return float(statistics.median(vals))


def _fiscal_year_label(row: dict) -> str:
    fy = row.get("fiscal_year")
    if fy is not None:
        return str(int(fy))
    end = str(row.get("fiscal_year_end") or "")[:10]
    return end[:4] if end else ""


def normalize_annual_history(history: list[dict]) -> list[dict]:
    """One canonical row per fiscal year, sorted oldest → newest."""
    by_fy: dict[int, dict] = {}
    for row in history:
        fy = row.get("fiscal_year")
        if fy is None:
            end = str(row.get("fiscal_year_end") or "")[:10]
            fy = int(end[:4]) if len(end) >= 4 else None
        if fy is None:
            continue
        fy_int = int(fy)
        prev = by_fy.get(fy_int)
        if prev is None or str(row.get("fiscal_year_end") or "") > str(
            prev.get("fiscal_year_end") or ""
        ):
            by_fy[fy_int] = row
    return [by_fy[k] for k in sorted(by_fy)]


def _history_bars(rows: list[dict], key: str) -> list[dict]:
    out = []
    for r in rows:
        v = r.get(key)
        if v is None:
            continue
        out.append({"year": _fiscal_year_label(r), "value": float(v)})
    return out


def _total_debt(row: dict) -> float | None:
    st = row.get("short_term_debt")
    lt = row.get("long_term_debt")
    if st is None and lt is None:
        return None
    return float(st or 0) + float(lt or 0)


def compute_symbol_metrics(
    symbol: str,
    history: list[dict],
    *,
    market_cap: float | None,
    sector: str | None,
    industry: str | None,
    company_name: str | None,
    tier: str | None,
    price_closes: dict[int, list[float]],
) -> dict[str, Any]:
    hist = normalize_annual_history(history)
    years = len(hist)
    sufficient = years >= MIN_HISTORY_YEARS
    financial = is_financial_sector(sector, industry)

    latest = hist[-1] if hist else {}
    ten = hist[-MIN_HISTORY_YEARS:] if len(hist) >= MIN_HISTORY_YEARS else hist

    roics = [
        compute_roic(r.get("operating_income"), r.get("total_assets"), r.get("total_equity"))
        for r in ten
    ]
    roics_clean = [x for x in roics if x is not None]
    roic_avg = sum(roics_clean) / len(roics_clean) if roics_clean else None
    roic_vol = std_dev(roics_clean) if len(roics_clean) >= 2 else None
    roic_latest = compute_roic(
        latest.get("operating_income"),
        latest.get("total_assets"),
        latest.get("total_equity"),
    )
    stability_ratio = (roic_avg / roic_vol) if roic_avg is not None and roic_vol and roic_vol > 0 else None

    fcf_margins = []
    for r in ten:
        rev = r.get("revenue")
        fcf = r.get("free_cash_flow")
        if rev and fcf is not None and rev > 0:
            fcf_margins.append(float(fcf) / float(rev))
    fcf_margin_latest = None
    if latest.get("revenue") and latest.get("free_cash_flow") is not None and latest["revenue"] > 0:
        fcf_margin_latest = float(latest["free_cash_flow"]) / float(latest["revenue"])

    debt = _total_debt(latest)
    equity = latest.get("total_equity")
    dte = (debt / equity) if debt is not None and equity and equity > 0 else None
    int_cov = (
        latest.get("operating_income") / latest["interest_expense"]
        if latest.get("operating_income") is not None
        and latest.get("interest_expense")
        and latest["interest_expense"] > 0
        else None
    )
    cash = latest.get("cash_and_equivalents")
    cash_to_debt = (cash / debt) if cash is not None and debt and debt > 0 else None
    fcf_to_debt = (
        latest.get("free_cash_flow") / debt
        if latest.get("free_cash_flow") is not None and debt and debt > 0
        else None
    )

    roe, npm, ato, lev = dupont_roe(
        latest.get("net_income"),
        latest.get("revenue"),
        latest.get("total_assets"),
        latest.get("total_equity"),
    )

    rev_cagr = None
    earn_cagr = None
    fcf_cagr = None
    if sufficient and len(ten) >= MIN_HISTORY_YEARS:
        first, last = ten[0], ten[-1]
        rev_cagr = cagr(first.get("revenue"), last.get("revenue"), MIN_HISTORY_YEARS)
        earn_cagr = cagr(first.get("net_income"), last.get("net_income"), MIN_HISTORY_YEARS)
        fcf_cagr = cagr(first.get("free_cash_flow"), last.get("free_cash_flow"), MIN_HISTORY_YEARS)

    dcf_val = None
    mos = None
    dcf_basis = None
    growth_used = None
    implied_g = None
    spread = None
    verdict = None

    if not financial and sufficient:
        base_fcf = None
        for r in reversed(hist):
            f = r.get("free_cash_flow")
            if f is not None and float(f) > 0:
                base_fcf = float(f)
                break
        growth_used = cap_growth_rate(rev_cagr)
        if base_fcf and growth_used is not None:
            dcf_basis = base_fcf
            dcf_val = dcf_value_from_fcf(base_fcf, growth_used)
            mos = margin_of_safety(dcf_val, market_cap)
            if market_cap and market_cap > 0:
                implied_g = reverse_dcf_implied_growth(base_fcf, market_cap)
                if implied_g is not None and rev_cagr is not None:
                    spread = rev_cagr - implied_g
                    verdict = reverse_dcf_verdict(spread)

    row: dict[str, Any] = {
        "symbol": symbol,
        "company_name": company_name,
        "sector": sector,
        "industry": industry,
        "tier": tier,
        "market_cap": market_cap,
        "years_of_history": years,
        "has_sufficient_history": sufficient,
        "is_financial_sector": financial,
        "roic_latest": roic_latest if sufficient else None,
        "roic_avg_10y": roic_avg if sufficient else None,
        "roic_volatility_10y": roic_vol if sufficient else None,
        "roic_stability_ratio": stability_ratio if sufficient else None,
        "roic_stability_score": roic_stability_score(roic_avg, roic_vol) if sufficient else None,
        "fcf_latest": latest.get("free_cash_flow"),
        "fcf_margin_latest": fcf_margin_latest,
        "fcf_margin_median_10y": _median(fcf_margins) if sufficient else None,
        "history_fcf_margin_10y": [
            {
                "year": _fiscal_year_label(r),
                "value": (float(r["free_cash_flow"]) / float(r["revenue"]))
                if r.get("revenue") and r.get("free_cash_flow") is not None and r["revenue"] > 0
                else None,
            }
            for r in ten
        ]
        if sufficient
        else [],
        "debt_to_equity": dte,
        "interest_coverage": int_cov,
        "cash_to_debt": cash_to_debt,
        "fcf_to_debt": fcf_to_debt,
        "roe_latest": roe,
        "net_profit_margin": npm,
        "asset_turnover": ato,
        "financial_leverage": lev,
        "dupont_revenue": latest.get("revenue"),
        "dupont_net_income": latest.get("net_income"),
        "dupont_total_assets": latest.get("total_assets"),
        "dupont_total_equity": latest.get("total_equity"),
        "return_on_risk_3y": return_on_risk(price_closes.get(3, [])) if price_closes.get(3) else None,
        "return_on_risk_5y": return_on_risk(price_closes.get(5, [])) if price_closes.get(5) else None,
        "return_on_risk_10y": return_on_risk(price_closes.get(10, [])) if price_closes.get(10) else None,
        "revenue_cagr_10y": rev_cagr if sufficient else None,
        "earnings_cagr_10y": earn_cagr if sufficient else None,
        "fcf_cagr_10y": fcf_cagr if sufficient else None,
        "history_revenue_10y": _history_bars(ten, "revenue") if sufficient else [],
        "dcf_value": dcf_val if not financial else None,
        "dcf_margin_of_safety": mos if not financial else None,
        "dcf_fcf_basis": dcf_basis if not financial else None,
        "dcf_growth_rate_used": growth_used if not financial else None,
        "reverse_dcf_implied_growth": implied_g if not financial else None,
        "reverse_dcf_revenue_cagr": rev_cagr if not financial and sufficient else None,
        "reverse_dcf_spread": spread if not financial else None,
        "reverse_dcf_verdict": verdict if not financial else None,
    }

    if sufficient:
        roic_hist = []
        for r in ten:
            rv = compute_roic(r.get("operating_income"), r.get("total_assets"), r.get("total_equity"))
            roic_hist.append({"year": _fiscal_year_label(r), "value": rv})
        row["history_roic_10y"] = roic_hist

    return row


def load_annual_history(sb: Client, symbols: list[str] | None) -> dict[str, list[dict]]:
    from pipeline.utils.supabase import fetch_all

    if symbols:
        out: dict[str, list[dict]] = defaultdict(list)
        for i in range(0, len(symbols), 200):
            chunk = symbols[i : i + 200]
            rows = fetch_all(
                sb,
                "financial_annual_history",
                "*",
                filters=lambda q, c=chunk: q.in_("symbol", c),
                order=("fiscal_year_end", False),
            )
            for r in rows:
                out[r["symbol"]].append(r)
        return dict(out)

    rows = fetch_all(sb, "financial_annual_history", "*", order=("symbol", False))
    grouped: dict[str, list[dict]] = defaultdict(list)
    for r in rows:
        grouped[r["symbol"]].append(r)
    return dict(grouped)


def load_price_windows(sb: Client, symbols: list[str]) -> dict[str, dict[int, list[float]]]:
    """Per-symbol adjusted closes for 3Y / 5Y / 10Y (~252d/yr) using keyset batches."""
    from pipeline.utils.supabase import fetch_prices_since, price_history_cutoff

    as_of = date.today()
    windows = {3: 252 * 3, 5: 252 * 5, 10: 252 * 10}
    longest = windows[10]
    cutoff = price_history_cutoff(as_of, longest)
    by_sym: dict[str, list[tuple[str, float]]] = defaultdict(list)

    for i in range(0, len(symbols), 250):
        chunk = symbols[i : i + 250]
        rows = fetch_prices_since(
            sb,
            cutoff,
            select="symbol,date,adj_close,close",
            symbols=chunk,
        )
        for r in rows:
            px = r.get("adj_close") or r.get("close")
            if px is None:
                continue
            by_sym[r["symbol"]].append((str(r["date"])[:10], float(px)))

    result: dict[str, dict[int, list[float]]] = {}
    for sym, series in by_sym.items():
        series.sort(key=lambda x: x[0])
        closes = [p for _, p in series]
        result[sym] = {}
        for yrs, bars in windows.items():
            result[sym][yrs] = closes[-bars:] if len(closes) >= 20 else closes
    return result


def run_compute(sb: Client | None = None, symbols: list[str] | None = None) -> int:
    sb = sb or _client()
    from pipeline.utils.supabase import fetch_all

    meta_rows = fetch_all(
        sb,
        "universe_members",
        "symbol, company_name, sector, industry, tier",
        filters=lambda q: q.eq("is_active", True),
    )
    meta = {r["symbol"]: r for r in meta_rows}
    caps = fetch_all(sb, "fundamentals_snapshot", "symbol, market_cap")
    cap_map = {r["symbol"]: r.get("market_cap") for r in caps}

    history = load_annual_history(sb, symbols)
    sym_list = sorted(history.keys()) if symbols else sorted(history.keys())
    if not sym_list:
        logger.warning("No financial_annual_history rows — run ingest backfill first")
        return 0

    prices = load_price_windows(sb, sym_list)
    metrics_rows: list[dict] = []
    for sym in sym_list:
        m = meta.get(sym, {})
        metrics_rows.append(
            compute_symbol_metrics(
                sym,
                history[sym],
                market_cap=cap_map.get(sym),
                sector=m.get("sector"),
                industry=m.get("industry"),
                company_name=m.get("company_name"),
                tier=m.get("tier"),
                price_closes=prices.get(sym, {}),
            )
        )

    upserted = 0
    for i in range(0, len(metrics_rows), UPSERT_BATCH):
        batch = metrics_rows[i : i + UPSERT_BATCH]
        sb.table("quality_valuation_metrics").upsert(batch, on_conflict="symbol").execute()
        upserted += len(batch)
    logger.info("quality_valuation_metrics upserted %d rows", upserted)
    return upserted


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
    p = argparse.ArgumentParser()
    p.add_argument("--symbols", type=str, default="")
    args = p.parse_args()
    syms = [s.strip().upper() for s in args.symbols.split(",") if s.strip()] or None
    run_compute(symbols=syms)


if __name__ == "__main__":
    main()