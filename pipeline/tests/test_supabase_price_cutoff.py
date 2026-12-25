from datetime import date

from pipeline.utils.supabase import price_history_cutoff


def test_price_history_cutoff_scales_with_lookback():
    cut = price_history_cutoff(date(2025, 12, 14), 120)
    assert cut < "2025-12-14"
    cut_short = price_history_cutoff(date(2025, 12, 14), 60)
    assert cut_short > cut