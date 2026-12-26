"""Compare legacy vs reorganized EMA200 watch rules and 8/21 trailing exits.

Usage:
    PYTHONPATH=/workspace python -m pipeline.research.ema200_edge_backtest
    PYTHONPATH=/workspace python -m pipeline.research.ema200_edge_backtest --out /opt/cursor/artifacts/ema200_edge_backtest.json
"""
from __future__ import annotations

import argparse
import copy
import json
import os
from dataclasses import asdict, dataclass
from pathlib import Path

import numpy as np
import pandas as pd

from pipeline.ema200_scanner.config.loader import load_config
from pipeline.ema200_scanner.indicators.features import compute_features_frame, compute_regime
from pipeline.ema200_scanner.watchlist import classify_setup, watchlist_thresholds
from pipeline.research.ema200_backtest import download_ohlcv

DEFAULT_TICKERS = ("FLY", "BABA", "UNH", "AAPL", "MSFT", "NVDA", "JPM", "META")
DEFAULT_START = "2020-01-01"
HOLD_BARS = 40
STOP_ATR_MULT = 2.0
RISK_ATR = 2.0


@dataclass
class Trade:
    ticker: str
    entry_date: str
    exit_date: str
    entry_price: float
    exit_price: float
    return_pct: float
    r_multiple: float
    bars_held: int
    exit_reason: str
    entry_rule: str
    exit_rule: str


def legacy_cfg(cfg: dict) -> dict:
    out = copy.deepcopy(cfg)
    out.setdefault("confirm", {})
    out["confirm"]["require_quality_bundle"] = False
    out["confirm"]["legacy_reversal_only"] = True
    return out


def feature_frame(ohlcv: pd.DataFrame, spy_regime: pd.Series, *, cfg: dict) -> pd.DataFrame:
    ema_period = int(cfg["ema_period"])
    atr_period = int(cfg["atr_period"])
    history_min = int(cfg["history_min_bars"])
    slope_lb = int(cfg["trend"]["slope_lookback"])
    wl = cfg.get("watchlist") or {}
    confirm = cfg.get("confirm") or {}
    regime_aligned = spy_regime.reindex(ohlcv.index).ffill()
    return compute_features_frame(
        ohlcv,
        ema_period=ema_period,
        atr_period=atr_period,
        history_min_bars=history_min,
        slope_lookback=slope_lb,
        regime_series=regime_aligned,
        cfg=cfg,
        above60_min=float(wl.get("above60_min", 0.6)),
        confirm_touch_tolerance_atr=float(confirm.get("touch_tolerance_atr", 0.25)),
        confirm_hammer_wick_body=float(confirm.get("hammer_wick_body", 2.0)),
    )


def entry_mask(feat: pd.DataFrame, *, cfg: dict, mode: str) -> np.ndarray:
    n = len(feat)
    out = np.zeros(n, dtype=bool)
    for i in range(n):
        if mode == "first_8_pullback":
            out[i] = feat.iloc[i].get("ema_structure_state") == "FIRST_8_EMA_PULLBACK"
            continue
        st = classify_setup(feat.iloc[i].to_dict(), cfg=cfg)
        if mode == "watch":
            out[i] = st == "WATCH"
        elif mode == "confirmed":
            out[i] = st == "CONFIRMED"
        else:
            raise ValueError(mode)
    return out


def simulate(
    ticker: str,
    ohlcv: pd.DataFrame,
    feat: pd.DataFrame,
    signal: np.ndarray,
    *,
    entry_rule: str,
    exit_rule: str,
) -> list[Trade]:
    close = feat["close"].astype(float).to_numpy()
    low = ohlcv["low"].astype(float).reindex(feat.index).to_numpy()
    ema200 = feat["ema200"].astype(float).to_numpy()
    ema8_lo = feat["ema8_low"].astype(float).to_numpy()
    ema21_lo = feat["ema21_low"].astype(float).to_numpy()
    atr = feat["atr14"].astype(float).to_numpy()
    swing = feat["swing_low"].astype(float).to_numpy()
    index = feat.index
    n = len(close)
    trades: list[Trade] = []
    in_pos = False
    entry_i = 0
    entry_px = 0.0
    stop = 0.0
    risk = 0.0
    below8 = 0

    for i in range(n):
        if in_pos:
            reason = None
            if low[i] <= stop:
                reason = "stop"
            elif exit_rule == "legacy":
                if i - entry_i >= HOLD_BARS:
                    reason = "time"
                elif close[i] < ema200[i]:
                    reason = "ema200_break"
            elif exit_rule.startswith("trail8"):
                need = 2 if exit_rule == "trail8_2close" else 1
                if np.isfinite(ema8_lo[i]) and close[i] < ema8_lo[i]:
                    below8 += 1
                else:
                    below8 = 0
                if below8 >= need:
                    reason = "ema8_low_band"
                if reason is None and np.isfinite(ema21_lo[i]) and close[i] < ema21_lo[i]:
                    reason = "ema21_character"
                if reason is None and i - entry_i >= HOLD_BARS:
                    reason = "time"
            if reason:
                exit_px = close[i]
                ret = exit_px / entry_px - 1.0
                r_mult = ret / risk if risk > 0 else 0.0
                trades.append(
                    Trade(
                        ticker=ticker,
                        entry_date=str(index[entry_i])[:10],
                        exit_date=str(index[i])[:10],
                        entry_price=entry_px,
                        exit_price=exit_px,
                        return_pct=ret * 100.0,
                        r_multiple=r_mult,
                        bars_held=i - entry_i,
                        exit_reason=reason,
                        entry_rule=entry_rule,
                        exit_rule=exit_rule,
                    )
                )
                in_pos = False
                below8 = 0
        if not in_pos and signal[i] and np.isfinite(close[i]):
            in_pos = True
            entry_i = i
            entry_px = close[i]
            a = atr[i] if np.isfinite(atr[i]) and atr[i] > 0 else entry_px * 0.02
            risk_px = RISK_ATR * a
            risk = risk_px / entry_px if entry_px > 0 else 0.02
            struct_stop = swing[i] if np.isfinite(swing[i]) else entry_px - STOP_ATR_MULT * a
            stop = struct_stop if exit_rule.startswith("trail8") else entry_px - STOP_ATR_MULT * a

        if in_pos and exit_rule == "legacy":
            a = atr[entry_i] if np.isfinite(atr[entry_i]) else entry_px * 0.02
            target = entry_px + RISK_ATR * a
            if close[i] >= target and stop < entry_px:
                stop = entry_px

    return trades


def summarize(trades: list[Trade]) -> dict:
    if not trades:
        return {"n_trades": 0, "hit_rate": 0.0, "mean_return_pct": 0.0, "mean_r": 0.0}
    rets = np.array([t.return_pct for t in trades], dtype=float)
    rs = np.array([t.r_multiple for t in trades], dtype=float)
    return {
        "n_trades": len(trades),
        "hit_rate": float((rets > 0).mean()),
        "mean_return_pct": float(rets.mean()),
        "median_return_pct": float(np.median(rets)),
        "mean_r": float(rs.mean()),
    }


def run_study(tickers: list[str], start: str) -> dict:
    cfg = load_config()
    leg_cfg = legacy_cfg(cfg)
    spy = download_ohlcv("SPY", start)
    spy_regime = compute_regime(
        spy["close"], int(cfg["ema_period"]), int(cfg["history_min_bars"])
    )
    scenarios = [
        ("legacy_watch", "watch", leg_cfg, "legacy"),
        ("legacy_confirmed", "confirmed", leg_cfg, "legacy"),
        ("new_confirmed", "confirmed", cfg, "legacy"),
        ("new_confirmed", "confirmed", cfg, "trail8_1close"),
        ("new_confirmed", "confirmed", cfg, "trail8_2close"),
        ("first_8_pullback", "first_8_pullback", cfg, "trail8_2close"),
    ]
    agg: dict[str, list[Trade]] = {f"{a}|{d}": [] for a, _, _, d in scenarios}
    by_ticker: dict[str, list[dict]] = {}

    for ticker in tickers:
        try:
            ohlcv = download_ohlcv(ticker, start)
        except Exception as exc:
            by_ticker[ticker] = [{"error": str(exc)}]
            continue
        feat_new = feature_frame(ohlcv, spy_regime, cfg=cfg)
        feat_legacy = feature_frame(ohlcv, spy_regime, cfg=leg_cfg)
        rows = []
        for label, mode, use_cfg, exit_rule in scenarios:
            feat = feat_legacy if use_cfg is leg_cfg else feat_new
            key = f"{label}|{exit_rule}"
            sig = entry_mask(feat, cfg=use_cfg, mode=mode)
            trades = simulate(ticker, ohlcv, feat, sig, entry_rule=label, exit_rule=exit_rule)
            agg[key].extend(trades)
            rows.append(
                {
                    "scenario": key,
                    "signal_bars": int(sig.sum()),
                    **summarize(trades),
                }
            )
        by_ticker[ticker] = rows

    return {
        "start": start,
        "tickers": tickers,
        "watchlist_thresholds": watchlist_thresholds(cfg),
        "portfolio": {k: summarize(v) for k, v in agg.items()},
        "by_ticker": by_ticker,
        "notes": {
            "legacy_exit": "2xATR stop, breakeven at +2ATR, EMA200 break or 40-bar time",
            "trail8_1close": "1 close below EMA8 low band; EMA21 low character exit; swing-low initial stop",
            "trail8_2close": "2 consecutive closes below EMA8 low band; same 21-band exit",
        },
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--tickers", default=",".join(DEFAULT_TICKERS))
    parser.add_argument("--start", default=DEFAULT_START)
    parser.add_argument("--out", default="")
    args = parser.parse_args()
    tickers = [t.strip().upper() for t in args.tickers.split(",") if t.strip()]
    result = run_study(tickers, args.start)
    text = json.dumps(result, indent=2)
    out_path = args.out or os.environ.get("EMA200_EDGE_BACKTEST_OUT", "")
    if out_path:
        Path(out_path).parent.mkdir(parents=True, exist_ok=True)
        Path(out_path).write_text(text, encoding="utf-8")
        print(f"Wrote {out_path}")
    print(text)


if __name__ == "__main__":
    main()