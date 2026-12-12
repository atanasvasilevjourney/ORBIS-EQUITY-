import { describe, expect, it } from "vitest";
import {
  enrichLoopBookWithPrices,
  latestCloseBySymbol,
  loopStrategyGate,
  tradingStaleDays,
} from "@/lib/loopBookMtm";

describe("loopBookMtm", () => {
  it("rejects a zero or malformed mark instead of overwriting a valid close", () => {
    const map = latestCloseBySymbol([
      { symbol: "MSFT", date: "2026-12-09", close: 97 },
      { symbol: "MSFT", date: "2026-12-10", close: 0 },
      { symbol: "MSFT", date: "2026-12-11", close: 100 },
      { symbol: "MSFT", date: "unknown", close: 123 },
    ], "2026-12-10");
    expect(map.get("MSFT")).toEqual({ date: "2026-12-09", close: 97 });
  });
  it("picks the newest bar per symbol", () => {
    const map = latestCloseBySymbol([
      { symbol: "AAPL", date: "2026-10-01", close: 100 },
      { symbol: "AAPL", date: "2026-10-10", close: 110 },
    ], "2026-10-11");
    expect(map.get("AAPL")).toEqual({ close: 110, date: "2026-10-10" });
  });

  it("marks book to market and recomputes P&L", () => {
    const { rows } = enrichLoopBookWithPrices(
      [
        {
          ticker: "CRWD",
          shares: 100,
          entry: 248.08,
          last: 248.08,
          openedAt: "2026-09-28",
          unrealizedPnlUsd: 0,
          daysHeld: 0,
        },
      ],
      [{ symbol: "CRWD", date: "2026-10-10", close: 260 }],
      "2026-10-12"
    );
    expect(rows[0].last).toBe(260);
    expect(rows[0].unrealizedPnlUsd).toBeCloseTo(1192, 0);
    expect(rows[0].daysHeld).toBe(12);
    expect(rows[0].priceAsOfDate).toBe("2026-10-10");
  });

  it("computes stale calendar gap", () => {
    expect(tradingStaleDays("2026-10-10", "2026-10-12")).toBe(2);
  });

  it("keeps price dates unknown when no symbol has a market bar", () => {
    const result = enrichLoopBookWithPrices(
      [
        {
          ticker: "MISSING",
          shares: 10,
          entry: 50,
          last: 52,
          openedAt: "2026-10-01",
          unrealizedPnlUsd: 20,
          daysHeld: 2,
        },
      ],
      [],
      "2026-10-12"
    );

    expect(result.priceAsOfDate).toBeNull();
    expect(result.rows[0].priceAsOfDate).toBeNull();
  });

  it("gates strategy batches on their own NYSE dates", () => {
    const now = new Date("2026-12-12T02:00:00Z");
    expect(loopStrategyGate("2026-12-16", "2026-12-11", now).suppressed).toBe(true);
    expect(loopStrategyGate("invalid", "2026-12-11", now).suppressed).toBe(true);

    expect(loopStrategyGate("2026-12-11", "2026-12-11", now)).toEqual({
      suppressed: false,
      reason: null,
    });
    expect(loopStrategyGate("2026-11-01", "2026-11-02", now)).toMatchObject({
      suppressed: true,
      reason: expect.stringMatching(/stale/i),
    });
    expect(loopStrategyGate("2026-12-11", "2026-12-12", now)).toMatchObject({
      suppressed: true,
      reason: expect.stringMatching(/not known until/i),
    });
    expect(loopStrategyGate(null, null, now)).toMatchObject({
      suppressed: true,
      reason: expect.stringMatching(/unknown/i),
    });
  });
});
