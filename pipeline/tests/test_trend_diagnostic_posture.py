from pipeline.research.trend_diagnostic import apply_posture, posture


def test_posture_labels():
    assert posture(12, 4) == "trend"
    assert posture(8, -3) == "fading"
    assert posture(-9, -4) == "cash"
    assert posture(1, -4) == "cash"
    assert posture(1, 3) == "base"
    assert posture(float("nan"), 1) == "warming"


def test_trend_fills_cash_and_caps_a_name():
    tema, carver = apply_posture({"AAA": 20_000}, {"BBB": 10_000}, 100_000, "trend")
    # 3× would be $60k / $30k. The 15% name cap binds on both, so gross stays at $30k.
    assert tema["AAA"] == 15_000
    assert carver["BBB"] == 15_000
    assert tema["AAA"] + carver["BBB"] <= 100_000


def test_fading_cuts_in_half_and_cash_is_flat():
    tema, carver = apply_posture({"AAA": 10_000}, {"BBB": 8_000}, 100_000, "fading")
    assert tema["AAA"] == 5_000
    assert carver["BBB"] == 4_000
    assert apply_posture({"AAA": 10_000}, {}, 100_000, "cash") == ({}, {})
