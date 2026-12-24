from pipeline.utils.ticker_aliases import resolve_ticker_alias


def test_fi_resolves_to_fisv():
    assert resolve_ticker_alias("fi") == "FISV"
    assert resolve_ticker_alias("AAPL") == "AAPL"