import { describe, expect, it } from "vitest";
import { applyMultibaggerPreset, resolveCompoundersSymbols } from "@/lib/compounders/filters";

describe("compounders filters", () => {
  const members = [
    { symbol: "AAPL", tier: "us_large", country: "US", is_active: true, exchange: "NASDAQ" },
    { symbol: "SMALL", tier: "us_small", country: "US", is_active: true, exchange: "NASDAQ" },
  ];
  const caps = [
    { symbol: "AAPL", market_cap: 3e12 },
    { symbol: "SMALL", market_cap: 800e6 },
  ];

  it("filters smid under 2B", () => {
    const set = resolveCompoundersSymbols("smid_2b", members, caps);
    expect(set?.has("SMALL")).toBe(true);
    expect(set?.has("AAPL")).toBe(false);
  });

  it("multi-bagger preset picks undervalued quality names", () => {
    const rows = [
      {
        symbol: "WIN",
        has_sufficient_history: true,
        is_financial_sector: false,
        roic_stability_score: 80,
        fcf_latest: 100,
        market_cap: 5e9,
        reverse_dcf_spread: 0.04,
      },
      {
        symbol: "LOSE",
        has_sufficient_history: true,
        is_financial_sector: false,
        roic_stability_score: 30,
        fcf_latest: 100,
        market_cap: 5e9,
        reverse_dcf_spread: 0.04,
      },
    ];
    const picked = applyMultibaggerPreset(rows);
    expect(picked.map((r) => r.symbol)).toEqual(["WIN"]);
  });
});