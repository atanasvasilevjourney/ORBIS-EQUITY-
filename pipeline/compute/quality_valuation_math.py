"""Pure math for Find Great Stocks quality & valuation layouts.

ROIC stability score (0–100): monotonic in avg/vol ratio.
  ratio = 10Y average ROIC / (10Y ROIC stdev + ε), ε=0.005 (0.5pp).
  score = clamp(round(100 * ratio / (ratio + 4)), 0, 100)
  Higher average ROIC and lower volatility → higher score; capped at 100.

DCF uses latest **annual** positive FCF (not TTM). Growth = revenue CAGR 10Y
capped to [-5%, +20%]. Discount 10%, terminal growth 2.5%.
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Sequence

EPS = 1e-9
ROIC_STABILITY_HALF = 4.0
DISCOUNT_RATE = 0.10
TERMINAL_GROWTH = 0.025
DCF_HORIZON_YEARS = 10
GROWTH_CAP_LOW = -0.05
GROWTH_CAP_HIGH = 0.20
MIN_HISTORY_YEARS = 10


def _safe_div(num: float | None, den: float | None) -> float | None:
    if num is None or den is None or abs(den) < EPS:
        return None
    return num / den


def invested_capital(total_assets: float | None, total_equity: float | None) -> float | None:
    """ROIC denominator: total equity (proxy when debt detail missing)."""
    if total_equity is not None and total_equity > 0:
        return total_equity
    return total_assets


def compute_roic(
    operating_income: float | None,
    total_assets: float | None,
    total_equity: float | None,
) -> float | None:
    cap = invested_capital(total_assets, total_equity)
    return _safe_div(operating_income, cap)


def roic_stability_score(avg_roic: float | None, vol: float | None) -> int | None:
    if avg_roic is None or vol is None:
        return None
    ratio = avg_roic / (vol + 0.005)
    raw = 100.0 * ratio / (ratio + ROIC_STABILITY_HALF)
    return int(max(0, min(100, round(raw))))


def std_dev(values: Sequence[float]) -> float | None:
    if len(values) < 2:
        return None
    mean = sum(values) / len(values)
    var = sum((x - mean) ** 2 for x in values) / (len(values) - 1)
    return math.sqrt(var)


def cagr(start: float | None, end: float | None, years: int) -> float | None:
    if start is None or end is None or years <= 0:
        return None
    if start <= 0 or end <= 0:
        return None
    return (end / start) ** (1.0 / years) - 1.0


def cap_growth_rate(rate: float | None) -> float | None:
    if rate is None:
        return None
    return max(GROWTH_CAP_LOW, min(GROWTH_CAP_HIGH, rate))


def dupont_roe(
    net_income: float | None,
    revenue: float | None,
    total_assets: float | None,
    total_equity: float | None,
) -> tuple[float | None, float | None, float | None, float | None]:
    npm = _safe_div(net_income, revenue)
    ato = _safe_div(revenue, total_assets)
    lev = _safe_div(total_assets, total_equity)
    roe = None
    if npm is not None and ato is not None and lev is not None:
        roe = npm * ato * lev
    return roe, npm, ato, lev


def max_drawdown(closes: Sequence[float]) -> float | None:
    if len(closes) < 2:
        return None
    peak = closes[0]
    max_dd = 0.0
    for px in closes:
        if px > peak:
            peak = px
        if peak > 0:
            dd = (peak - px) / peak
            if dd > max_dd:
                max_dd = dd
    return max_dd if max_dd > EPS else None


def annualized_return(closes: Sequence[float]) -> float | None:
    if len(closes) < 2:
        return None
    start, end = closes[0], closes[-1]
    if start <= 0 or end <= 0:
        return None
    years = (len(closes) - 1) / 252.0
    if years <= 0:
        return None
    return (end / start) ** (1.0 / years) - 1.0


def return_on_risk(closes: Sequence[float]) -> float | None:
    ann = annualized_return(closes)
    mdd = max_drawdown(closes)
    if ann is None or mdd is None or mdd < EPS:
        return None
    return ann / mdd


def dcf_value_from_fcf(
    base_fcf: float,
    growth_rate: float,
    *,
    discount: float = DISCOUNT_RATE,
    terminal_growth: float = TERMINAL_GROWTH,
    years: int = DCF_HORIZON_YEARS,
) -> float:
    pv = 0.0
    fcf = base_fcf
    for t in range(1, years + 1):
        fcf *= 1.0 + growth_rate
        pv += fcf / ((1.0 + discount) ** t)
    terminal_fcf = fcf * (1.0 + terminal_growth)
    terminal_value = terminal_fcf / (discount - terminal_growth)
    pv += terminal_value / ((1.0 + discount) ** years)
    return pv


def margin_of_safety(dcf_value: float | None, market_cap: float | None) -> float | None:
    if dcf_value is None or market_cap is None or dcf_value <= 0:
        return None
    return (dcf_value - market_cap) / dcf_value


def reverse_dcf_implied_growth(
    base_fcf: float,
    market_cap: float,
    *,
    discount: float = DISCOUNT_RATE,
    terminal_growth: float = TERMINAL_GROWTH,
    years: int = DCF_HORIZON_YEARS,
    tol: float = 1e-4,
    max_iter: int = 80,
) -> float | None:
    if base_fcf <= 0 or market_cap <= 0:
        return None

    def diff(g: float) -> float:
        return dcf_value_from_fcf(base_fcf, g, discount=discount, terminal_growth=terminal_growth, years=years) - market_cap

    lo, hi = -0.50, 0.80
    if diff(lo) * diff(hi) > 0:
        return None
    for _ in range(max_iter):
        mid = (lo + hi) / 2.0
        d = diff(mid)
        if abs(d) < tol * max(1.0, market_cap):
            return mid
        if d > 0:
            hi = mid
        else:
            lo = mid
    return (lo + hi) / 2.0


def reverse_dcf_verdict(spread: float | None) -> str | None:
    """spread = historical revenue CAGR − implied FCF growth."""
    if spread is None:
        return None
    if spread >= 0.03:
        return "UNDERVALUED"
    if spread <= -0.03:
        return "OVERVALUED"
    return "FAIR"


@dataclass
class AnnualBar:
    year: str
    value: float | None