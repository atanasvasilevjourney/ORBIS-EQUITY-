import { describe, expect, it } from "vitest";
import {
  buildAnalysisRows,
  buildBiasRows,
  ideaLevels,
  readAnalysisDesk,
  readBiasDesk,
} from "../researchAdapters";

const biasPayload = {
  summary: { asOfDate: "2026-12-11" },
  stale: false,
  names: [
    {
      ticker: "AAPL",
      companyName: "Apple Inc.",
      last: 185.25,
      bias: "LONG",
      confidence: "HIGH",
      rsi: 54.2,
      rangeLo: 180,
      rangeHi: 190,
      levels: [{ price: 182, label: "Pivot", kind: "pivot" }],
      ideas: [
        {
          id: 1,
          side: "LONG",
          entry: 184,
          target: 192,
          stop: 179,
          rr: 1.6,
          kind: "breakout",
          label: "Break 184",
        },
      ],
      scenarios: [{ dir: "up", text: "Hold above 184" }],
      rationale: "Momentum is improving.",
    },
    {
      ticker: "TSLA",
      companyName: "Tesla",
      last: 410,
      bias: "SHORT",
      confidence: "MEDIUM",
      rsi: 42,
      levels: [],
      ideas: [],
      scenarios: [],
      rationale: null,
    },
  ],
};

describe("research bias adapter", () => {
  it("maps the live API shape and applies the LONG filter", () => {
    const desk = readBiasDesk(biasPayload);
    expect(desk).not.toBeNull();

    const rows = buildBiasRows(desk!, "LONG");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: "AAPL",
      symbol: "AAPL",
      companyName: "Apple Inc.",
      primary: "LONG",
      referencePrice: 185.25,
      sessionDate: "2026-12-11",
    });
    expect(rows[0].secondary.length).toBeLessThanOrEqual(28);
    expect(rows[0].levels).toHaveLength(4);
  });

  it("hides chart levels for stale research while keeping the reference price", () => {
    const desk = readBiasDesk({ ...biasPayload, stale: true });
    const rows = buildBiasRows(desk!, "ALL");

    expect(rows[0].levels).toEqual([]);
    expect(rows[0].referencePrice).toBe(185.25);
    expect(rows).toHaveLength(2);
  });

  it("builds finite legacy bias levels and ignores malformed entries", () => {
    const levels = ideaLevels({
      ...biasPayload.names[0],
      levels: [
        { price: 182, label: "Pivot", kind: "pivot" },
        { price: Number.NaN, label: "Bad", kind: "ma" },
      ],
      ideas: [
        biasPayload.names[0].ideas[0],
        { ...biasPayload.names[0].ideas[0], id: 2, target: Number.NaN },
      ],
    });

    expect(levels.map((level) => level.title)).toEqual([
      "Pivot",
      "idea 1 LONG @ 184",
      "idea 1 target 192",
      "idea 1 stop 179",
    ]);
    expect(levels[0].dashed).toBe(true);
  });

  it("rejects malformed desks and drops rows without a ticker", () => {
    expect(readBiasDesk({ error: "Internal server error" })).toBeNull();
    const desk = readBiasDesk({
      summary: null,
      stale: false,
      names: [{ companyName: "Missing symbol" }],
    });

    expect(desk).not.toBeNull();
    expect(buildBiasRows(desk!, "ALL")).toEqual([]);
  });
});

describe("research analysis adapter", () => {
  const analysisPayload = {
    summary: { asOfDate: "2026-12-11" },
    stale: false,
    names: [
      {
        ticker: "MSFT",
        companyName: "Microsoft Corporation",
        last: 486.12,
        vote: "BUY",
        buyCount: 4,
        sellCount: 1,
        holdCount: 1,
        rsi: 58.2,
        macd: 1.234,
        lrCode: 2,
        lrDesc: "Positive slope",
        mavgLongCode: 2,
        mavgLongDesc: "Above long averages",
        mavgMidCode: 2,
        mavgMidDesc: "Above mid averages",
        dtCode: 0,
        dtDesc: "Hold",
        macdCode: 2,
        macdDesc: "Positive",
        rsiCode: 0,
        rsiDesc: "Neutral",
        compositeScore: 82.4,
        fScore: 7,
        pe: 31.5,
      },
      {
        ticker: "NVDA",
        companyName: "NVIDIA",
        last: null,
        vote: 3,
        buyCount: 0,
        sellCount: 0,
        holdCount: 6,
      },
    ],
  };

  it("searches ticker and company name and maps compact values", () => {
    const desk = readAnalysisDesk(analysisPayload);
    const rows = buildAnalysisRows(desk!, "micro");

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: "MSFT",
      symbol: "MSFT",
      primary: "BUY",
      referencePrice: 486.12,
      sessionDate: "2026-12-11",
    });
    expect(rows[0].secondary).toContain("RSI 58.2");
    expect(rows[0].secondary.length).toBeLessThanOrEqual(28);
  });

  it("normalizes the API's suppressed numeric vote to HOLD", () => {
    const desk = readAnalysisDesk(analysisPayload);
    const rows = buildAnalysisRows(desk!, "NVDA");

    expect(rows[0].primary).toBe("HOLD");
    expect(rows[0].referencePrice).toBeNull();
  });

  it("returns no rows for malformed payloads instead of throwing", () => {
    expect(readAnalysisDesk({ names: "not-an-array" })).toBeNull();
    expect(readAnalysisDesk(null)).toBeNull();
  });
});
