from unittest.mock import patch

from pipeline.ingest import us_index_universe as mod


def test_fetch_nasdaq100_falls_back_to_wikipedia_when_api_fails():
    wiki_rows = [
        {"symbol": "AAPL", "company_name": "Apple", "sector": "Tech", "industry": ""},
        {"symbol": "MSFT", "company_name": "Microsoft", "sector": "Tech", "industry": ""},
    ]

    with patch.object(mod, "_fetch_nasdaq100_from_api", side_effect=RuntimeError("timeout")):
        with patch.object(mod, "_fetch_nasdaq100_from_wikipedia", return_value=wiki_rows) as wiki:
            out = mod._fetch_nasdaq100()

    assert out == wiki_rows
    wiki.assert_called_once()


def test_parse_nasdaq100_api_payload_reads_rows():
    payload = {
        "data": {
            "data": {
                "rows": [
                    {"symbol": "NVDA", "companyName": "NVIDIA", "sector": "Technology"},
                ]
            }
        }
    }
    rows = mod._parse_nasdaq100_api_payload(payload)
    assert len(rows) == 1
    assert rows[0]["symbol"] == "NVDA"