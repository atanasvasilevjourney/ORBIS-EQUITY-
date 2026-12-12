import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMockSupabase } from "./helpers/mockSupabase";

const mockCreateServerClient = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createServerClient: () => mockCreateServerClient(),
}));

const universe = [
  { symbol: "AAPL", company_name: "Apple", tier: "us_large", industry: "Technology", is_active: true },
  { symbol: "META", company_name: "Meta", tier: "us_large", industry: "Technology", is_active: true },
  { symbol: "BRK", company_name: "Berkshire", tier: "us_large", industry: "Insurance", is_active: true },
  { symbol: "BAD", company_name: "Mismatch", tier: "us_large", industry: "Technology", is_active: true },
];

describe("research API raw-price guard", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-12T14:00:00Z"));
    mockCreateServerClient.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps verified analysis signals and suppresses mismatched names and aggregates", async () => {
    mockCreateServerClient.mockReturnValue(createMockSupabase({
      analysis_runs: () => ({
        data: [{
          run_id: "an-1",
          asof_date: "2026-10-09",
          names: 2,
          buys: 1,
          sells: 1,
          headline: "2 names · 1 BUY / 1 SELL",
          computed_at: "2026-10-09T22:00:00Z",
        }],
        error: null,
      }),
      universe_members: () => ({ data: universe, error: null }),
      analysis_names: () => ({
        data: [
          {
            symbol: "AAPL",
            run_id: "an-1",
            company_name: "Apple",
            last_px: 100,
            vote: "BUY",
            buy_count: 4,
            sell_count: 1,
            hold_count: 1,
            lr_code: 2,
            lr_desc: "positive slope",
            macd_code: 2,
            macd_desc: "positive",
          },
          {
            symbol: "META",
            run_id: "an-1",
            company_name: "Meta",
            last_px: 200,
            vote: "SELL",
            buy_count: 1,
            sell_count: 4,
            hold_count: 1,
            lr_code: 1,
            lr_desc: "negative slope",
            macd_code: 1,
            macd_desc: "negative",
          },
        ],
        error: null,
      }),
      prices_daily: () => ({
        data: [
          { symbol: "AAPL", date: "2026-10-09", close: 100.004 },
          { symbol: "META", date: "2026-10-09", close: 201 },
        ],
        error: null,
      }),
    }));

    const { GET } = await import("../analysis/route");
    const body = await (await GET()).json();
    const aapl = body.names.find((name: { ticker: string }) => name.ticker === "AAPL");
    const meta = body.names.find((name: { ticker: string }) => name.ticker === "META");

    expect(aapl).toMatchObject({
      priceAsOf: "2026-10-09",
      priceVerified: true,
      vote: "BUY",
      lrCode: 2,
    });
    expect(meta).toMatchObject({
      priceAsOf: null,
      priceVerified: false,
      vote: null,
      buyCount: null,
      sellCount: null,
      holdCount: null,
      lrCode: null,
      lrDesc: null,
      macdCode: null,
      macdDesc: null,
    });
    expect(body.summary).toMatchObject({ buys: 1, sells: 0 });
    expect(body.headline).toContain("1/2 raw closes verified");
    expect(body.signalsSuppressed).toBe(false);
  });

  it("uses daily-bias rounding and removes every actionable field from an unverified name", async () => {
    mockCreateServerClient.mockReturnValue(createMockSupabase({
      bias_runs: () => ({
        data: [{
          run_id: "b-1",
          asof_date: "2026-10-09",
          names: 2,
          longs: 1,
          shorts: 1,
          headline: "2 names · 1 LONG / 1 SHORT",
          computed_at: "2026-10-09T22:00:00Z",
        }],
        error: null,
      }),
      universe_members: () => ({ data: universe, error: null }),
      bias_names: () => ({
        data: [
          {
            symbol: "BRK",
            run_id: "b-1",
            company_name: "Berkshire",
            last_px: 1000,
            bias: "LONG",
            confidence: "high",
            vote: "BUY",
            buy_count: 4,
            sell_count: 1,
            levels: [{ price: 990, label: "Pivot", kind: "pivot" }],
            ideas: [{ id: 1, side: "LONG", entry: 1000, target: 1010, stop: 990 }],
            scenarios: [{ dir: "up", text: "Reclaim" }],
            rationale: "BUY rationale",
          },
          {
            symbol: "BAD",
            run_id: "b-1",
            company_name: "Mismatch",
            last_px: 50,
            bias: "SHORT",
            confidence: "high",
            vote: "SELL",
            buy_count: 1,
            sell_count: 4,
            levels: [{ price: 49, label: "Pivot", kind: "pivot" }],
            ideas: [{ id: 1, side: "SHORT", entry: 50, target: 45, stop: 55 }],
            scenarios: [{ dir: "down", text: "Break" }],
            rationale: "SELL rationale",
          },
        ],
        error: null,
      }),
      prices_daily: () => ({
        data: [
          { symbol: "BRK", date: "2026-10-09", close: 1000.049 },
          { symbol: "BAD", date: "2026-10-09", close: 51 },
        ],
        error: null,
      }),
    }));

    const { GET } = await import("../bias/route");
    const body = await (await GET()).json();
    const brk = body.names.find((name: { ticker: string }) => name.ticker === "BRK");
    const bad = body.names.find((name: { ticker: string }) => name.ticker === "BAD");

    expect(brk).toMatchObject({
      priceAsOf: "2026-10-09",
      priceVerified: true,
      bias: "LONG",
    });
    expect(bad).toMatchObject({
      priceAsOf: null,
      priceVerified: false,
      bias: null,
      confidence: null,
      vote: null,
      buyCount: null,
      sellCount: null,
      levels: [],
      ideas: [],
      scenarios: [],
      rationale: null,
    });
    expect(body.summary).toMatchObject({ longs: 1, shorts: 0 });
    expect(body.headline).toContain("1/2 raw closes verified");
  });
});
