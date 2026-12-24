"""Idempotent backfill for stale, thin, or gappy prices_daily series.

Usage:
    python -m pipeline.ingest.prices_repair
    PRICE_REPAIR_LIMIT=400 PRICE_REPAIR_BARS=320 python -m pipeline.ingest.prices_repair
"""
from __future__ import annotations

import logging
import os
from datetime import date

from dotenv import load_dotenv
from supabase import create_client

from pipeline.config.settings import SupabaseConfig
from pipeline.ingest.prices import _fetch_universe
from pipeline.utils.price_repair import run_price_repair

load_dotenv()


def _int_env(name: str, default: int) -> int:
    raw = os.getenv(name, "").strip()
    if not raw:
        return default
    try:
        return int(raw)
    except ValueError:
        return default


def _float_env(name: str, default: float) -> float:
    raw = os.getenv(name, "").strip()
    if not raw:
        return default
    try:
        return float(raw)
    except ValueError:
        return default


def main() -> None:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    )
    cfg = SupabaseConfig()
    if not cfg.url or not cfg.service_key:
        raise RuntimeError("SUPABASE_URL and SUPABASE_SERVICE_KEY required")

    sb = create_client(cfg.url, cfg.service_key)
    from pipeline.utils.pipeline_runs import PipelineRunRecorder

    limit = _int_env("PRICE_REPAIR_LIMIT", 0)  # 0 = no cap
    bars = _int_env("PRICE_REPAIR_BARS", 320)
    max_gaps = _int_env("PRICE_REPAIR_MAX_GAPS", 2)
    max_sec = _float_env("PRICE_REPAIR_MAX_SEC", 0)
    sleep_s = _float_env("PRICE_REPAIR_SLEEP", 0.12)

    with PipelineRunRecorder(sb, "ingest.prices_repair", asof_date=date.today()) as run:
        members = _fetch_universe(sb)
        if not members:
            run.mark_error("no universe members")
            return
        stats = run_price_repair(
            sb,
            members,
            limit=limit or None,
            bars=bars,
            max_internal_gaps=max_gaps,
            sleep_s=sleep_s,
            max_sec=max_sec,
        )
        run.set_row_counts(**stats)
        headline = f"repair queued={stats['queued']} ok={stats['ok']} fail={stats['fail']} rows={stats['rows']}"
        run.set_headline(headline)
        if stats["fail"] and stats["ok"] == 0:
            run.mark_partial(f"{stats['fail']} repair failures")
        elif stats["fail"]:
            run.mark_partial(f"{stats['fail']} of {stats['queued']} repairs failed")


if __name__ == "__main__":
    main()