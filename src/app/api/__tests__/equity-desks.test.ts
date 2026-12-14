import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMockSupabase } from "./helpers/mockSupabase";
import { lastExpectedEodDate, previousTradingDayIso } from "@/lib/freshness";

const mockCreateServerClient = vi.fn();
const sessionQuoteMocks = vi.hoisted(() => new Map<string, { dayPct: number }>());

vi.mock("@/lib/supabase/server", () => ({
  createServerClient: () => mockCreateServerClient(),
}));

vi.mock("@/lib/sessionQuotes", async () => {
  const actual = await vi.importActual<typeof import("@/lib/sessionQuotes")>("@/lib/sessionQuotes");
  return {
    ...actual,
    fetchSessionQuotes: async (_sb: unknown, symbols: string[]) => {
      const m = new Map();
      for (const symbol of symbols) {
        const patch = sessionQuoteMocks.get(symbol);
        if (!patch) continue;
        m.set(symbol, {
          last: 100,
          dayPct: patch.dayPct,
          asOf: lastExpectedEodDate(),
          stale: false,
          volume: null,
        });
      }
      return m;
    },
  };
});

vi.mock("@/lib/liteDeskApi", () => ({
  fetchLitePrices: async () => [
    { symbol: "SPY", date: "2026-10-23", close: 500 },
    { symbol: "SPY", date: "2026-10-26", close: 505 },
  ],
  LIQUID_NAMES: ["AAPL", "MSFT", "NVDA", "AMZN"],
}));

vi.mock("@/lib/marketTapeFill", () => ({
  fillMissingTape: async (
    prices: { symbol: string; date: string; close: number }[],
    symbols: string[]
  ) => {
    const have = new Set(prices.map((row) => row.symbol));
    const extra = symbols
      .filter((symbol) => !have.has(symbol) && (symbol === "QQQ" || symbol === "IWM"))
      .flatMap((symbol) => [
        { symbol, date: "2026-10-29", close: 100 },
        { symbol, date: "2026-10-30", close: symbol === "QQQ" ? 96.41 : 101.65 },
      ]);
    return {
      prices: [...prices, ...extra],
      filled: Array.from(new Set(extra.map((row) => row.symbol))),
    };
  },
}));

vi.mock("@/lib/briefNews", async () => {
  const actual = await vi.importActual<typeof import("@/lib/briefNews")>("@/lib/briefNews");
  return {
    ...actual,
    loadMarketHeadlines: async (stored: unknown[]) => stored,
  };
});

vi.mock("@/lib/cockpitDeskSummaries", () => ({
  fetchCockpitDeskSummaries: async () => ({
    earningsBeats: 1,
    earningsMisses: 0,
    earningsUpcoming: 2,
    newsCount: 3,
    skewNames: 0,
    skewAtm: null,
    skewWeekend: null,
    orbGappers: 0,
    orbBreakouts: 0,
    analysisBuys: 0,
    analysisSells: 0,
    quantNames: 0,
    quantSharpe: null,
    biasLongs: 0,
    biasShorts: 0,
    cashTema: 0,
    cashCarver: 0,
    triangleSetups: 0,
    triangleBreakouts: 0,
  }),
}));

const asOf = lastExpectedEodDate();
const priorAsOf = previousTradingDayIso(asOf);

describe("GET /api/health", () => {
  beforeEach(() => {
    vi.resetModules();
    mockCreateServerClient.mockReset();
  });

  it("keeps Health Care names and drops other sectors", async () => {
    mockCreateServerClient.mockReturnValue(
      createMockSupabase({
        universe_members: () => ({
          data: [
            {
              symbol: "UNH",
              company_name: "UnitedHealth",
              sector: "Health Care",
              industry: "Managed Care",
              country: "US",
              exchange: "NYSE",
            },
            {
              symbol: "AAPL",
              company_name: "Apple",
              sector: "Technology",
              industry: "Hardware",
              country: "US",
              exchange: "NASDAQ",
            },
          ],
          error: null,
        }),
        fundamentals_snapshot: () => ({
          data: [{ symbol: "UNH", price: 500, composite_factor_score: 72, f_score: 7 }],
          error: null,
        }),
        trend_radar: () => ({
          data: [{ symbol: "UNH", state: 1, quality_rank: 80 }],
          error: null,
        }),
      })
    );

    const { GET } = await import("../health/route");
    const res = await GET();
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.summary.healthNames).toBe(1);
    expect(body.rows[0].symbol).toBe("UNH");
    expect(body.rows[0].compositeScore).toBe(72);
    expect(body.rows[0].rank).toBe(80);
  });

  it("returns 500 when the client cannot be built", async () => {
    mockCreateServerClient.mockImplementation(() => {
      throw new Error("missing service key");
    });
    const { GET } = await import("../health/route");
    const res = await GET();
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Internal server error" });
  });
});

describe("GET /api/status", () => {
  beforeEach(() => {
    vi.resetModules();
    mockCreateServerClient.mockReset();
  });

  it("rolls the latest pipeline run into module status", async () => {
    mockCreateServerClient.mockReturnValue(
      createMockSupabase({
        prices_daily: () => ({ data: [{ date: asOf }], error: null }),
        daily_brief: () => ({ data: [{ asof_date: asOf }], error: null }),
        trend_radar: () => ({ data: [{ computed_at: `${asOf}T22:00:00Z` }], error: null }),
        paper_loop_runs: () => ({ data: [{ asof_date: asOf }], error: null }),
        pipeline_runs: () => ({
          data: [
            {
              run_id: "run-1",
              source: "compute.portfolio_loop",
              status: "ok",
              row_counts: { names: 3 },
              asof_date: asOf,
              started_at: `${asOf}T21:00:00Z`,
              finished_at: `${asOf}T21:05:00Z`,
              headline: "loop ok",
              error: null,
            },
          ],
          error: null,
        }),
        ingest_runs: () => ({ data: [], error: null }),
        triangle_scan_runs: () => ({
          data: [{ asof_date: asOf, names: 4, headline: "4 setups" }],
          error: null,
        }),
      })
    );
    const { GET } = await import("../status/route");
    const res = await GET();
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.pricesAsOf).toBe(asOf);
    expect(body.loopAsOf).toBe(asOf);
    expect(body.modules[0].source).toBe("compute.portfolio_loop");
    expect(body.triangleDesk.migrationApplied).toBe(true);
    expect(body.triangleDesk.names).toBe(4);
  });

  it("returns 500 when the status client throws", async () => {
    mockCreateServerClient.mockImplementation(() => {
      throw new Error("down");
    });
    const { GET } = await import("../status/route");
    const res = await GET();
    expect(res.status).toBe(500);
  });
});

describe("GET /api/loop", () => {
  beforeEach(() => {
    vi.resetModules();
    mockCreateServerClient.mockReset();
  });

  it("returns an empty desk when the paper book has never run", async () => {
    mockCreateServerClient.mockReturnValue(createMockSupabase({}));
    const { GET } = await import("../loop/route");
    const res = await GET();
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.summary).toBeNull();
    expect(body.book).toEqual([]);
    expect(body.stale).toBe(true);
    expect(body.journalSummary.closedTrades).toBe(0);
  });

  it("returns the Donchian book, a candidate, and the XS sleeve", async () => {
    mockCreateServerClient.mockReturnValue(
      createMockSupabase({
        paper_loop_runs: () => ({
          data: [
            {
              run_id: "loop-1",
              asof_date: asOf,
              equity: 100000,
              deployed_pct: 0.5,
              open_risk_pct: 0.02,
              names: 0,
              posture: 62,
              status: "ok",
              headline: "1 name",
              harness: { sectorExposure: [], skipped: [], config: { maxNames: 8, maxPerSector: 2 } },
              log: [{ at: asOf, level: "INFO", message: "start" }],
              computed_at: `${asOf}T21:00:00Z`,
            },
          ],
          error: null,
        }),
        paper_book: () => ({
          data: [
            {
              symbol: "AAPL",
              company_name: "Apple",
              side: "LONG",
              shares: 10,
              entry: 180,
              last: 190,
              stop: 170,
              n: 1,
              risk_usd: 100,
              sector: "Technology",
              reason: "Donchian",
              rank: 80,
              breakout: true,
              green: true,
              unrealized_pnl_usd: 100,
              days_held: 4,
              opened_at: asOf,
            },
            {
              symbol: "IBM",
              company_name: "IBM",
              side: "LONG",
              shares: 4,
              entry: 250,
              last: 252,
              stop: 240,
              n: 1,
              risk_usd: 1008,
              sector: "Technology",
              reason: "Donchian",
              rank: 70,
              breakout: true,
              green: true,
              unrealized_pnl_usd: 8,
              days_held: 2,
              opened_at: asOf,
            },
            {
              symbol: "ORCL",
              company_name: "Oracle",
              side: "LONG",
              shares: 3,
              entry: 200,
              last: 201,
              stop: 190,
              n: 1,
              risk_usd: 603,
              sector: "Technology",
              reason: "Donchian",
              rank: 60,
              breakout: true,
              green: true,
              unrealized_pnl_usd: 3,
              days_held: 1,
              opened_at: asOf,
            },
          ],
          error: null,
        }),
        paper_orders: () => ({ data: [], error: null }),
        trading_journal: () => ({ data: [], error: null }),
        prices_daily: () => ({
          data: [
            { symbol: "AAPL", date: asOf, close: 190, adj_close: 190 },
            { symbol: "IBM", date: asOf, close: 252, adj_close: 252 },
            { symbol: "NVDA", date: priorAsOf, close: 116, adj_close: 112 },
            { symbol: "BAD", date: asOf, close: -10, adj_close: 500 },
          ],
          error: null,
        }),
        strategy_signals: () => ({
          data: [
            {
              strategy_id: "donchian_vwap",
              symbol: "MSFT",
              as_of: asOf,
              known_on: asOf,
              side: "BUY",
              score: 1.4,
              stop: null,
              size_hint: null,
              reason: "close > donchian",
            },
            {
              strategy_id: "donchian_vwap",
              symbol: "FUTURE",
              as_of: asOf,
              known_on: "2099-01-01",
              side: "BUY",
              score: 2,
              stop: null,
              size_hint: null,
              reason: "not yet known",
            },
          ],
          error: null,
        }),
        paper_loop_xs_runs: () => ({
          data: [
            {
              run_id: "xs-1",
              asof_date: asOf,
              equity: 100000,
              deployed_pct: 0.25,
              open_risk_pct: 0.25,
              names: 0,
              posture: 62,
              status: "ok",
              headline: "XS book",
              harness: { config: { rsLookback: 63, rsCoverage: 12 } },
              log: [],
              computed_at: `${asOf}T21:05:00Z`,
            },
          ],
          error: null,
        }),
        paper_book_xs: () => ({
          data: [
            {
              symbol: "NVDA",
              company_name: "NVIDIA",
              side: "LONG",
              shares: 5,
              entry: 100,
              last: 110,
              stop: 95,
              n: 88,
              risk_usd: null,
              sector: "Technology",
              reason: "Sector RS 88 · +4% day",
              rank: 70,
              breakout: null,
              green: null,
              unrealized_pnl_usd: 50,
              days_held: 3,
              opened_at: asOf,
            },
            {
              symbol: "BAD",
              company_name: "Bad Price",
              side: "LONG",
              shares: 2,
              entry: 50,
              last: 51,
              stop: 45,
              n: 70,
              risk_usd: null,
              sector: "Technology",
              reason: "invalid market mark",
              rank: 50,
              breakout: null,
              green: null,
              unrealized_pnl_usd: 2,
              days_held: 1,
              opened_at: asOf,
            },
          ],
          error: null,
        }),
      })
    );

    const { GET } = await import("../loop/route");
    const res = await GET();
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.summary.runId).toBe("loop-1");
    expect(body.summary.names).toBe(3);
    expect(body.book.map((row: { ticker: string }) => row.ticker)).toEqual(
      expect.arrayContaining(["AAPL", "IBM", "ORCL"])
    );
    expect(body.book.find((row: { ticker: string }) => row.ticker === "AAPL").priceStatus).toBe(
      "fresh"
    );
    expect(body.book.find((row: { ticker: string }) => row.ticker === "ORCL")).toMatchObject({
      priceAsOfDate: null,
      priceStatus: "unknown",
    });
    expect(body.strategy.donchianVwap.entryCandidates.map((row: { symbol: string }) => row.symbol)).toContain(
      "MSFT"
    );
    expect(
      body.strategy.donchianVwap.entryCandidates.map(
        (row: { symbol: string }) => row.symbol
      )
    ).not.toContain("FUTURE");
    expect(body.xs.summary.runId).toBe("xs-1");
    expect(body.xs.summary.names).toBe(2);
    const xsNvda = body.xs.book.find(
      (row: { ticker: string }) => row.ticker === "NVDA"
    );
    expect(xsNvda).toMatchObject({
      entry: 100,
      stop: 95,
      last: 112,
      unrealizedPnlUsd: 60,
      priceAsOfDate: priorAsOf,
      priceStatus: "fresh",
    });
    expect(xsNvda.reason).toMatch(/Sector RS 88/);
    expect(xsNvda.rsPct).toBe(88);
    expect(
      body.xs.book.find((row: { ticker: string }) => row.ticker === "BAD")
    ).toMatchObject({
      entry: 50,
      stop: 45,
      priceAsOfDate: null,
      priceStatus: "unknown",
    });
    expect(body.xs.harness.config.rsLookback).toBe(63);
  });

  it("suppresses stale orders and strategy while marking a stale XS sleeve", async () => {
    mockCreateServerClient.mockReturnValue(
      createMockSupabase({
        paper_loop_runs: () => ({
          data: [
            {
              run_id: "old-loop",
              asof_date: "2020-01-02",
              equity: 100000,
              deployed_pct: 0.1,
              open_risk_pct: 0.1,
              names: 0,
              posture: 50,
              status: "ok",
              headline: "old run",
              harness: null,
              log: [],
              computed_at: "2020-01-02T21:00:00Z",
            },
          ],
          error: null,
        }),
        paper_book: () => ({ data: [], error: null }),
        paper_orders: () => ({
          data: [
            {
              id: "old-order",
              run_id: "old-loop",
              ticker: "AAPL",
              action: "BUY",
              type: "ENTER",
              shares: 1,
              limit_price: 100,
              reason: "old",
              sector: "Technology",
              risk_usd: 100,
              fill_price: null,
              fill_mode: null,
              commission_usd: null,
              slippage_usd: null,
              cost_usd: null,
              created_at: "2020-01-02",
            },
          ],
          error: null,
        }),
        trading_journal: () => ({ data: [], error: null }),
        prices_daily: () => ({ data: [{ date: asOf }], error: null }),
        strategy_signals: () => ({
          data: [
            {
              strategy_id: "donchian_vwap",
              symbol: "MSFT",
              as_of: "2020-01-02",
              known_on: "2020-01-03",
              side: "BUY",
              score: 1,
              stop: null,
              size_hint: null,
              reason: "old signal",
            },
          ],
          error: null,
        }),
        paper_loop_xs_runs: () => ({
          data: [
            {
              run_id: "old-xs",
              asof_date: "2020-01-02",
              equity: 100000,
              deployed_pct: 0.1,
              open_risk_pct: 0.1,
              names: 0,
              posture: 50,
              status: "ok",
              headline: "old xs",
              harness: null,
              log: [],
              computed_at: "2020-01-02T21:00:00Z",
            },
          ],
          error: null,
        }),
        paper_book_xs: () => ({
          data: [
            {
              symbol: "NVDA",
              company_name: "NVIDIA",
              side: "LONG",
              shares: 2,
              entry: 100,
              last: 110,
              stop: 95,
              n: 90,
              risk_usd: 220,
              sector: "Technology",
              reason: "old xs",
              rank: 90,
              breakout: null,
              green: null,
              unrealized_pnl_usd: 20,
              days_held: 10,
              opened_at: "2020-01-02",
            },
          ],
          error: null,
        }),
      })
    );

    const { GET } = await import("../loop/route");
    const body = await (await GET()).json();

    expect(body.signalsSuppressed).toBe(true);
    expect(body.orders).toEqual([]);
    expect(body.strategy.donchianVwap.entryCandidates).toEqual([]);
    expect(body.strategy.donchianVwap.reason).toMatch(/stale/i);
    expect(body.xs.summary).toMatchObject({ names: 1, stale: true });
    expect(body.xs.book[0]).toMatchObject({
      stop: 95,
      priceStatus: "unknown",
      priceAsOfDate: null,
    });
  });

  it("returns 500 when the loop client throws", async () => {
    mockCreateServerClient.mockImplementation(() => {
      throw new Error("down");
    });
    const { GET } = await import("../loop/route");
    const res = await GET();
    expect(res.status).toBe(500);
  });
});

describe("GET /api/orb", () => {
  beforeEach(() => {
    vi.resetModules();
    mockCreateServerClient.mockReset();
  });

  it("returns an empty opening-range desk before the first run", async () => {
    mockCreateServerClient.mockReturnValue(createMockSupabase({}));
    const { GET } = await import("../orb/route");
    const res = await GET();
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.summary).toBeNull();
    expect(body.watch).toEqual([]);
    expect(body.stale).toBe(true);
  });

  it("returns a gapped name on the latest session", async () => {
    mockCreateServerClient.mockReturnValue(
      createMockSupabase({
        orb_runs: () => ({
          data: [
            {
              run_id: "orb-1",
              asof_date: asOf,
              session_date: asOf,
              names: 1,
              breakouts: 1,
              headline: "1 breakout",
              computed_at: `${asOf}T14:00:00Z`,
            },
          ],
          error: null,
        }),
        orb_watch: () => ({
          data: [
            {
              symbol: "TSLA",
              run_id: "orb-1",
              company_name: "Tesla",
              gap_pct: 0.05,
              prev_close: 200,
              open_px: 210,
              or_high: 212,
              or_low: 208,
              or_range: 4,
              status: "BREAKOUT",
              entry: 212,
              stop: 208,
              take_profit: 216,
              shares: 10,
              breakout_at: `${asOf}T13:50:00Z`,
              last_px: 214,
              r_multiple: 0.5,
              bars: [],
            },
          ],
          error: null,
        }),
        orb_orders: () => ({ data: [], error: null }),
      })
    );
    const { GET } = await import("../orb/route");
    const res = await GET();
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.summary.runId).toBe("orb-1");
    expect(body.watch[0].ticker).toBe("TSLA");
    expect(body.watch[0].status).toBe("BREAKOUT");
  });

  it("degrades to an empty desk when the client throws", async () => {
    mockCreateServerClient.mockImplementation(() => {
      throw new Error("down");
    });
    const { GET } = await import("../orb/route");
    const res = await GET();
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.summary).toBeNull();
    expect(body.watch).toEqual([]);
  });
});

describe("GET /api/dashboard", () => {
  beforeEach(() => {
    vi.resetModules();
    mockCreateServerClient.mockReset();
  });

  it("builds breadth and capital from the latest brief", async () => {
    mockCreateServerClient.mockReturnValue(
      createMockSupabase({
        daily_brief: () => ({
          data: {
            asof_date: asOf,
            brief: "Risk-on tape",
            inputs: {
              posture_score: 64,
              posture_label: "Slight Bullish",
              posture_basis: "composite",
              posture_pillars: {
                breadth: 64,
                trend: 55,
                index_trend: 60,
                highs_lows: 50,
                risk: 52,
              },
              breadth: { best_sector: "Technology", worst_sector: "Energy" },
              region_breadth: { US: 60 },
            },
          },
          error: null,
        }),
        trend_radar: () => ({
          data: [
            {
              symbol: "AAPL",
              state: 1,
              quality_rank: 80,
              z_mom: 1.2,
              computed_at: `${asOf}T22:00:00Z`,
            },
            {
              symbol: "XOM",
              state: -1,
              quality_rank: 20,
              z_mom: -0.4,
              computed_at: `${asOf}T22:00:00Z`,
            },
          ],
          error: null,
        }),
        universe_members: () => ({
          data: [
            { symbol: "AAPL", sector: "Technology" },
            { symbol: "XOM", sector: "Energy" },
          ],
          error: null,
        }),
        prices_daily: () => ({
          data: { date: asOf },
          error: null,
        }),
        fundamentals_snapshot: () => ({
          data: [{ composite_factor_score: 70, f_score: 8 }],
          error: null,
        }),
        sector_rotation_runs: () => ({ data: [], error: null }),
        news_items: () => ({
          data: [
            {
              id: 7,
              ticker: "NVDA",
              published_at: "2026-11-02T15:00:00Z",
              source: "Reuters",
              headline: "Chip demand holds",
              url: "https://example.com/nvda",
              tone: 1.2,
            },
          ],
          error: null,
        }),
      })
    );
    sessionQuoteMocks.clear();
    sessionQuoteMocks.set("AAPL", { dayPct: 1.2 });
    sessionQuoteMocks.set("XOM", { dayPct: -0.4 });
    const { GET } = await import("../dashboard/route");
    const res = await GET();
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.degraded).toBe(false);
    expect(body.breadth.total).toBe(2);
    expect(body.breadth.greens).toBe(1);
    expect(body.posture).toBe(64);
    expect(body.postureBasis).toBe("composite");
    expect(body.breadth.advancersPct).toBe(50);
    expect(body.watchlistMovers[0].symbol).toBe("AAPL");
    expect(body.bestSector).toBe("Technology");
    expect(body.crossAsset[0].symbol).toBe("SPY");
    expect(body.crossAsset.map((row: { symbol: string }) => row.symbol)).toEqual(
      expect.arrayContaining(["SPY", "QQQ", "IWM"])
    );
    expect(body.crossAsset.find((row: { symbol: string }) => row.symbol === "QQQ").source).toBe("yahoo");
    expect(body.intelligence.news[0].headline).toBe("Chip demand holds");
    expect(body.intelligence.marketBrief).toContain("Risk-on tape");
    expect(body.intelligence.marketBrief).toContain("QQQ -3.59%");
    expect(body.capital.sleeves).toHaveLength(4);
  });

  it("serves the public tape when the desk client throws", async () => {
    mockCreateServerClient.mockImplementation(() => {
      throw new Error("down");
    });
    const { GET } = await import("../dashboard/route");
    const res = await GET();
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.degraded).toBe(true);
    expect(body.signalsSuppressed).toBe(true);
    expect(body.crossAsset.map((row: { symbol: string }) => row.symbol)).toEqual(
      expect.arrayContaining(["QQQ", "IWM"])
    );
    expect(body.intelligence.marketBrief).toContain("Session tape");
    expect(body.intelligence.briefSource).toBe("tape");
  });
});
