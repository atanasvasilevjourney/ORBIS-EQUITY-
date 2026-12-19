from pipeline.compute.sync_cash_journal import _journal_id, closed_cash_trades, closed_trades_to_journal_rows


def test_closed_cash_trades_fifo_per_sleeve():
    orders = [
        {
            "id": "o1",
            "ticker": "AAPL",
            "sleeve": "tema",
            "action": "BUY",
            "shares": 10.0,
            "limit_price": 100.0,
            "reason": "tema_enter",
            "sector": "Tech",
            "created_at": "2026-01-01T00:00:00Z",
        },
        {
            "id": "o2",
            "ticker": "AAPL",
            "sleeve": "tema",
            "action": "SELL",
            "shares": 10.0,
            "limit_price": 110.0,
            "reason": "macd_close",
            "sector": "Tech",
            "created_at": "2026-01-10T00:00:00Z",
        },
        {
            "id": "o3",
            "ticker": "AAPL",
            "sleeve": "carver",
            "action": "BUY",
            "shares": 5.0,
            "limit_price": 108.0,
            "reason": "carver_rebal",
            "sector": "Tech",
            "created_at": "2026-01-11T00:00:00Z",
        },
    ]
    closed = closed_cash_trades(orders)
    assert len(closed) == 1
    assert closed[0]["pnl_usd"] == 100.0
    rows = closed_trades_to_journal_rows(closed)
    assert rows[0]["desk"] == "cash"
    assert rows[0]["id"] == _journal_id(closed[0])