"""Ten-session leader book.

After the close, a name qualifies when:
  - it is above its own rising 10-day average, and no more than 8% above it
  - its 20-day return is positive
  - its sector ETF is above that fund's rising 10-day average

Rank by 20-day return. Fill up to five names at the next open and hold
each for ten sessions. Signal and fill never share a bar.

Sector keys match ``sectorTag`` in ``src/lib/rotationDesk.ts``.
"""
from __future__ import annotations

import re
from dataclasses import dataclass

import numpy as np
import pandas as pd

SMA_PERIOD = 10
RETURN_PERIOD = 20
HOLD_SESSIONS = 10
MAX_NAMES = 5
MAX_EXTENSION = 0.08

SECTOR_ETF: dict[str, str] = {
    "energy": "XLE",
    "financials": "XLF",
    "financial services": "XLF",
    "financial": "XLF",
    "industrials": "XLI",
    "industrial": "XLI",
    "technology": "XLK",
    "information technology": "XLK",
    "info tech": "XLK",
    "tech": "XLK",
    "healthcare": "XLV",
    "health care": "XLV",
    "consumer discretionary": "XLY",
    "discretionary": "XLY",
    "consumer staples": "XLP",
    "staples": "XLP",
    "utilities": "XLU",
    "utility": "XLU",
    "materials": "XLB",
    "basic materials": "XLB",
    "real estate": "XLRE",
    "communication services": "XLC",
    "communications": "XLC",
    "communication": "XLC",
}


def sector_key(name: str) -> str:
    text = name.lower().replace("&", " and ")
    text = re.sub(r"[^a-z0-9]+", " ", text)
    return " ".join(text.split())


def sector_etf(name: str | None) -> str | None:
    if not name:
        return None
    return SECTOR_ETF.get(sector_key(name))


def trailing_sma(close: np.ndarray, period: int) -> np.ndarray:
    values = np.asarray(close, dtype=float)
    out = np.full(len(values), np.nan)
    if period <= 0 or len(values) < period:
        return out
    sums = np.cumsum(np.insert(values, 0, 0.0))
    out[period - 1 :] = (sums[period:] - sums[:-period]) / period
    return out


def _features(frame: pd.DataFrame) -> pd.DataFrame:
    df = frame.sort_index()
    close = df["close"].to_numpy(dtype=float)
    sma = trailing_sma(close, SMA_PERIOD)
    previous = np.roll(sma, 1)
    previous[0] = np.nan
    ret = pd.Series(close, index=df.index).pct_change(RETURN_PERIOD).to_numpy()
    with np.errstate(divide="ignore", invalid="ignore"):
        ext = close / sma - 1.0
    out = df.copy()
    out["sma"] = sma
    out["sma_up"] = sma > previous
    out["ext"] = ext
    out["ret20"] = ret
    return out


@dataclass(frozen=True)
class HeldName:
    symbol: str
    sector: str
    etf: str
    entry_date: str
    entry_px: float
    last_px: float
    ret_pct: float
    ret20_pct: float
    ext_pct: float
    session_n: int


@dataclass(frozen=True)
class QueuedName:
    symbol: str
    sector: str
    etf: str
    ret20_pct: float
    ext_pct: float
    rank: int


@dataclass(frozen=True)
class LeaderBook:
    as_of: str
    held: list[HeldName]
    queued: list[QueuedName]


def _as_frame(frame: pd.DataFrame) -> pd.DataFrame:
    df = frame.copy()
    if "date" in df.columns:
        df = df.set_index("date")
    df.index = pd.to_datetime(df.index).tz_localize(None).normalize()
    cols = {str(c).lower(): c for c in df.columns}
    out = pd.DataFrame(
        {
            "open": pd.to_numeric(df[cols["open"]], errors="coerce"),
            "close": pd.to_numeric(df[cols["close"]], errors="coerce"),
        },
        index=df.index,
    ).dropna().sort_index()
    return out[~out.index.duplicated(keep="last")]


def _ranked(day: pd.Timestamp, features: dict[str, pd.DataFrame], sectors: dict[str, str]) -> list[tuple[str, str, str, float, float]]:
    found: list[tuple[float, str, str, str, float, float]] = []
    for symbol, sector in sectors.items():
        etf = sector_etf(sector)
        stock = features.get(symbol)
        fund = features.get(etf) if etf else None
        if etf is None or stock is None or fund is None:
            continue
        if day not in stock.index or day not in fund.index:
            continue
        row = stock.loc[day]
        fund_row = fund.loc[day]
        ret20 = float(row["ret20"])
        ext = float(row["ext"])
        if not all(np.isfinite(v) for v in (ret20, ext, float(row["sma"]), float(fund_row["sma"]))):
            continue
        if not (
            bool(row["sma_up"])
            and bool(fund_row["sma_up"])
            and float(row["close"]) > float(row["sma"])
            and float(fund_row["close"]) > float(fund_row["sma"])
            and ret20 > 0
            and 0 <= ext <= MAX_EXTENSION
        ):
            continue
        found.append((ret20, symbol, sector, etf, ret20, ext))
    found.sort(key=lambda item: (-item[0], item[1]))
    return [(symbol, sector, etf, ret20, ext) for _, symbol, sector, etf, ret20, ext in found]


def replay_book(prices: dict[str, pd.DataFrame], sectors: dict[str, str]) -> LeaderBook | None:
    """Replay the book through the last close in ``prices``.

    ``sectors`` maps stock symbols to sector names. ETF frames live in
    ``prices`` under their tickers and are not themselves candidates.
    """
    frames = {symbol: _as_frame(frame) for symbol, frame in prices.items() if frame is not None and len(frame)}
    frames = {symbol: frame for symbol, frame in frames.items() if not frame.empty}
    if not frames:
        return None
    features = {symbol: _features(frame) for symbol, frame in frames.items()}
    dates = sorted(set().union(*[frame.index for frame in features.values()]))
    if len(dates) < RETURN_PERIOD + 2:
        return None

    positions: dict[str, dict] = {}
    pending: list[tuple[str, str, str, float, float]] = []
    for index, day in enumerate(dates):
        for symbol, sector, etf, ret20, ext in pending:
            if len(positions) >= MAX_NAMES or symbol in positions:
                continue
            stock = features.get(symbol)
            if stock is None or day not in stock.index:
                continue
            entry = float(stock.loc[day, "open"])
            if not np.isfinite(entry) or entry <= 0:
                continue
            exit_i = index + HOLD_SESSIONS - 1
            positions[symbol] = {
                "sector": sector,
                "etf": etf,
                "entry_i": index,
                "exit_i": exit_i,
                "entry_px": entry,
                "ret20": ret20,
                "ext": ext,
            }
        for symbol in list(positions):
            if positions[symbol]["exit_i"] == index:
                del positions[symbol]
        slots = MAX_NAMES - len(positions)
        held = set(positions)
        pending = [row for row in _ranked(day, features, sectors) if row[0] not in held][:slots]

    last = dates[-1]
    held_rows: list[HeldName] = []
    for symbol, pos in positions.items():
        stock = features[symbol]
        if last not in stock.index:
            continue
        last_px = float(stock.loc[last, "close"])
        entry_px = float(pos["entry_px"])
        held_rows.append(
            HeldName(
                symbol=symbol,
                sector=pos["sector"],
                etf=pos["etf"],
                entry_date=dates[pos["entry_i"]].date().isoformat(),
                entry_px=entry_px,
                last_px=last_px,
                ret_pct=(last_px / entry_px - 1.0) * 100.0,
                ret20_pct=float(pos["ret20"]) * 100.0,
                ext_pct=float(pos["ext"]) * 100.0,
                session_n=index_of(dates, last) - pos["entry_i"] + 1,
            )
        )
    held_rows.sort(key=lambda row: (-row.ret20_pct, row.symbol))
    queued = [
        QueuedName(
            symbol=symbol,
            sector=sector,
            etf=etf,
            ret20_pct=ret20 * 100.0,
            ext_pct=ext * 100.0,
            rank=rank,
        )
        for rank, (symbol, sector, etf, ret20, ext) in enumerate(pending, start=1)
    ]
    return LeaderBook(as_of=last.date().isoformat(), held=held_rows, queued=queued)


def index_of(dates: list[pd.Timestamp], day: pd.Timestamp) -> int:
    return dates.index(day)
