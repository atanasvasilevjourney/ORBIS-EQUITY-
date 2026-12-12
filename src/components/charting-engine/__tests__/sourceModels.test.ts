import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  parseLoopPayload,
  parseOrbPayload,
  sortLoopSignals,
} from "../sourceModels";

describe("parseOrbPayload", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-11T23:00Z"));
  });
  afterEach(() => { vi.useRealTimers(); });

  it("uses the traded session, not just the run date, for paper orders", () => {
    const desk = parseOrbPayload({
      summary: { asOfDate: "2026-12-11", sessionDate: "2026-11-01" },
      watch: [{ ticker: "F", entry: 10 }], orders: [{ ticker: "F" }], stale: false,
    });
    expect(desk.rows[0].levels).toEqual([]);
    expect(desk.orders).toEqual([]);
    expect(desk.stale).toBe(true);
  });
  it("maps the live API shape to session-matched 5m rows and paper orders", () => {
    const desk = parseOrbPayload({
      summary: {
        names: 1,
        breakouts: 1,
        asOfDate: "2026-12-11",
        sessionDate: "2026-12-11",
      },
      watch: [
        {
          ticker: "TSLA",
          companyName: "Tesla",
          gapPct: 5.2,
          open: 210,
          orHigh: 212,
          orLow: 208,
          status: "BREAKOUT",
          entry: 212,
          stop: 208,
          takeProfit: 216,
          last: 214,
          rMultiple: 0.5,
          shares: 10,
        },
      ],
      orders: [
        {
          id: "orb-1",
          ticker: "TSLA",
          action: "BUY",
          type: "LIMIT",
          shares: 10,
          limitPrice: 212,
          stopPrice: 208,
          takeProfit: 216,
          reason: "5m close above opening range",
        },
      ],
      headline: "One breakout",
      stale: false,
    });

    expect(desk.sessionDate).toBe("2026-12-11");
    expect(desk.rows[0]).toMatchObject({
      id: "TSLA",
      symbol: "TSLA",
      sessionDate: "2026-12-11",
      referencePrice: 214,
      gapPct: 5.2,
    });
    expect(desk.rows[0].levels.map((level) => level.title)).toEqual([
      "OR high",
      "OR low",
      "Entry",
      "Stop",
      "Target",
    ]);
    expect(desk.orders[0]).toMatchObject({ id: "orb-1", symbol: "TSLA", shares: 10 });
  });

  it("hides levels when stale or missing a session date", () => {
    const payload = {
      summary: { asOfDate: "2026-12-10", sessionDate: "2026-12-10" },
      watch: [{ ticker: "AAPL", orHigh: 201, orLow: 198, entry: 201 }],
      stale: true,
    };

    const stale = parseOrbPayload({
      ...payload,
      orders: [{ id: "stale-order", ticker: "AAPL" }],
    });
    expect(stale.rows[0].levels).toEqual([]);
    expect(stale.orders).toEqual([]);
    expect(
      parseOrbPayload({
        ...payload,
        summary: { ...payload.summary, sessionDate: null },
        stale: false,
      }).rows[0].levels
    ).toEqual([]);
  });

  it("drops malformed records and safely preserves rows with missing optional data", () => {
    const desk = parseOrbPayload({
      summary: "bad",
      watch: [null, { ticker: "" }, { ticker: " msft ", gapPct: "5", status: null }],
      orders: [{ ticker: null }, { ticker: "MSFT", shares: "ten" }],
      stale: "no",
    });

    expect(desk.rows).toHaveLength(1);
    expect(desk.rows[0]).toMatchObject({
      symbol: "MSFT",
      gapPct: null,
      status: "WATCH",
      levels: [],
    });
    expect(desk.orders).toEqual([]);
    expect(desk.stale).toBe(true);
    expect(desk.malformed).toBe(true);
  });

  it("distinguishes a missing session from an empty session and malformed data", () => {
    const missing = parseOrbPayload({
      summary: null,
      watch: [],
      orders: [],
      stale: true,
    });
    const empty = parseOrbPayload({
      summary: { asOfDate: "2026-12-11", sessionDate: "2026-12-11" },
      watch: [],
      orders: [],
      stale: false,
    });

    expect(missing).toMatchObject({ hasSummary: false, malformed: false });
    expect(empty).toMatchObject({ hasSummary: true, malformed: false });
    expect(parseOrbPayload("not an API object").malformed).toBe(true);
  });

  it("only emits levels for positive prices", () => {
    const desk = parseOrbPayload({
      summary: { asOfDate: "2026-12-11", sessionDate: "2026-12-11" },
      watch: [
        {
          ticker: "AAPL",
          orHigh: 0,
          orLow: -1,
          entry: 201,
          stop: -2,
          takeProfit: 205,
        },
      ],
      orders: [],
      stale: false,
    });

    expect(desk.rows[0].levels.map((item) => item.title)).toEqual(["Entry", "Target"]);
  });
});

describe("parseLoopPayload", () => {
  const payload = {
    summary: {
      equity: 100_000,
      deployedPct: 0.42,
      openRiskPct: 0.018,
      names: 1,
      asOfDate: "2026-12-11",
      status: "ok",
    },
    book: [
      {
        ticker: "AAPL",
        companyName: "Apple",
        side: "LONG",
        shares: 10,
        entry: 180,
        last: 190,
        stop: 172,
        riskUsd: 80,
        sector: "Technology",
        reason: "Donchian breakout",
        rank: 84,
        unrealizedPnlUsd: 100,
        daysHeld: 4,
        openedAt: "2026-12-05",
        priceAsOfDate: "2026-12-11",
        priceStatus: "fresh",
      },
    ],
    orders: [
      {
        id: "order-1",
        ticker: "MSFT",
        action: "BUY",
        type: "ENTER",
        shares: 5,
        limitPrice: 480,
        fillPrice: null,
        riskUsd: 50,
        reason: "ranked candidate",
        createdAt: "2026-12-11",
      },
    ],
    strategy: {
      donchianVwap: {
        asOf: "2026-12-11",
        knownOn: "2026-12-12",
        entryCandidates: [
          { symbol: "NVDA", score: 1.4, reason: "close > Donchian", asOf: "2026-12-11" },
          { symbol: "AMD", score: 0.8, reason: "close > Donchian" },
        ],
        exitHints: [{ symbol: "AAPL", reason: "ATR stop", knownOn: "2026-12-12" }],
      },
    },
    xs: {
      summary: {
        asOfDate: "2026-12-11",
        equity: 100_000,
        deployedPct: 0.2,
        names: 1,
        stale: false,
      },
      book: [
        {
          ticker: "XOM",
          companyName: "Exxon",
          shares: 8,
          entry: 110,
          last: 114,
          stop: 105,
          reason: "Sector RS",
          rank: 71,
          rsPct: 88,
          unrealizedPnlUsd: 32,
          daysHeld: 2,
          openedAt: "2026-12-09",
          priceAsOfDate: "2026-12-11",
          priceStatus: "fresh",
        },
      ],
    },
    stale: false,
  };

  it("maps Donchian and XS positions with entry/stop overlays", () => {
    const desk = parseLoopPayload(payload, "2026-12-12");

    expect(desk.positions.donchian[0].levels.map((level) => level.title)).toEqual([
      "Entry",
      "ATR stop",
    ]);
    expect(desk.positions.xs[0]).toMatchObject({
      symbol: "XOM",
      sleeve: "xs",
      referencePrice: 114,
      rsPct: 88,
      stop: 105,
    });
    expect(desk.positions.xs[0].levels.map((level) => level.title)).toEqual([
      "Entry",
      "ATR stop",
    ]);
    expect(desk.summaries.donchian).toMatchObject({
      asOfDate: "2026-12-11",
      equity: 100_000,
      openRiskPct: 0.018,
    });
    expect(desk.summaries.xs).toMatchObject({
      asOfDate: "2026-12-11",
      equity: 100_000,
      deployedPct: 0.2,
      names: 1,
      openRiskPct: null,
    });
  });

  it("does not trust a fresh flag when a position has no valid dated market price", () => {
    for (const patch of [{ priceAsOfDate: null }, { priceAsOfDate: "2026-12-14" }, { last: 0 }]) {
      const desk = parseLoopPayload({ ...payload, book: [{ ...payload.book[0], ...patch }] }, "2026-12-12");
      expect(desk.positions.donchian[0].levels).toEqual([]);
      expect(desk.positions.donchian[0].referencePrice).toBeNull();
    }
  });

  it("maps order limit context and merges entry and exit signals", () => {
    const desk = parseLoopPayload(payload, "2026-12-12");

    expect(desk.orders[0]).toMatchObject({
      id: "order-1",
      symbol: "MSFT",
      referencePrice: 480,
    });
    expect(desk.orders[0].levels).toEqual([
      {
        price: 480,
        title: "Limit",
        color: "var(--accent-warning)",
        dashed: true,
      },
    ]);
    expect(desk.signals.map((signal) => `${signal.kind}:${signal.symbol}`)).toEqual([
      "entry:NVDA",
      "entry:AMD",
      "exit:AAPL",
    ]);
    expect(desk.signalsAsOfDate).toBe("2026-12-11");
  });

  it("suppresses stale Donchian overlays and orders while keeping independently fresh data", () => {
    const desk = parseLoopPayload({ ...payload, stale: true }, "2026-12-12");

    expect(desk.positions.donchian[0].levels).toEqual([]);
    expect(desk.positions.xs[0].levels.map((level) => level.title)).toEqual([
      "Entry",
      "ATR stop",
    ]);
    expect(desk.orders).toEqual([]);
    expect(desk.signals).toHaveLength(3);
  });

  it("honors signalsSuppressed and excludes signals not yet known", () => {
    const suppressed = parseLoopPayload(
      { ...payload, signalsSuppressed: true },
      "2026-12-12"
    );
    expect(suppressed.signals).toEqual([]);
    expect(suppressed.orders).toEqual([]);

    const desk = parseLoopPayload(
      {
        ...payload,
        strategy: {
          donchianVwap: {
            asOf: "2026-12-11",
            entryCandidates: [
              {
                symbol: "FUTURE",
                score: 2,
                reason: "not yet available",
                knownOn: "2026-12-13",
              },
              {
                symbol: "KNOWN",
                score: 1,
                reason: "available",
                knownOn: "2026-12-12",
              },
            ],
            exitHints: [],
          },
        },
      },
      "2026-12-12"
    );

    expect(desk.signals.map((signal) => signal.symbol)).toEqual(["KNOWN"]);
    expect(desk.signalsAsOfDate).toBe("2026-12-11");
    expect(desk.signalSuppressionReason).toBeNull();
  });

  it("gates strategy on its own stale as-of date", () => {
    const desk = parseLoopPayload(
      {
        ...payload,
        strategy: {
          donchianVwap: {
            asOf: "2026-11-01",
            knownOn: "2026-11-02",
            entryCandidates: [
              { symbol: "OLD", score: 1, reason: "stale strategy batch" },
            ],
            exitHints: [],
          },
        },
      },
      "2026-12-12"
    );

    expect(desk.signals).toEqual([]);
    expect(desk.signalSuppressionReason).toMatch(/stale/i);
  });

  it("derives summary names from actual positions", () => {
    const desk = parseLoopPayload(
      {
        ...payload,
        summary: { ...payload.summary, names: 0 },
        book: [
          payload.book[0],
          { ...payload.book[0], ticker: "MSFT" },
          { ...payload.book[0], ticker: "NVDA" },
        ],
        xs: {
          ...payload.xs,
          summary: { ...payload.xs.summary, names: 0 },
        },
      },
      "2026-12-12"
    );

    expect(desk.summaries.donchian?.names).toBe(3);
    expect(desk.summaries.xs?.names).toBe(1);
  });

  it("marks missing and stale row prices without overlays or chart references", () => {
    const desk = parseLoopPayload(
      {
        ...payload,
        book: [
          {
            ...payload.book[0],
            ticker: "STALE",
            priceAsOfDate: "2026-11-01",
            priceStatus: "stale",
            priceReason: "Price is older than the NYSE freshness floor",
          },
          {
            ...payload.book[0],
            ticker: "UNKNOWN",
            priceAsOfDate: null,
            priceStatus: "unknown",
            priceReason: "No market bar for this symbol",
          },
        ],
      },
      "2026-12-12"
    );

    expect(desk.positions.donchian[0]).toMatchObject({
      priceStatus: "stale",
      referencePrice: null,
      levels: [],
    });
    expect(desk.positions.donchian[0].priceReason).toMatch(/older/i);
    expect(desk.positions.donchian[1]).toMatchObject({
      priceStatus: "unknown",
      referencePrice: null,
      levels: [],
    });
  });

  it("does not present a stale XS run as fresh", () => {
    const desk = parseLoopPayload(
      {
        ...payload,
        xs: {
          summary: {
            ...payload.xs.summary,
            asOfDate: "2026-11-01",
            stale: true,
            staleReason: "XS run is stale",
          },
          book: [
            {
              ...payload.xs.book[0],
              priceAsOfDate: "2026-11-01",
              priceStatus: "stale",
              priceReason: "XS run is stale",
            },
          ],
        },
      },
      "2026-12-12"
    );

    expect(desk.summaries.xs).toMatchObject({
      stale: true,
      staleReason: "XS run is stale",
    });
    expect(desk.positions.xs[0]).toMatchObject({
      referencePrice: null,
      levels: [],
      priceStatus: "stale",
    });
  });

  it("only emits Loop levels for positive prices", () => {
    const desk = parseLoopPayload(
      {
        ...payload,
        book: [{ ticker: "IBM", entry: 0, stop: -1, last: 10 }],
        orders: [{ ticker: "IBM", limitPrice: -5 }],
      },
      "2026-12-12"
    );

    expect(desk.positions.donchian[0].levels).toEqual([]);
    expect(desk.orders[0].levels).toEqual([]);
  });

  it("tolerates malformed optional collections and drops rows without symbols", () => {
    const desk = parseLoopPayload({
      summary: { asOfDate: 123 },
      book: [null, { ticker: "" }, { ticker: " ibm ", shares: "many" }],
      orders: "bad",
      strategy: { donchianVwap: { entryCandidates: [{}], exitHints: null } },
      xs: { book: [{ ticker: null }] },
      stale: false,
    });

    expect(desk.positions.donchian).toHaveLength(1);
    expect(desk.positions.donchian[0]).toMatchObject({ symbol: "IBM", shares: null });
    expect(desk.positions.xs).toEqual([]);
    expect(desk.orders).toEqual([]);
    expect(desk.signals).toEqual([]);
    expect(desk.asOfDate).toBeNull();
    expect(desk.malformed).toBe(true);
  });

  it("does not fail positions when optional order and strategy sections are absent", () => {
    const desk = parseLoopPayload(
      {
        summary: {
          equity: 100_000,
          deployedPct: 0,
          names: 0,
          asOfDate: "2026-12-11",
        },
        book: [],
        stale: false,
      },
      "2026-12-12"
    );

    expect(desk.sectionErrors.positions).toBe(false);
    expect(desk.sectionErrors.orders).toBe(false);
    expect(desk.sectionErrors.signals).toBe(false);
    expect(desk.malformed).toBe(false);
  });

  it("distinguishes missing snapshots from empty results", () => {
    const missing = parseLoopPayload({
      summary: null,
      book: [],
      orders: [],
      stale: true,
    });
    const empty = parseLoopPayload({
      summary: {
        equity: 100_000,
        deployedPct: 0,
        openRiskPct: 0,
        names: 0,
        asOfDate: "2026-12-11",
      },
      book: [],
      orders: [],
      strategy: {
        donchianVwap: {
          asOf: "2026-12-11",
          knownOn: "2026-12-12",
          entryCandidates: [],
          exitHints: [],
        },
      },
      xs: null,
      stale: false,
    });

    expect(missing.summaries).toEqual({ donchian: null, xs: null });
    expect(missing.hasSignalSnapshot).toBe(false);
    expect(missing.malformed).toBe(false);
    expect(empty.summaries.donchian).not.toBeNull();
    expect(empty.hasSignalSnapshot).toBe(true);
    expect(empty.signals).toEqual([]);
    expect(empty.malformed).toBe(false);
    expect(parseLoopPayload([]).malformed).toBe(true);
  });
});

describe("sortLoopSignals", () => {
  const signals = parseLoopPayload(
    {
      summary: null,
      book: [],
      orders: [],
      stale: false,
      strategy: {
        donchianVwap: {
          asOf: "2026-12-11",
          knownOn: "2026-12-12",
          entryCandidates: [
            { symbol: "MSFT", score: 0.8, reason: "entry" },
            { symbol: "AAPL", score: 1.2, reason: "entry" },
          ],
          exitHints: [{ symbol: "NVDA", reason: "exit" }],
        },
      },
    },
    "2026-12-12"
  ).signals;

  it("sorts by descending score without mutating API order", () => {
    expect(sortLoopSignals(signals, "score").map((row) => row.symbol)).toEqual([
      "AAPL",
      "MSFT",
      "NVDA",
    ]);
    expect(signals.map((row) => row.symbol)).toEqual(["MSFT", "AAPL", "NVDA"]);
  });

  it("supports symbol and signal-type ordering", () => {
    expect(sortLoopSignals(signals, "symbol").map((row) => row.symbol)).toEqual([
      "AAPL",
      "MSFT",
      "NVDA",
    ]);
    expect(sortLoopSignals(signals, "signal").map((row) => row.kind)).toEqual([
      "entry",
      "entry",
      "exit",
    ]);
  });
});
