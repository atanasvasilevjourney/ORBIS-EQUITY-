"""Quality & valuation math + SEC annual extraction tests."""
from __future__ import annotations

import math
from pathlib import Path

import pytest

from pipeline.clients.sec_edgar import companyfacts_to_annual_history_rows, load_companyfacts_fixture
from pipeline.compute.quality_valuation_math import (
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