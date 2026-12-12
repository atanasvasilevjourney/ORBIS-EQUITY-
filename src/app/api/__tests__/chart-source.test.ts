import { expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createMockSupabase } from "./helpers/mockSupabase";
import { GET } from "../chart/[ticker]/route";

const quote = { open: 100, high: 103, low: 98, close: 101, volume: 150 };
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: () => createMockSupabase({
    prices_daily: () => ({ data: ["2026-12-11", "2026-12-10"].map(date => ({ date, ...quote })), error: null }),
  }),
}));
vi.mock("@/lib/yahooDaily", () => ({
  fetchYahooDaily: async () => ["2026-12-07", "2026-12-08", "2026-12-09"].map(date => ({ ...quote, date })),
}));
vi.mock("@/lib/yahooCache", () => ({
  cachedYahooJson: async () => ({ chart: { result: [{
    timestamp: Array.from({ length: 20 }, (_, i) => 1796999400 + i * 300),
    indicators: { quote: [{
      open: Array(20).fill(101), high: Array(20).fill(103), low: Array(20).fill(100),
      close: [null, ...Array(19).fill(102)],
    }] },
  }] } }),
}));

it("does not turn nulls into zero-price 5m bars or replace newer daily data with older history", async () => {
  const res = await GET(new NextRequest("http://localhost/api/chart/MSFT?interval=5m"), { params: { ticker: "MSFT" } });
  const data = await res.json();
  expect(data.fallbackFrom5m).toBe(true);
  expect(data.source).toBe("prices_daily");
  expect(data.candles.at(-1).time).toBe("2026-12-11");
});
