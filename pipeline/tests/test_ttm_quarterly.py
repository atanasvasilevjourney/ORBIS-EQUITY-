from pipeline.compute.fundamentals_derived import ttm_net_income_from_quarter_rows


def test_ttm_sums_last_four_quarters():
    rows = [
        {
            "period": "Q3",
            "date": "2026-09-30",
            "filing_date": "2026-11-01",
            "data": {"netIncome": -100.0},
        },
        {
            "period": "Q2",
            "date": "2026-06-30",
            "data": {"netIncome": 50.0},
        },
        {
            "period": "Q1",
            "date": "2026-03-31",
            "data": {"netIncome": 50.0},
        },
        {
            "period": "Q4",
            "date": "2025-12-31",
            "data": {"netIncome": 50.0},
        },
    ]
    ttm, as_of = ttm_net_income_from_quarter_rows(rows)
    assert ttm == 50.0
    assert as_of == "2026-11-01"


def test_ttm_requires_four_quarters():
    rows = [{"period": "Q1", "date": "2026-03-31", "data": {"netIncome": 1.0}}]
    assert ttm_net_income_from_quarter_rows(rows) == (None, None)