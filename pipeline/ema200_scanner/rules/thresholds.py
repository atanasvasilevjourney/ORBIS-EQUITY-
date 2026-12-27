"""Load reorganized edge-rule thresholds from ema200_scanner.yaml."""
from __future__ import annotations

from typing import Any

from pipeline.ema200_scanner.config.loader import load_config


def edge_rule_thresholds(cfg: dict[str, Any] | None = None) -> dict[str, Any]:
    cfg = cfg or load_config()
    cross = cfg.get("crossover") or {}
    vol = cfg.get("volume_filter") or {}
    base = cfg.get("basing") or {}
    bands = cfg.get("ema_bands") or {}
    struct = cfg.get("structure") or {}
    confirm = cfg.get("confirm") or {}
    return {
        "fast_ema": int(cross.get("fast_ema", 5)),
        "slow_ema": int(cross.get("slow_ema", 20)),
        "hold_bars": int(cross.get("hold_bars", 3)),
        "retest_tolerance_atr": float(cross.get("retest_tolerance_atr", 0.35)),
        "cross_lookback": int(cross.get("lookback_bars", 60)),
        "heavy_sell_mult": float(vol.get("heavy_sell_mult", 1.75)),
        "heavy_sell_lookback": int(vol.get("heavy_sell_lookback", 15)),
        "max_heavy_sell_bars": int(vol.get("max_heavy_sell_bars", 2)),
        "extreme_down_vol_mult": float(vol.get("extreme_down_vol_mult", 3.0)),
        "extreme_down_lookback": int(vol.get("extreme_down_lookback", 5)),
        "vol_window": int(vol.get("vol_sma_bars", 20)),
        "min_pct_above_52w_low": float(base.get("min_pct_above_52w_low", 0.05)),
        "low_52w_window": int(base.get("low_52w_window", 252)),
        "swing_low_lookback": int(base.get("swing_low_lookback", 20)),
        "ema_fast_band": int(bands.get("fast", 8)),
        "ema_slow_band": int(bands.get("slow", 21)),
        "structure_require_bull_regime": bool(struct.get("require_bull_regime", True)),
        "structure_band_tighten_pct": float(struct.get("band_tighten_pct", 0.15)),
        "structure_pullback_vol_ratio": float(struct.get("pullback_vol_ratio", 0.85)),
        "require_quality_bundle": bool(confirm.get("require_quality_bundle", True)),
        "legacy_reversal_confirmed": bool(confirm.get("legacy_reversal_only", False)),
    }