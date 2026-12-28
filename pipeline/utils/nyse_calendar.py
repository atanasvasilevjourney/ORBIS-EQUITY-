"""NYSE full-day closures (matches src/lib/nyseCalendar.ts)."""
from __future__ import annotations

from datetime import date, timedelta
from functools import lru_cache


def _utc(y: int, m: int, d: int) -> date:
    return date(y, m, d)


def _nth_weekday(y: int, m: int, weekday: int, n: int) -> date:
    first = _utc(y, m, 1)
    offset = (weekday - first.weekday()) % 7
    return _utc(y, m, 1 + offset + (n - 1) * 7)


def _last_weekday(y: int, m: int, weekday: int) -> date:
    if m == 12:
        last = _utc(y, 12, 31)
    else:
        last = _utc(y, m + 1, 1) - timedelta(days=1)
    offset = (last.weekday() - weekday) % 7
    return last - timedelta(days=offset)


def _easter_sunday(y: int) -> date:
    a = y % 19
    b = y // 100
    c = y % 100
    d = b // 4
    e = b % 4
    f = (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i = c // 4
    k = c % 4
    ell = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * ell) // 451
    month = (h + ell - 7 * m + 114) // 31
    day = ((h + ell - 7 * m + 114) % 31) + 1
    return _utc(y, month, day)


def _observed(d: date) -> date:
    """Saturday holidays close the prior Friday; Sunday holidays close the next Monday."""
    dow = d.weekday()
    if dow == 5:
        return d - timedelta(days=1)
    if dow == 6:
        return d + timedelta(days=1)
    return d


@lru_cache(maxsize=8)
def holidays_for_year(y: int) -> frozenset[str]:
    closed: set[str] = set()
    new_year = _utc(y, 1, 1)
    if new_year.weekday() != 5:
        closed.add(_observed(new_year).isoformat())
    closed.add(_nth_weekday(y, 1, 0, 3).isoformat())
    closed.add(_nth_weekday(y, 2, 0, 3).isoformat())
    closed.add((_easter_sunday(y) - timedelta(days=2)).isoformat())
    closed.add(_last_weekday(y, 5, 0).isoformat())
    if y >= 2022:
        closed.add(_observed(_utc(y, 6, 19)).isoformat())
    closed.add(_observed(_utc(y, 7, 4)).isoformat())
    closed.add(_nth_weekday(y, 9, 0, 1).isoformat())
    closed.add(_nth_weekday(y, 11, 3, 4).isoformat())
    closed.add(_observed(_utc(y, 12, 25)).isoformat())
    return frozenset(closed)


def is_nyse_holiday(iso_date: str) -> bool:
    day = iso_date[:10]
    y = int(day[:4])
    return day in holidays_for_year(y)


def is_nyse_trading_day(iso_date: str) -> bool:
    day = iso_date[:10]
    try:
        d = date.fromisoformat(day)
    except ValueError:
        return False
    if d.weekday() >= 5:
        return False
    return not is_nyse_holiday(day)