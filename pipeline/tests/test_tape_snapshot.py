from pipeline.compute.tape_snapshot import _range_implausible, patch_from_tape


def test_implausible_vendor_range_detected():
    assert _range_implausible(47.0, 142.83, 50.0) is True
    assert _range_implausible(45.0, 55.0, 50.0) is False


def test_patch_overwrites_stale_high():
    tape = {"price": 50.0, "week_52_low": 45.0, "week_52_high": 55.0, "volume": 1_000_000}
    existing = {"price": 53.0, "week_52_low": 47.0, "week_52_high": 142.83}
    patch = patch_from_tape(existing, tape)
    assert patch["week_52_high"] == 55.0
    assert patch["price"] == 50.0