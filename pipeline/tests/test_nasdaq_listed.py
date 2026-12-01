from pipeline.ingest.nasdaq_listed import parse_nasdaq_listed_text, partition_nasdaq_sync


SAMPLE = """Symbol|Security Name|Market Category|ETF|Test Issue|Financial Status|Round Lot Size
NBIS|Nebius Group N.V. - Class A Ordinary Shares|Q|N|N|N|100
ZZZZ|Test Issue Co|Q|N|Y|N|100
File Creation Time: 10/15/2026"""

# Live Nasdaq Trader directory: Test Issue is column 4, ETF is column 7.
OFFICIAL = """Symbol|Security Name|Market Category|Test Issue|Financial Status|Round Lot Size|ETF|NextShares
AAPL|Apple Inc. - Common Stock|Q|N|N|40|N|N
QQQ|Invesco QQQ Trust, Series 1|G|N|N|40|Y|N
ZZZZ|Nasdaq Test Co|Q|Y|N|100|N|N
AACPU|Apogee Acquisition Corp - Units|S|N|N|100|N|N
AACIW|Armada Acquisition Corp. III - Warrant|S|N|N|100|N|N
AACPR|Apogee Acquisition Corp - Rights|S|N|N|100|N|N
BHFAL|Brighthouse Financial, Inc. - Junior Subordinated Debentures due 2058|Q|N|N|100|N|N
CMTV|Community Bancorp.  - Common stock|S|N|N|100|N|N
FUNC|First United Corporation - Common Stock|Q|N|N|100|N|N
BTSG|BrightSpring Health Services, Inc. - Common Stock|Q|N|N|100|N|N
NFLX|Netflix, Inc. - Common Stock|Q|N|N|40|N|N
File Creation Time: 12012026 00:00"""


def test_parse_nasdaq_listed_skips_test_and_footer():
    rows = parse_nasdaq_listed_text(SAMPLE)
    assert len(rows) == 1
    assert rows[0]["symbol"] == "NBIS"
    assert "Nebius" in rows[0]["company_name"]


def test_parse_official_layout_keeps_common_stock_only():
    rows = parse_nasdaq_listed_text(OFFICIAL)
    symbols = [r["symbol"] for r in rows]
    assert symbols == ["AAPL", "CMTV", "FUNC", "BTSG", "NFLX"]


def test_partition_preserves_index_tiers_and_stales_old_listings():
    listed = {"AAPL", "NBIS", "MSFT"}
    existing = [
        {"symbol": "AAPL", "tier": "us_large"},
        {"symbol": "MSFT", "tier": "us_nasdaq100"},
        {"symbol": "GILD", "tier": "us_large"},
        {"symbol": "QQQ", "tier": "us_nasdaq_listed"},
        {"symbol": "OLD", "tier": "us_nasdaq_listed"},
        {"symbol": "NBIS", "tier": "us_nasdaq_listed"},
    ]
    upserts, preserved, stale = partition_nasdaq_sync(listed, existing)
    assert upserts == {"NBIS"}
    assert preserved == {"AAPL", "MSFT"}
    assert stale == {"QQQ", "OLD"}
