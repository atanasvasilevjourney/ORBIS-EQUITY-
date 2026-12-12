import { describe, expect, it } from "vitest";
import { verifyResearchPrices } from "@/lib/researchPriceCheck";

type PriceRow = { symbol: string; date: string; close: number | null };

function priceClient(rows: PriceRow[]) {
  const calls: Array<{
    symbols: string[];
    gte: string | null;
    lte: string | null;
  }> = [];
  return {
    calls,
    client: {
      from: (table: string) => {
        expect(table).toBe("prices_daily");
        const filters = { symbols: [] as string[], gte: null as string | null, lte: null as string | null };
        calls.push(filters);
        const chain: Record<string, unknown> = {};
        chain.select = () => chain;
        chain.in = (_column: string, values: string[]) => {
          filters.symbols = values;
          return chain;
        };
        chain.gte = (_column: string, value: string) => {
          filters.gte = value;
          return chain;
        };
        chain.lte = (_column: string, value: string) => {
          filters.lte = value;
          return chain;
        };
        chain.order = () => chain;
        chain.range = () => Promise.resolve({ data: rows, error: null });
        return chain;
      },
    },
  };
}

describe("verifyResearchPrices", () => {
  const mondayMorning = new Date("2026-10-12T14:00:00Z");

  it("uses only the latest raw close in the two expected sessions and matches within half a cent", async () => {
    const mock = priceClient([
      { symbol: "AAPL", date: "2026-10-08", close: 99 },
      { symbol: "AAPL", date: "2026-10-09", close: 100.004 },
      { symbol: "AAPL", date: "2026-10-12", close: 100 },
      { symbol: "MSFT", date: "2026-10-09", close: 200.006 },
      { symbol: "OLD", date: "2026-10-07", close: 50 },
    ]);

    const checks = await verifyResearchPrices(
      mock.client as never,
      [
        { symbol: "AAPL", last: 100 },
        { symbol: "MSFT", last: 200 },
        { symbol: "OLD", last: 50 },
        { symbol: "NONE", last: 10 },
      ],
      { runAsOfDate: "2026-10-12", now: mondayMorning },
    );

    expect(checks.get("AAPL")).toEqual({ priceAsOf: "2026-10-09", priceVerified: true });
    expect(checks.get("MSFT")).toEqual({ priceAsOf: null, priceVerified: false });
    expect(checks.get("OLD")).toEqual({ priceAsOf: null, priceVerified: false });
    expect(checks.get("NONE")).toEqual({ priceAsOf: null, priceVerified: false });
    expect(mock.calls).toEqual([{
      symbols: ["AAPL", "MSFT", "OLD", "NONE"],
      gte: "2026-10-08",
      lte: "2026-10-09",
    }]);
  });

  it("caps rows at the run date and chunks symbol queries", async () => {
    const symbols = Array.from({ length: 201 }, (_, index) => `S${index}`);
    const mock = priceClient([
      { symbol: "S0", date: "2026-10-09", close: 10 },
      { symbol: "S0", date: "2026-10-08", close: 10 },
    ]);

    const checks = await verifyResearchPrices(
      mock.client as never,
      symbols.map((symbol) => ({ symbol, last: 10 })),
      { runAsOfDate: "2026-10-08", now: mondayMorning },
    );

    expect(mock.calls).toHaveLength(2);
    expect(mock.calls[0].symbols).toHaveLength(200);
    expect(mock.calls[1].symbols).toHaveLength(1);
    expect(mock.calls.every((call) => call.gte === "2026-10-08" && call.lte === "2026-10-08")).toBe(true);
    expect(checks.get("S0")).toEqual({ priceAsOf: "2026-10-08", priceVerified: true });
  });

  it("allows only daily-bias tenth rounding above 1000", async () => {
    const mock = priceClient([
      { symbol: "BIAS", date: "2026-10-09", close: 1000.049 },
      { symbol: "RAW", date: "2026-10-09", close: 1000.049 },
      { symbol: "TOO_FAR", date: "2026-10-09", close: 1000.051 },
    ]);

    const checks = await verifyResearchPrices(
      mock.client as never,
      [
        { symbol: "BIAS", last: 1000, rounding: "daily-bias" },
        { symbol: "RAW", last: 1000 },
        { symbol: "TOO_FAR", last: 1000, rounding: "daily-bias" },
      ],
      { runAsOfDate: "2026-10-09", now: mondayMorning },
    );

    expect(checks.get("BIAS")?.priceVerified).toBe(true);
    expect(checks.get("RAW")?.priceVerified).toBe(false);
    expect(checks.get("TOO_FAR")?.priceVerified).toBe(false);
  });

  it("fails closed without querying when the run predates the verification window", async () => {
    const mock = priceClient([]);
    const checks = await verifyResearchPrices(
      mock.client as never,
      [{ symbol: "AAPL", last: 100 }],
      { runAsOfDate: "2026-10-07", now: mondayMorning },
    );

    expect(mock.calls).toEqual([]);
    expect(checks.get("AAPL")).toEqual({ priceAsOf: null, priceVerified: false });
  });
});
