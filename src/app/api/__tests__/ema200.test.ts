import { describe, expect, it, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createMockSupabase } from "./helpers/mockSupabase";

const mockCreateServerClient = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createServerClient: () => mockCreateServerClient(),
}));

describe("GET /api/ema200", () => {
  beforeEach(() => {
    vi.resetModules();
    mockCreateServerClient.mockReset();
  });

  it("returns watchlist rows for retrace setup", async () => {
    mockCreateServerClient.mockReturnValue(
      createMockSupabase({
        ema200_features: () => ({
          data: [
            {
              symbol: "AMZN",
              bar_date: "2026-10-10",
              close: 250,
              ema200: 248,
              ema200_high: 249,
              dist_atr: 0.35,
              ribbon_dist_atr: 0.35,
              days_above: 24,
              above60: 0.92,
              confirm_reversal: false,
              weekly_above: true,
              ema200_slope: 0.001,
              rvol: 1.1,
              regime: "bull",
            },
          ],
          error: null,
        }),
        universe_members: () => ({
          data: [
            {
              symbol: "AMZN",
              company_name: "Amazon",
              sector: "Retail",
              country: "US",
            },
          ],
          error: null,
        }),
        fundamentals_snapshot: () => ({ data: [], error: null }),
        ema200_universe: () => ({
          data: [{ symbol: "AMZN", index_tag: "sp500", asset_class: "equity" }],
          error: null,
        }),
      })
    );

    const { GET } = await import("../ema200/route");
    const res = await GET(new NextRequest("http://localhost/api/ema200"));
    const body = await res.json();
    expect(body.mode).toBe("watchlist_only");
    expect(body.watch).toHaveLength(1);
    expect(body.watch[0].symbol).toBe("AMZN");
    expect(body.watch[0].state).toBe("WATCH");
    expect(body.watch[0].weeklyContext).toBe("ABOVE");
    expect(body.watch[0].distUsd).toBeDefined();
  });

  it("keeps a name from the prior session and accepts numeric strings", async () => {
    const row = (symbol: string, bar_date: string) => ({
      symbol,
      bar_date,
      close: "250",
      ema200: "248",
      ema200_high: "249",
      dist_atr: "0.35",
      ribbon_dist_atr: "0.35",
      days_above: "24",
      above60: "0.92",
      confirm_reversal: false,
      weekly_above: true,
      ema200_slope: "0.001",
      rvol: "1.1",
      regime: "bull",
    });
    mockCreateServerClient.mockReturnValue(
      createMockSupabase({
        ema200_features: () => ({
          data: [row("AMZN", "2026-10-10"), row("MSFT", "2026-10-09")],
          error: null,
        }),
        universe_members: () => ({ data: [], error: null }),
        fundamentals_snapshot: () => ({ data: [], error: null }),
        ema200_universe: () => ({
          data: [
            { symbol: "AMZN", index_tag: "sp500", asset_class: "equity" },
            { symbol: "MSFT", index_tag: "sp500", asset_class: "equity" },
          ],
          error: null,
        }),
      })
    );

    const { GET } = await import("../ema200/route");
    const res = await GET(new NextRequest("http://localhost/api/ema200"));
    const body = await res.json();
    expect(body.asOfDate).toBe("2026-10-10");
    expect(body.watch.map((r: { symbol: string }) => r.symbol).sort()).toEqual(["AMZN", "MSFT"]);
    expect(body.watch[0].close).toBe(250);
  });
});
