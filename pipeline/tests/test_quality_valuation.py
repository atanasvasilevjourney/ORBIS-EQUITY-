"""Quality & valuation math + SEC annual extraction tests."""
from __future__ import annotations

import math
from datetime import datetime
from pathlib import Path

import pytest

from pipeline.clients.sec_edgar import companyfacts_to_annual_history_rows, load_companyfacts_fixture
from pipeline.clients.sec_xbrl_map import is_true_annual_flow_fact, list_fy_period_ends
from pipeline.compute.quality_valuation import compute_symbol_metrics, normalize_annual_history
from pipeline.compute.quality_valuation_math import (
    MIN_HISTORY_YEARS,
    cap_growth_rate,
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
from pipeline.fundamentals.sector_class import is_financial_sector

FIXTURES = Path(__file__).resolve().parent / "fixtures" / "sec"


def test_aapl_annual_history_has_extended_fields():
    facts = load_companyfacts_fixture(FIXTURES / "AAPL_companyfacts.json")
    rows = companyfacts_to_annual_history_rows("AAPL", facts, cik=320193, max_fy=5)
    assert rows
    latest = max(rows, key=lambda r: r["fiscal_year_end"])
    assert latest.get("revenue") is not None
    assert latest.get("total_assets") is not None
    assert "free_cash_flow" in latest


def test_aapl_annual_history_excludes_10k_comparative_quarters():
    facts = load_companyfacts_fixture(FIXTURES / "AAPL_companyfacts.json")
    us = facts["facts"]["us-gaap"]
    rows = companyfacts_to_annual_history_rows("AAPL", facts, cik=320193, max_fy=12)
    assert len(rows) == 12
    fiscal_years = [r["fiscal_year"] for r in rows]
    assert len(set(fiscal_years)) == len(fiscal_years)
    assert all(r["revenue"] is None or r["revenue"] > 100_000_000_000 for r in rows if r.get("revenue"))
    bad_quarter_ends = {"2020-06-27", "2020-03-28", "2019-12-28"}
    assert bad_quarter_ends.isdisjoint({r["fiscal_year_end"] for r in rows})
    ends = [r["fiscal_year_end"] for r in rows]
    span = (
        datetime.strptime(max(ends), "%Y-%m-%d") - datetime.strptime(min(ends), "%Y-%m-%d")
    ).days
    assert span >= 9 * 365
    periods = list_fy_period_ends(us, max_periods=12)
    assert all(p["fy"] == int(p["end"][:4]) for p in periods)


def test_edge_fixture_emits_only_true_annual_periods():
    facts = load_companyfacts_fixture(FIXTURES / "annual_comparative_edge_companyfacts.json")
    rows = companyfacts_to_annual_history_rows("EDGE", facts, cik=999999, max_fy=12)
    assert len(rows) == 2
    assert {r["fiscal_year_end"] for r in rows} == {"2023-12-31", "2022-12-31"}
    assert rows[0]["fiscal_year"] == 2023
    assert rows[0]["revenue"] == 1_000_000_000.0
    assert rows[0]["operating_cash_flow"] == 110_000_000.0
    us = facts["facts"]["us-gaap"]
    revenue_pts = us["Revenues"]["units"]["USD"]
    assert sum(1 for pt in revenue_pts if is_true_annual_flow_fact(pt)) == 2


def test_normalize_annual_history_dedupes_fiscal_years():
    messy = [
        {"fiscal_year": 2025, "fiscal_year_end": "2025-08-31", "revenue": 16e9},
        {"fiscal_year": 2025, "fiscal_year_end": "2025-11-30", "revenue": 64e9},
        {"fiscal_year": 2026, "fiscal_year_end": "2026-02-28", "revenue": 17e9},
        {"fiscal_year": 2026, "fiscal_year_end": "2026-11-30", "revenue": 70e9},
    ]
    clean = normalize_annual_history(messy)
    assert len(clean) == 2
    assert clean[0]["revenue"] == 64e9
    assert clean[1]["revenue"] == 70e9


def test_compute_symbol_metrics_years_of_history_uses_distinct_fiscal_years():
    short_span_rows = []
    for yr in range(2015, 2027):
        short_span_rows.append(
            {
                "fiscal_year": yr,
                "fiscal_year_end": f"{yr}-11-30",
                "revenue": 60e9,
                "net_income": 5e9,
                "operating_income": 8e9,
                "total_assets": 40e9,
                "total_equity": 10e9,
                "free_cash_flow": 4e9,
            }
        )
    full = compute_symbol_metrics(
        "ACN",
        short_span_rows,
        market_cap=100e9,
        sector="Technology",
        industry="IT Services",
        company_name="Accenture",
        tier="us_large",
        price_closes={},
    )
    assert full["years_of_history"] == 12
    assert full["has_sufficient_history"] is True
    assert len(full["history_roic_10y"]) == MIN_HISTORY_YEARS
    years_in_bars = [int(b["year"]) for b in full["history_roic_10y"]]
    assert years_in_bars == list(range(2017, 2027))

    duped = short_span_rows + [
        {"fiscal_year": 2025, "fiscal_year_end": "2025-02-28", "revenue": 16e9, "operating_income": 2e9, "total_assets": 40e9, "total_equity": 10e9},
        {"fiscal_year": 2026, "fiscal_year_end": "2026-05-31", "revenue": 17e9, "operating_income": 2e9, "total_assets": 40e9, "total_equity": 10e9},
    ]
    inflated = compute_symbol_metrics(
        "ACN",
        duped,
        market_cap=100e9,
        sector="Technology",
        industry="IT Services",
        company_name="Accenture",
        tier="us_large",
        price_closes={},
    )
    assert inflated["years_of_history"] == 12
    assert len(inflated["history_roic_10y"]) == MIN_HISTORY_YEARS

    sparse = short_span_rows[:4]
    thin = compute_symbol_metrics(
        "ACN",
        sparse,
        market_cap=100e9,
        sector="Technology",
        industry="IT Services",
        company_name="Accenture",
        tier="us_large",
        price_closes={},
    )
    assert thin["years_of_history"] == 4
    assert thin["has_sufficient_history"] is False


def test_roic_and_stability_score_monotonic():
    roic = compute_roic(100.0, 500.0, 200.0)
    assert roic == 0.5
    low = roic_stability_score(0.15, 0.10)
    high = roic_stability_score(0.25, 0.02)
    assert low is not None and high is not None
    assert high > low


def test_dupont_decomposition():
    roe, npm, ato, lev = dupont_roe(10.0, 100.0, 50.0, 25.0)
    assert npm == 0.1
    assert ato == 2.0
    assert lev == 2.0
    assert roe == pytest.approx(0.4)


def test_return_on_risk_positive_trend():
    closes = [100 + i * 0.5 for i in range(300)]
    closes[150] = 85.0
    ror = return_on_risk(closes)
    assert ror is not None and ror > 0


def test_dcf_and_margin_of_safety():
    val = dcf_value_from_fcf(1_000_000_000.0, 0.08)
    assert val > 1_000_000_000.0
    mos = margin_of_safety(val, val * 0.7)
    assert mos is not None and mos > 0


def test_reverse_dcf_converges_to_market_cap():
    base = 500_000_000.0
    g = 0.07
    mcap = dcf_value_from_fcf(base, g)
    implied = reverse_dcf_implied_growth(base, mcap)
    assert implied is not None
    assert abs(implied - g) < 0.002


def test_reverse_dcf_verdict_and_financial_na():
    assert reverse_dcf_verdict(0.05) == "UNDERVALUED"
    assert reverse_dcf_verdict(-0.05) == "OVERVALUED"
    assert is_financial_sector("Financial Services", "Banks")


def test_cap_growth_rate_and_std_dev():
    assert cap_growth_rate(0.5) == 0.20
    assert cap_growth_rate(-0.2) == -0.05
    assert std_dev([0.1, 0.2, 0.15]) is not None
    assert math.isfinite(std_dev([0.1, 0.2, 0.15]) or 0)