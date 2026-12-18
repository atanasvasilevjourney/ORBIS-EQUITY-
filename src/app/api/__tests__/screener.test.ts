import { afterEach, describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { lastExpectedEodDate } from "@/lib/freshness";
import { createMockSupabase } from "./helpers/mockSupabase";

/** Clock the strategy as-of date was computed against. Real `now` makes that date stale. */
const FROZEN_NOW = new Date("2026-12-12T15:00:00Z");
const FRESH_STRATEGY_ASOF = lastExpectedEodDate(FROZEN_NOW);

const mockCreateServerClient = vi.fn();
const screenerMocks = vi.hoisted(() => ({
  quotes: new Map<string, number | null>(),
  strategyBatch: {
    asOf: null as string | null,
    knownOn: null as string | null,
    signals: [] as Array<{
      strategyId: string;
      symbol: string;
      asOf: string;
      knownOn: string;
      side: "BUY" | "SELL" | "FLAT";
      score: number;
      stop: number | null;
      sizeHint: number | null;
      reason: string;
    }>,
  },
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerClient: () => mockCreateServerClient(),
}));

vi.mock("@/lib/sessionQuotes", async () => {
  const actual = await vi.importActual<typeof import("@/lib/sessionQuotes")>("@/lib/sessionQuotes");
  return {
    ...actual,
    fetchSessionQuotes: async (_sb: unknown, symbols: string[]) => {
      const map = new Map<string, import("@/lib/sessionQuotes").SessionQuote>();
      for (const sym of symbols) {
        const configuredDay = screenerMocks.quotes.get(sym);
        map.set(sym, {
          last: 180,
          dayPct: configuredDay === undefined ? 0.5 : configuredDay,
          asOf: "2026-11-24",
          stale: false,
          volume: 1_000_000,
        });
      }
      return map;
    },
  };
});

vi.mock("@/lib/strategySignals", () => ({
  fetchLatestStrategySignals: async () => screenerMocks.strategyBatch,
}));

const radarRow = (symbol: string, overrides: Record<string, unknown> = {}) => ({
  symbol,
  state: 1,
  quality_rank: 75,
  z_mom: 1.2,
  f_ewmac: 0.8,
  z_52: -0.05,
  breakout_active: true,
  volume_confirmed: true,
  kama_regime: 1,
  adx: 25,
  entry_timing: null,
  convergence_count: 4,
  state_changed_at: "2026-01-01",
  computed_at: "2026-01-01",
  ...overrides,
});

describe("GET /api/screener", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    vi.setSystemTime(FROZEN_NOW);
    mockCreateServerClient.mockReset();
    screenerMocks.quotes.clear();
    screenerMocks.strategyBatch = { asOf: null, knownOn: null, signals: [] };
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns flattened screener rows", async () => {
    mockCreateServerClient.mockReturnValue(
      createMockSupabase({
        trend_radar: () => ({ data: [radarRow("AAPL")], error: null }),
        universe_members: () => ({
          data: [
            {
              symbol: "AAPL",
              company_name: "Apple Inc.",
              sector: "Technology",
              industry: "Consumer Electronics",
              country: "US",
              exchange: "NASDAQ",
              tier: "us_large",
            },
          ],
          error: null,
        }),
        fundamentals_snapshot: () => ({
          data: [
            {
              symbol: "AAPL",
              price: 180,
              market_cap: 2800000,
              pe_ratio: 28,
              dividend_yield: 0.005,
            },
          ],
          error: null,
        }),
      })
    );

    const { GET } = await import("../screener/route");
    const req = new NextRequest("http://localhost/api/screener");
    const res = await GET(req);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toHaveLength(1);
    expect(body[0].symbol).toBe("AAPL");
    expect(body[0].rank).toBe(75);
    expect(body[0].companyName).toBe("Apple Inc.");
    expect(body[0].kamaRegime).toBe(1);
  });

  it("filters by direction=bull via state=1", async () => {
    const eqCalls: string[] = [];
    mockCreateServerClient.mockReturnValue({
      from: (table: string) => {
        const chain: Record<string, unknown> = {};
        const methods = ["select", "gte", "order", "range", "limit", "maybeSingle", "single"];
        for (const m of methods) chain[m] = () => chain;
        chain.eq = (col: string, val: unknown) => {
          eqCalls.push(`${col}=${val}`);
          return chain;
        };
        chain.then = (onFulfilled?: (v: unknown) => unknown) =>
          Promise.resolve(
            table === "trend_radar" || table === "universe_members" || table === "fundamentals_snapshot"
              ? { data: [], error: null }
              : { data: [], error: null }
          ).then(onFulfilled);
        return chain;
      },
    });

    const { GET } = await import("../screener/route");
    const req = new NextRequest("http://localhost/api/screener?direction=bull");
    await GET(req);

    expect(eqCalls).toContain("state=1");
  });

  it("filters by region=us", async () => {
    mockCreateServerClient.mockReturnValue(
      createMockSupabase({
        trend_radar: () => ({
          data: [radarRow("AAPL"), radarRow("BP", { state: 0, quality_rank: 50 })],
          error: null,
        }),
        universe_members: () => ({
          data: [
            {
              symbol: "AAPL",
              company_name: "Apple",
              sector: "Tech",
              industry: "",
              country: "US",
              exchange: "NASDAQ",
              tier: "us_large",
            },
            {
              symbol: "BP",
              company_name: "BP",
              sector: "Energy",
              industry: "",
              country: "GB",
              exchange: "LSE",
              tier: "uk",
            },
          ],
          error: null,
        }),
        fundamentals_snapshot: () => ({ data: [], error: null }),
      })
    );

    const { GET } = await import("../screener/route");
    const req = new NextRequest("http://localhost/api/screener?region=us");
    const res = await GET(req);
    const body = await res.json();

    expect(body).toHaveLength(1);
    expect(body[0].symbol).toBe("AAPL");
  });

  it("returns 500 on Supabase error", async () => {
    mockCreateServerClient.mockReturnValue(
      createMockSupabase({
        trend_radar: () => ({ data: null, error: { message: "DB error" } }),
        universe_members: () => ({ data: null, error: { message: "DB error" } }),
        fundamentals_snapshot: () => ({ data: null, error: { message: "DB error" } }),
      })
    );

    const { GET } = await import("../screener/route");
    const req = new NextRequest("http://localhost/api/screener");
    const res = await GET(req);

    expect(res.status).toBe(500);
  });

  it("caps limit at 1000", async () => {
    const many = Array.from({ length: 1100 }, (_, i) =>
      radarRow(`T${i}`, { quality_rank: 90 })
    );
    const universe = many.map((r) => ({
      symbol: r.symbol,
      company_name: r.symbol,
      sector: "Tech",
      industry: "",
      country: "US",
      exchange: "NASDAQ",
      tier: "us_large",
    }));

    mockCreateServerClient.mockReturnValue(
      createMockSupabase({
        trend_radar: () => ({ data: many, error: null }),
        universe_members: () => ({ data: universe, error: null }),
        fundamentals_snapshot: () => ({ data: [], error: null }),
      })
    );

    const { GET } = await import("../screener/route");
    const req = new NextRequest("http://localhost/api/screener?limit=5000");
    const res = await GET(req);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toHaveLength(1000);
  });

  it("retries trend_radar without kama columns when they are missing", async () => {
    mockCreateServerClient.mockReturnValue(
      createMockSupabase({
        trend_radar: (select) => {
          if (select?.includes("kama_regime")) {
            return {
              data: null,
              error: { code: "42703", message: "column trend_radar.kama_regime does not exist" },
            };
          }
          return { data: [radarRow("AAPL")], error: null };
        },
        universe_members: () => ({
          data: [
            {
              symbol: "AAPL",
              company_name: "Apple Inc.",
              sector: "Technology",
              industry: "Consumer Electronics",
              country: "US",
              exchange: "NASDAQ",
              tier: "us_large",
            },
          ],
          error: null,
        }),
        fundamentals_snapshot: () => ({ data: [], error: null }),
      })
    );

    const { GET } = await import("../screener/route");
    const req = new NextRequest("http://localhost/api/screener");
    const res = await GET(req);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toHaveLength(1);
    expect(body[0].symbol).toBe("AAPL");
    expect(body[0].kamaRegime).toBeNull();
  });

  it("does not restrict direction=all to strategy BUY symbols", async () => {
    screenerMocks.strategyBatch = {
      asOf: FRESH_STRATEGY_ASOF,
      knownOn: FRESH_STRATEGY_ASOF,
      signals: [
        {
          strategyId: "watchlist_momentum",
          symbol: "AAPL",
          asOf: FRESH_STRATEGY_ASOF,
          knownOn: FRESH_STRATEGY_ASOF,
          side: "BUY",
          score: 90,
          stop: null,
          sizeHint: null,
          reason: "hot",
        },
      ],
    };
    mockCreateServerClient.mockReturnValue(
      createMockSupabase({
        trend_radar: () => ({ data: [radarRow("AAPL"), radarRow("MSFT")], error: null }),
        universe_members: () => ({
          data: ["AAPL", "MSFT"].map((symbol) => ({
            symbol,
            company_name: symbol,
            sector: "Technology",
            industry: "Software",
            country: "US",
            exchange: "NASDAQ",
            tier: "us_large",
          })),
          error: null,
        }),
        fundamentals_snapshot: () => ({ data: [], error: null }),
      })
    );

    const { GET } = await import("../screener/route");
    const res = await GET(new NextRequest("http://localhost/api/screener?direction=all"));
    const body = await res.json();

    expect(body.map((row: { symbol: string }) => row.symbol)).toEqual(["AAPL", "MSFT"]);
    expect(body.every((row: { signalSource: string }) => row.signalSource === "trend_radar")).toBe(true);
  });

  it("applies min_day to the displayed session day percent", async () => {
    screenerMocks.quotes.set("AAPL", 4.5);
    screenerMocks.quotes.set("MSFT", 3.9);
    mockCreateServerClient.mockReturnValue(
      createMockSupabase({
        trend_radar: () => ({
          data: [radarRow("AAPL", { z_mom: 0.1 }), radarRow("MSFT", { z_mom: 20 })],
          error: null,
        }),
        universe_members: () => ({
          data: ["AAPL", "MSFT"].map((symbol) => ({
            symbol,
            company_name: symbol,
            sector: "Technology",
            industry: "Software",
            country: "US",
            exchange: "NASDAQ",
            tier: "us_large",
          })),
          error: null,
        }),
        fundamentals_snapshot: () => ({ data: [], error: null }),
      })
    );

    const { GET } = await import("../screener/route");
    const res = await GET(new NextRequest("http://localhost/api/screener?direction=all&min_day=4"));
    const body = await res.json();

    expect(body.map((row: { symbol: string }) => row.symbol)).toEqual(["AAPL"]);
    expect(body[0].dayPct).toBe(4.5);
  });

  it("applies min_day to strategy rows using their displayed day percent", async () => {
    screenerMocks.quotes.set("AAPL", 4.5);
    screenerMocks.quotes.set("MSFT", 3.9);
    screenerMocks.strategyBatch = {
      asOf: FRESH_STRATEGY_ASOF,
      knownOn: FRESH_STRATEGY_ASOF,
      signals: ["AAPL", "MSFT"].map((symbol) => ({
        strategyId: "watchlist_momentum",
        symbol,
        asOf: FRESH_STRATEGY_ASOF,
        knownOn: FRESH_STRATEGY_ASOF,
        side: "BUY" as const,
        score: 90,
        stop: null,
        sizeHint: null,
        reason: "hot",
      })),
    };
    mockCreateServerClient.mockReturnValue(
      createMockSupabase({
        trend_radar: () => ({
          data: [radarRow("AAPL", { z_mom: 0.1 }), radarRow("MSFT", { z_mom: 20 })],
          error: null,
        }),
        universe_members: () => ({
          data: ["AAPL", "MSFT"].map((symbol) => ({
            symbol,
            company_name: symbol,
            sector: "Technology",
            industry: "Software",
            country: "US",
            exchange: "NASDAQ",
            tier: "us_large",
          })),
          error: null,
        }),
        fundamentals_snapshot: () => ({ data: [], error: null }),
      })
    );

    const { GET } = await import("../screener/route");
    const res = await GET(new NextRequest("http://localhost/api/screener?direction=bull&min_day=4"));
    const body = await res.json();

    expect(body.map((row: { symbol: string }) => row.symbol)).toEqual(["AAPL"]);
    expect(body[0].signalSource).toBe("strategy_signals");
  });

  it("treats direction=bear as a negative displayed day", async () => {
    screenerMocks.quotes.set("AAPL", -0.2);
    screenerMocks.quotes.set("MSFT", 0.2);
    mockCreateServerClient.mockReturnValue(
      createMockSupabase({
        trend_radar: () => ({
          data: [radarRow("AAPL", { state: 1 }), radarRow("MSFT", { state: -1 })],
          error: null,
        }),
        universe_members: () => ({
          data: ["AAPL", "MSFT"].map((symbol) => ({
            symbol,
            company_name: symbol,
            sector: "Technology",
            industry: "Software",
            country: "US",
            exchange: "NASDAQ",
            tier: "us_large",
          })),
          error: null,
        }),
        fundamentals_snapshot: () => ({ data: [], error: null }),
      })
    );

    const { GET } = await import("../screener/route");
    const res = await GET(new NextRequest("http://localhost/api/screener?direction=bear"));
    const body = await res.json();

    expect(body.map((row: { symbol: string }) => row.symbol)).toEqual(["AAPL"]);
    expect(body[0].dayPct).toBe(-0.2);
  });

  it("falls back to trend radar when the latest strategy batch is stale", async () => {
    screenerMocks.strategyBatch = {
      asOf: "2000-01-02",
      knownOn: "2000-01-03",
      signals: [
        {
          strategyId: "watchlist_momentum",
          symbol: "AAPL",
          asOf: "2000-01-02",
          knownOn: "2000-01-03",
          side: "BUY",
          score: 90,
          stop: null,
          sizeHint: null,
          reason: "hot",
        },
      ],
    };
    mockCreateServerClient.mockReturnValue(
      createMockSupabase({
        trend_radar: () => ({ data: [radarRow("AAPL"), radarRow("MSFT")], error: null }),
        universe_members: () => ({
          data: ["AAPL", "MSFT"].map((symbol) => ({
            symbol,
            company_name: symbol,
            sector: "Technology",
            industry: "Software",
            country: "US",
            exchange: "NASDAQ",
            tier: "us_large",
          })),
          error: null,
        }),
        fundamentals_snapshot: () => ({ data: [], error: null }),
      })
    );

    const { GET } = await import("../screener/route");
    const res = await GET(new NextRequest("http://localhost/api/screener?direction=bull"));
    const body = await res.json();

    expect(body.map((row: { symbol: string }) => row.symbol)).toEqual(["AAPL", "MSFT"]);
    expect(body.every((row: { signalSource: string }) => row.signalSource === "trend_radar")).toBe(true);
  });

  it("keeps a focus watchlist complete and ignores scan filters", async () => {
    screenerMocks.quotes.set("AAPL", 1);
    mockCreateServerClient.mockReturnValue(
      createMockSupabase({
        trend_radar: () => ({ data: [radarRow("AAPL")], error: null }),
        universe_members: () => ({
          data: [
            {
              symbol: "AAPL",
              company_name: "Apple",
              sector: "Technology",
              industry: "Hardware",
              country: "US",
              exchange: "NASDAQ",
              tier: "us_large",
            },
            {
              symbol: "MSFT",
              company_name: "Microsoft",
              sector: "Technology",
              industry: "Software",
              country: "US",
              exchange: "NASDAQ",
              tier: "us_large",
            },
          ],
          error: null,
        }),
        fundamentals_snapshot: () => ({ data: [], error: null }),
      })
    );

    const { GET } = await import("../screener/route");
    const res = await GET(
      new NextRequest(
        "http://localhost/api/screener?symbols=AAPL,MSFT&direction=bear&min_day=10&region=uk&limit=1"
      )
    );
    const body = await res.json();

    expect(body.map((row: { symbol: string }) => row.symbol)).toEqual(["AAPL", "MSFT"]);
    expect(body[0]).toMatchObject({ companyName: "Apple", hasTrendRadar: true });
    expect(body[1]).toMatchObject({ companyName: "Microsoft", hasTrendRadar: false });
  });

  it("sorts by rank before applying limit", async () => {
    mockCreateServerClient.mockReturnValue(
      createMockSupabase({
        trend_radar: () => ({
          data: [radarRow("LOW", { quality_rank: 10 }), radarRow("HIGH", { quality_rank: 90 })],
          error: null,
        }),
        universe_members: () => ({
          data: ["LOW", "HIGH"].map((symbol) => ({
            symbol,
            company_name: symbol,
            sector: "Technology",
            industry: "Software",
            country: "US",
            exchange: "NASDAQ",
            tier: "us_large",
          })),
          error: null,
        }),
        fundamentals_snapshot: () => ({ data: [], error: null }),
      })
    );

    const { GET } = await import("../screener/route");
    const res = await GET(new NextRequest("http://localhost/api/screener?direction=all&limit=1"));
    const body = await res.json();

    expect(body.map((row: { symbol: string }) => row.symbol)).toEqual(["HIGH"]);
  });
});
