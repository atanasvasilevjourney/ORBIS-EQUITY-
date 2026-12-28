from pipeline.utils.nyse_calendar import is_nyse_holiday, is_nyse_trading_day


def test_nyse_full_day_closures_2026():
    closed = [
        "2026-01-01",
        "2026-01-19",
        "2026-02-16",
        "2026-04-03",
        "2026-05-25",
        "2026-06-19",
        "2026-07-03",
        "2026-09-07",
        "2026-11-26",
        "2026-12-25",
    ]
    for d in closed:
        assert is_nyse_holiday(d), d


def test_observed_christmas_2027_and_saturday_new_year():
    assert is_nyse_holiday("2027-12-24") is True
    assert is_nyse_holiday("2027-12-31") is False


def test_ordinary_sessions():
    assert is_nyse_trading_day("2026-10-20") is True
    assert is_nyse_trading_day("2026-10-17") is False
    assert is_nyse_trading_day("2026-11-26") is False