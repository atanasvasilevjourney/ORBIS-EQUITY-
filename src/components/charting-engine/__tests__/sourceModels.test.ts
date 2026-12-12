import { describe, expect, it } from "vitest";
import {
  parseLoopPayload,
  parseOrbPayload,
  sortLoopSignals,
} from "../sourceModels";

describe("parseOrbPayload", () => {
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

    expect(parseOrbPayload(payload).rows[0].levels).toEqual([]);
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
    expect(desk.orders).toHaveLength(1);
    expect(desk.orders[0].shares).toBeNull();
    expect(desk.stale).toBe(true);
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
      summary: { asOfDate: "2026-12-11", equity: 100_000, deployedPct: 0.2, names: 1 },
      book: [
        {
          ticker: "XOM",
          companyName: "Exxon",
          shares: 8,
          entry: 110,
          last: 114,
          reason: "Sector RS",
          rank: 71,
          rsPct: 88,
          unrealizedPnlUsd: 32,
          daysHeld: 2,
          openedAt: "2026-12-09",
        },
      ],
    },
    stale: false,
  };

  it("maps Donchian and XS positions with entry/stop overlays", () => {
    const desk = parseLoopPayload(payload);

    expect(desk.positions.donchian[0].levels.map((level) => level.title)).toEqual([
      "Entry",
      "ATR stop",
    ]);
    expect(desk.positions.xs[0]).toMatchObject({
      symbol: "XOM",
      sleeve: "xs",
      referencePrice: 114,
      rsPct: 88,
    });
    expect(desk.positions.xs[0].levels.map((level) => level.title)).toEqual(["Entry"]);
  });

  it("maps order limit context and merges entry and exit signals", () => {
    const desk = parseLoopPayload(payload);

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
  });

  it("suppresses every chart level when the Loop payload is stale", () => {
    const desk = parseLoopPayload({ ...payload, stale: true });

    expect(desk.positions.donchian[0].levels).toEqual([]);
    expect(desk.positions.xs[0].levels).toEqual([]);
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
  });
});

describe("sortLoopSignals", () => {
  const signals = parseLoopPayload({
    strategy: {
      donchianVwap: {
        entryCandidates: [
          { symbol: "MSFT", score: 0.8, reason: "entry" },
          { symbol: "AAPL", score: 1.2, reason: "entry" },
        ],
        exitHints: [{ symbol: "NVDA", reason: "exit" }],
      },
    },
  }).signals;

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
