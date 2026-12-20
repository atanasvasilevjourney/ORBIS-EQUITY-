"""Ten-session leader book: eligibility, next-open fill, and the five-name cap."""
from __future__ import annotations

import numpy as np
import pandas as pd

from pipeline.compute.leader_scan_math import (
    HOLD_SESSIONS,
    MAX_EXTENSION,
    attach_sector_etfs,
    replay_book,
    sector_etf,
)


def _trend(n: int, start: float, step: float, open_gap: float = 0.0) -> pd.DataFrame:
    close = start + step * np.arange(n, dtype=float)
    return pd.DataFrame(
        {"open": close + open_gap, "close": close},
        index=pd.bdate_range("2024-01-02", periods=n),
    )


def test_sector_names_map_onto_the_rotation_desk_funds():
    assert sector_etf("Information Technology") == "XLK"
    assert sector_etf("Health Care") == "XLV"
    assert sector_etf("Consumer Discretionary") == "XLY"
    assert sector_etf("Weird Sleeve") is None


def test_quiet_trend_qualifies_and_a_spike_above_the_band_does_not():
    n = 80
    spike = _trend(n, 100, 0.0)
    spike.iloc[-1, spike.columns.get_loc("close")] = 112
    spike.iloc[-1, spike.columns.get_loc("open")] = 112
    prices = {"XLK": _trend(n, 100, 0.2), "QUIET": _trend(n, 100, 0.15), "SPIKE": spike}
    book = replay_book(prices, {"QUIET": "Technology", "SPIKE": "Technology"})
    assert book is not None
    names = {row.symbol for row in book.queued} | {row.symbol for row in book.held}
    assert "QUIET" in names
    assert "SPIKE" not in names
    quiet = next(row for row in (*book.queued, *book.held) if row.symbol == "QUIET")
    assert 0 <= quiet.ext_pct <= MAX_EXTENSION * 100 + 1e-6


def test_a_falling_sector_fund_blocks_the_stock():
    n = 80
    fund = _trend(n, 100, 0.2)
    fund["close"] = fund["close"].iloc[::-1].to_numpy()
    fund["open"] = fund["close"]
    prices = {"XLV": fund, "HOLDUP": _trend(n, 80, 0.1)}
    book = replay_book(prices, {"HOLDUP": "Health Care"})
    assert book is not None
    assert book.queued == []
    assert book.held == []


def test_fill_is_the_next_open_and_the_hold_is_ten_sessions():
    n = 40
    prices = {"XLK": _trend(n, 100, 0.1), "AAA": _trend(n, 100, 0.1, open_gap=-0.4)}
    book = replay_book(prices, {"AAA": "Technology"})
    assert book is not None
    assert len(book.held) == 1
    held = book.held[0]
    assert held.session_n < HOLD_SESSIONS
    # The open is 0.4 below the close every day, so a same-bar fill would match
    # the signal close and a next-open fill would not.
    signal_close = float(prices["AAA"]["close"].iloc[-1])
    assert held.entry_px != signal_close
    assert held.entry_date < book.as_of
    assert held.entry_px == float(prices["AAA"].loc[pd.Timestamp(held.entry_date), "open"])


def test_the_book_holds_the_five_strongest_names():
    n = 50
    prices = {"XLK": _trend(n, 100, 0.1)}
    sectors = {}
    for i, symbol in enumerate(["AAA", "BBB", "CCC", "DDD", "EEE", "FFF"]):
        prices[symbol] = _trend(n, 100, 0.2 - i * 0.01)
        sectors[symbol] = "Technology"
    book = replay_book(prices, sectors)
    assert book is not None
    assert {row.symbol for row in book.held} == {"AAA", "BBB", "CCC", "DDD", "EEE"}
    assert "FFF" not in {row.symbol for row in book.queued}


def test_sector_funds_are_attached_when_the_price_store_has_none():
    n = 80
    trend = _trend(n, 100, 0.15)
    frames = {
        "QUIET": pd.DataFrame(
            {
                "date": trend.index.strftime("%Y-%m-%d"),
                "open": trend["open"].to_numpy(),
                "close": trend["close"].to_numpy(),
            }
        )
    }

    def fetch(symbol: str):
        if symbol != "XLK":
            raise RuntimeError("offline")
        trend = _trend(n, 100, 0.2)
        return [
            {
                "date": day.strftime("%Y-%m-%d"),
                "open": float(row.open),
                "close": float(row.close),
                "adj_close": float(row.close),
            }
            for day, row in trend.iterrows()
        ]

    loaded = attach_sector_etfs(frames, fetch)
    assert loaded == ["XLK"]
    book = replay_book(frames, {"QUIET": "Technology"})
    assert book is not None
    names = {row.symbol for row in book.held} | {row.symbol for row in book.queued}
    assert "QUIET" in names


def test_a_newer_sector_fund_bar_does_not_close_the_book():
    n = 80
    prices = {"XLK": _trend(n, 100, 0.2), "QUIET": _trend(n, 100, 0.15)}
    extra = prices["XLK"].index[-1] + pd.offsets.BDay(1)
    prices["XLK"].loc[extra] = prices["XLK"].iloc[-1]
    book = replay_book(prices, {"QUIET": "Technology"})
    assert book is not None
    assert book.as_of == prices["QUIET"].index[-1].date().isoformat()
    names = {row.symbol for row in book.held} | {row.symbol for row in book.queued}
    assert "QUIET" in names
