from unittest.mock import MagicMock, patch

from pipeline.utils.price_repair import run_price_repair


def test_run_price_repair_stops_repair_when_max_sec_exceeded(monkeypatch):
    members = [{"symbol": "AAA"}, {"symbol": "BBB"}]
    sb = MagicMock()
    dates = {
        "AAA": [f"2026-01-{d:02d}" for d in range(1, 25)],
        "BBB": [f"2026-01-{d:02d}" for d in range(1, 25)],
    }
    times = iter([0.0, 0.0, 0.05, 99.0])

    def fake_monotonic():
        return next(times, 99.0)

    with patch(
        "pipeline.utils.price_repair.latest_dates_by_symbol",
        return_value=dates,
    ):
        with patch(
            "pipeline.utils.price_repair.repair_symbol",
            return_value=10,
        ) as repair:
            with patch("pipeline.utils.price_repair.time.monotonic", fake_monotonic):
                stats = run_price_repair(sb, members, limit=10, max_sec=0.04)

    assert stats["stopped_early"] is True
    assert stats["ok"] <= 1
    assert repair.call_count <= 1