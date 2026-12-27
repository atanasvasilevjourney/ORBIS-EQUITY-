from pipeline.ema200_scanner.watchlist import classify_setup, weekly_context


def _watch_row(**overrides):
    base = {
        "symbol": "AMZN",
        "dist_atr": 0.3,
        "ribbon_dist_atr": 0.3,
        "close": 250.0,
        "ema200": 248.0,
        "days_above": 25,
        "above60": 0.95,
        "ema200_slope": 0.001,
        "confirm_reversal": False,
        "weekly_above": True,
    }
    base.update(overrides)
    return base


def test_watch_passes():
    assert classify_setup(_watch_row()) == "WATCH"


def test_confirmed_passes_with_quality_bundle():
    assert (
        classify_setup(
            _watch_row(confirm_reversal=True, confirm_quality=True, crossover_retest=False)
        )
        == "CONFIRMED"
    )


def test_confirmed_rejects_reversal_without_quality():
    assert classify_setup(_watch_row(confirm_reversal=True, confirm_quality=False)) == "WATCH"


def test_far_from_ema_rejected():
    assert classify_setup(_watch_row(dist_atr=3.0, ribbon_dist_atr=3.0)) is None


def test_breakdown_below_ema_rejected():
    assert classify_setup(_watch_row(dist_atr=-0.2, ribbon_dist_atr=0.2, close=240, ema200=250)) is None


def test_low_above60_rejected():
    assert classify_setup(_watch_row(above60=0.5)) is None


def test_weekly_context_badge():
    assert weekly_context(_watch_row(weekly_above=True)) == "ABOVE"
    assert weekly_context(_watch_row(weekly_above=False)) == "BELOW"