"""US cash EOD session helpers (America/New_York calendar dates)."""
from __future__ import annotations

from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from pipeline.utils.nyse_calendar import is_nyse_trading_day

NY = ZoneInfo("America/New_York")
SESSION_CLOSE = time(16, 0)


def ny_calendar_date(now: datetime | None = None) -> date:
    now = now or datetime.now(NY)
    return now.date()


def trading_sessions_strictly_between(start: date, end: date) -> int:
    """NYSE sessions with start < day < end."""
    if end <= start:
        return 0
    cur = start + timedelta(days=1)
    count = 0
    while cur < end:
        if is_nyse_trading_day(cur.isoformat()):
            count += 1
        cur += timedelta(days=1)
    return count


def previous_trading_day(before: date) -> date:
    cur = before - timedelta(days=1)
    while not is_nyse_trading_day(cur.isoformat()):
        cur -= timedelta(days=1)
    return cur


def previous_weekday(before: date) -> date:
    """Backward-compatible alias for ``previous_trading_day``."""
    return previous_trading_day(before)


def last_expected_eod_date(now: datetime | None = None) -> date:
    """Latest session we expect in prices_daily before tonight's ingest completes."""
    now = now or datetime.now(NY)
    d = now.date()
    if not is_nyse_trading_day(d.isoformat()) or now.time() < SESSION_CLOSE:
        d = previous_trading_day(d)
    return d


def parse_iso_date(raw: str) -> date | None:
    if not raw or len(str(raw)) < 10:
        return None
    try:
        return date.fromisoformat(str(raw)[:10])
    except ValueError:
        return None


def count_internal_session_gaps(dates: list[str], *, max_lookback: int = 120) -> int:
    """Missing NYSE sessions between consecutive stored bars."""
    uniq = sorted({str(d)[:10] for d in dates if d})
    if len(uniq) < 2:
        return 0
    if len(uniq) > max_lookback:
        uniq = uniq[-max_lookback:]
    missing = 0
    for i in range(1, len(uniq)):
        a = parse_iso_date(uniq[i - 1])
        b = parse_iso_date(uniq[i])
        if not a or not b:
            continue
        missing += trading_sessions_strictly_between(a, b)
    return missing


def series_needs_repair(
    dates: list[str],
    *,
    now: datetime | None = None,
    stale_tolerance_days: int = 0,
    max_internal_gaps: int = 0,
) -> tuple[bool, str]:
    """Return (needs_repair, reason)."""
    if not dates:
        return True, "no_rows"
    uniq = sorted({str(d)[:10] for d in dates if d})
    latest_s = uniq[-1]
    latest = parse_iso_date(latest_s)
    if not latest:
        return True, "bad_dates"
    expected = last_expected_eod_date(now)
    if stale_tolerance_days > 0:
        floor = expected
        for _ in range(stale_tolerance_days):
            floor = previous_trading_day(floor)
        if latest < floor:
            return True, f"stale:{latest_s}<{floor.isoformat()}"
    elif latest < expected:
        return True, f"stale:{latest_s}<{expected.isoformat()}"
    gaps = count_internal_session_gaps(uniq)
    if gaps > max_internal_gaps:
        return True, f"gaps:{gaps}"
    return False, ""