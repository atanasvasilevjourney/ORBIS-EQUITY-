import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ANALYSIS_FALLBACK,
  RAW_CLOSES_NOTE,
  buildAnalysisRows,
  buildBiasRows,
  ideaLevels,
  readAnalysisDesk,
  readBiasDesk,
  researchDeskStatus,
} from "../researchAdapters";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-11T23:00Z"));
});
afterEach(() => { vi.useRealTimers(); });

const biasPayload = {
  summary: { asOfDate: "2026-12-11" },
  stale: false,
  signalsSuppressed: false,
  names: [
    {
      ticker: "AAPL",
      priceAsOf: "2026-12-11", priceVerified: true,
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
      priceAsOf: "2026-12-11", priceVerified: true,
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
  it("suppresses an unmatched name even in a fresh run", () => {
    const desk = readBiasDesk({
      ...biasPayload,
      names: [{ ...biasPayload.names[0], priceVerified: false, priceAsOf: null }],
    });
    const [row] = buildBiasRows(desk!, "ALL");
    expect(row.levels).toEqual([]);
    expect(row.research.ideas).toEqual([]);
    expect(row.primary).toBe("UNVERIFIED");
  });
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
    expect(rows[0].secondary).toContain("Snap");
    expect(rows[0].secondary.length).toBeLessThanOrEqual(28);
    expect(rows[0].levels).toHaveLength(4);
  });

  it("hides chart levels for stale research while keeping the reference price", () => {
    const desk = readBiasDesk({ ...biasPayload, stale: true });
    const rows = buildBiasRows(desk!, "ALL");

    expect(rows[0].levels).toEqual([]);
    expect(rows[0].referencePrice).toBe(185.25);
    expect(rows[0].primary).toBe("STALE");
    expect(rows[0].research.ideas).toEqual([]);
    expect(rows[0].research.bias).toBeNull();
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

  it("rejects nonpositive prices, invalid idea geometry, and unknown scenario directions", () => {
    const desk = readBiasDesk({
      summary: { asOfDate: "2026-12-11" },
      stale: false,
      signalsSuppressed: false,
      names: [{
        ...biasPayload.names[0],
        last: 0,
        vote: "MAYBE",
        levels: [
          { price: 0, label: "Zero", kind: "pivot" },
          { price: 182, label: "Valid", kind: "pivot" },
        ],
        ideas: [
          { ...biasPayload.names[0].ideas[0], stop: 190 },
          { ...biasPayload.names[0].ideas[0], id: 2, side: "SHORT", entry: 184, target: 192, stop: 179 },
          { ...biasPayload.names[0].ideas[0], id: 3, entry: -1 },
        ],
        scenarios: [
          { dir: "sideways", text: "Not emitted by Python" },
          { dir: "down", text: "Break support" },
        ],
      }],
    });
    const rows = buildBiasRows(desk!, "ALL");

    expect(rows[0].referencePrice).toBeNull();
    expect(ideaLevels(desk!.names[0]).map(level => level.title)).toEqual(["Valid"]);
    expect(rows[0].levels).toEqual([]);
    expect(rows[0].research.ideas).toEqual([]);
    expect(desk!.names[0].scenarios).toEqual([{ dir: "down", text: "Break support" }]);
    expect(rows[0].research.scenarios).toEqual([]);
    expect(rows[0].research.vote).toBeNull();
  });
});

describe("research analysis adapter", () => {
  const analysisPayload = {
    summary: { asOfDate: "2026-12-11" },
    stale: false,
    signalsSuppressed: false,
    names: [
      {
        ticker: "MSFT",
        priceAsOf: "2026-12-11", priceVerified: true,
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
    expect(rows[0].secondary).toBe("C82 · RSI — · MACD B");
    expect(rows[0].secondary).not.toContain("$");
    expect(rows[0].secondary.length).toBeLessThanOrEqual(28);
  });

  it("sorts accessibly by composite, vote, or ticker with deterministic ties", () => {
    const desk = readAnalysisDesk({
      ...analysisPayload,
      names: [
        { ...analysisPayload.names[0], ticker: "ZZZ", compositeScore: 82.4, vote: "SELL" },
        { ...analysisPayload.names[0], ticker: "AAA", compositeScore: 82.4, vote: "BUY" },
        { ...analysisPayload.names[0], ticker: "MMM", compositeScore: 50, vote: "HOLD" },
        { ...analysisPayload.names[0], ticker: "NONE", compositeScore: null, vote: null },
      ],
    })!;

    expect(buildAnalysisRows(desk, "", "composite").map((row) => row.symbol)).toEqual([
      "AAA",
      "ZZZ",
      "MMM",
      "NONE",
    ]);
    expect(buildAnalysisRows(desk, "", "vote").map((row) => row.symbol)).toEqual([
      "AAA",
      "MMM",
      "ZZZ",
      "NONE",
    ]);
    expect(buildAnalysisRows(desk, "", "ticker").map((row) => row.symbol)).toEqual([
      "AAA",
      "MMM",
      "NONE",
      "ZZZ",
    ]);
  });

  it("does not invent HOLD for an invalid vote or a missing signal code", () => {
    const desk = readAnalysisDesk(analysisPayload);
    const rows = buildAnalysisRows(desk!, "NVDA");

    expect(rows[0].primary).toBe("UNVERIFIED");
    expect(rows[0].research.vote).toBeNull();
    expect(rows[0].research.lrCode).toBeNull();
    expect(rows[0].referencePrice).toBeNull();
  });

  it("preserves Python code 3 as HOLD but rejects unknown signal codes", () => {
    const desk = readAnalysisDesk({
      ...analysisPayload,
      names: [{
        ...analysisPayload.names[0],
        lrCode: 3,
        mavgLongCode: 0,
      }],
    });

    expect(desk?.names[0].lrCode).toBe(3);
    expect(desk?.names[0].mavgLongCode).toBeNull();
  });

  it("suppresses actionable votes and recommendations when signals are gated", () => {
    const desk = readAnalysisDesk({
      ...analysisPayload,
      signalsSuppressed: true,
    });
    const rows = buildAnalysisRows(desk!, "");

    expect(rows[0].primary).toBe("STALE");
    expect(rows[0].research).toMatchObject({
      vote: null,
      buyCount: null,
      sellCount: null,
      holdCount: null,
      lrCode: null,
      lrDesc: null,
      mavgLongCode: null,
      mavgLongDesc: null,
      macdCode: null,
      macdDesc: null,
      rsiCode: null,
      rsiDesc: null,
    });
  });

  it("rejects a nonpositive reference price", () => {
    const desk = readAnalysisDesk({
      ...analysisPayload,
      names: [{ ...analysisPayload.names[0], last: -4 }],
    });
    const rows = buildAnalysisRows(desk!, "");

    expect(rows[0].referencePrice).toBeNull();
    expect(rows[0].secondary).not.toContain("$");
  });

  it("returns no rows for malformed payloads instead of throwing", () => {
    expect(readAnalysisDesk({ names: "not-an-array" })).toBeNull();
    expect(readAnalysisDesk(null)).toBeNull();
  });
});

describe("research snapshot status", () => {
  it.each([null, "2026-12-01", "2026-12-21", "not-a-date"])("suppresses signals despite a fresh flag for date %s", asOfDate => {
    const desk = readBiasDesk({ ...biasPayload, summary: { asOfDate } })!;
    expect(buildBiasRows(desk, "ALL")[0].levels).toEqual([]);
    expect(desk.stale).toBe(true);
  });

  it("keeps the producer headline and explains suppressed stale observations", () => {
    const desk = readAnalysisDesk({
      summary: { asOfDate: "2026-12-11" },
      stale: true,
      signalsSuppressed: false,
      headline: "Snapshot dated 2026-12-11",
      names: [],
    })!;

    expect(researchDeskStatus(desk)).toEqual({
      headline: "Snapshot dated 2026-12-11",
      suppressed: true,
      status: "Signals suppressed — stale snapshot.",
    });
  });

  it("uses explicit raw-close and outside-universe guidance", () => {
    expect(RAW_CLOSES_NOTE).toBe("Research uses raw closes.");
    expect(ANALYSIS_FALLBACK).toContain("Watchlist");
    expect(ANALYSIS_FALLBACK).toContain("outside the analysis universe");
  });
});
