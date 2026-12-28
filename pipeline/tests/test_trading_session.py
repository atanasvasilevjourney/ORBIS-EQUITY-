from datetime import date, datetime
from zoneinfo import ZoneInfo

from pipeline.utils.trading_session import (
    count_internal_session_gaps,
    last_expected_eod_date,
    series_needs_repair,
)

NY = ZoneInfo("America/New_York")


def test_last_expected_eod_before_close_uses_prior_weekday():
    # Wednesday 2026-12-23 15:00 ET -> Tuesday session
    now = datetime(2026, 12, 23, 15, 0, tzinfo=NY)
    assert last_expected_eod_date(now) == date(2026, 12, 22)


def test_internal_gap_detection():
    dates = ["2026-12-18", "2026-12-22"]  # skip Mon 12-21 if weekend only — Fri to Tue has gap
    assert count_internal_session_gaps(dates) >= 1


def test_stale_series_flagged():
    need, why = series_needs_repair(
        ["2026-12-10", "2026-12-11"],
        now=datetime(2026, 12, 24, 20, 0, tzinfo=NY),
    )
    assert need is True
    assert "stale" in why


def test_christmas_holiday_does_not_make_dec24_stale():
    bars = ["2026-12-22", "2026-12-23", "2026-12-24"]
    sunday_after = datetime(2026, 12, 27, 20, 0, tzinfo=NY)
    need, why = series_needs_repair(bars, now=sunday_after)
    assert need is False, why
    monday_pre_close = datetime(2026, 12, 28, 15, 0, tzinfo=NY)
    need, why = series_needs_repair(bars, now=monday_pre_close)
    assert need is False, why


def test_post_christmas_weekend_gap_is_not_a_false_internal_gap():
    dates = ["2026-12-24", "2026-12-28"]
    assert count_internal_session_gaps(dates) == 0