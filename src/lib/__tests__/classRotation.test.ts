import { describe, expect, it } from "vitest";
import {
  CLASS_BTC_CAP,
  CLASS_SINGLE_CAP,
  classPosture,
  classWeights,
  classWeightsEqualSlots,
  simulateClassBook,
} from "@/lib/classRotation";
import type { PriceBar } from "@/lib/trendDiagnostics";

describe("class rotation weights", () => {
  it("caps a lone trending class at the single-class ceiling", () => {
    expect(classWeights({ equities: "trend", gold: "cash", bonds: "base" }, { equities: 12 })).toEqual({
      equities: CLASS_SINGLE_CAP,
    });
  });

  it("caps BTC lower than other classes when it dominates", () => {
    const weights = classWeights(
      { equities: "trend", crypto: "trend" },
      { equities: 8, crypto: 20 },
    );
    expect(weights.crypto ?? 0).toBeLessThanOrEqual(CLASS_BTC_CAP + 1e-6);
  });

  it("weights two trends by EWMAC strength", () => {
    const weights = classWeights({ equities: "trend", gold: "trend" }, { equities: 20, gold: 10 });
    expect(weights.equities).toBeCloseTo(0.5, 5);
    expect(weights.gold).toBeCloseTo(0.4, 5);
  });

  it("cuts a fading class in half when it is the only live sleeve", () => {
    const weights = classWeights({ equities: "fading" }, { equities: 10 });
    expect(weights.equities).toBeCloseTo(0.45);
  });

  it("lets aggressive equal slots use the gross budget on one trend", () => {
    expect(classWeightsEqualSlots({ equities: "trend", gold: "cash" })).toEqual({ equities: 0.9 });
  });

  it("holds cash when nothing is trending or fading", () => {
    expect(classWeights({ equities: "cash", gold: "warming", bonds: "base" }, {})).toEqual({});
  });

  it("labels the diagnostic the same way as the research book", () => {
    expect(classPosture(12, 4)).toBe("trend");
    expect(classPosture(8, -3)).toBe("fading");
    expect(classPosture(-9, -4)).toBe("cash");
    expect(classPosture(1, -4)).toBe("cash");
    expect(classPosture(1, 3)).toBe("base");
    expect(classPosture(null, 1)).toBe("warming");
  });
});

describe("class book simulation", () => {
  it("stays in cash until every class has a forecast", () => {
    const bars = (close: number): PriceBar[] =>
      close === 0
        ? []
        : Array.from({ length: 30 }, (_, i) => {
            const px = 100 + i;
            const date = new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10);
            return { date, open: px, high: px, low: px, close: px };
          });
    const book = simulateClassBook({
      SPY: bars(1),
      TLT: bars(1),
      GLD: bars(1),
      DBC: bars(1),
      UUP: bars(1),
      "BTC-USD": bars(1),
    });
    expect(book.equity).toBe(100_000);
    expect(book.closedTrades).toBe(0);
    expect(book.holdings.every((row) => row.weight === 0)).toBe(true);
  });

  it("keeps other sleeves when one symbol is missing", () => {
    const bars: PriceBar[] = Array.from({ length: 400 }, (_, i) => {
      const px = 100 + i * 0.05;
      const date = new Date(Date.UTC(2018, 0, 2 + i)).toISOString().slice(0, 10);
      return { date, open: px, high: px, low: px, close: px };
    });
    const book = simulateClassBook({ SPY: bars, TLT: bars, GLD: bars, DBC: bars, UUP: bars });
    expect(book.missingSymbols).toContain("BTC-USD");
    expect(book.equity).toBeGreaterThan(0);
  });
});