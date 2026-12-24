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