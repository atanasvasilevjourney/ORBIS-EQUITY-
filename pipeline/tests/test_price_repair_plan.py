from pipeline.utils.price_repair import symbols_needing_repair


def test_thin_history_queues_repair():
    members = [{"symbol": "AAA"}, {"symbol": "BBB"}]
    dates = {"AAA": ["2026-12-20"] * 50, "BBB": [f"2026-01-{d:02d}" for d in range(1, 25)]}
    queue = symbols_needing_repair(members, dates, max_internal_gaps=0)
    symbols = {s for s, _ in queue}
    assert "AAA" in symbols
    assert "BBB" in symbols