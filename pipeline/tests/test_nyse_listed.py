from pipeline.ingest.trader_listed import (
    partition_listed_sync,
    parse_nyse_otherlisted_text,
)

NYSE_SAMPLE = """ACT Symbol|Security Name|Exchange|CQS Symbol|ETF|Round Lot Size|Test Issue|NASDAQ Symbol
M|Macy's Inc Common Stock|N|M|N|100|N|M
JPM|JPMorgan Chase & Co. Common Stock|N|JPM|N|100|N|JPM
AAA|Alternative Access First Priority CLO Bond ETF|P|AAA|Y|100|N|AAA
BAC-PL|Bank of America Corporation Depositary Shares|N|BAC-PL|N|100|N|
ZZZZ|NYSE Test Co|N|ZZZZ|N|100|Y|ZZZZ
File Creation Time: 12012026 00:00"""


def test_parse_nyse_otherlisted_keeps_common_nyse_only():
    rows = parse_nyse_otherlisted_text(NYSE_SAMPLE)
    symbols = [r["symbol"] for r in rows]
    assert symbols == ["M", "JPM"]
    assert "Macy" in rows[0]["company_name"]


def test_partition_nyse_preserves_us_large_for_sp500():
    listed = {"M", "JPM", "XOM"}
    existing = [
        {"symbol": "JPM", "tier": "us_large"},
        {"symbol": "M", "tier": "us_nyse_listed"},
        {"symbol": "OLD", "tier": "us_nyse_listed"},
        {"symbol": "QQQ", "tier": "us_nyse_listed"},
    ]
    upserts, preserved, stale = partition_listed_sync(listed, existing, "us_nyse_listed")
    assert preserved == {"JPM"}
    assert upserts == {"M", "XOM"}
    assert stale == {"OLD", "QQQ"}