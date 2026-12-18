import { describe, expect, it } from "vitest";
import { classPosture, classWeights, simulateClassBook } from "@/lib/classRotation";
import type { PriceBar } from "@/lib/trendDiagnostics";

describe("class rotation weights", () => {
  it("gives one trending class the gross budget", () => {
    expect(classWeights({ equities: "trend", gold: "cash", bonds: "base" })).toEqual({ equities: 0.9 });
  });

  it("cuts a fading class in half when it is the only live sleeve", () => {
    const weights = classWeights({ equities: "fading" });
    expect(weights.equities).toBeCloseTo(0.45);
  });

  it("splits two trends and stays under the class cap", () => {
    const weights = classWeights({ equities: "trend", gold: "trend" });
    expect(weights.equities).toBeCloseTo(0.45);
    expect(weights.gold).toBeCloseTo(0.45);
  });

  it("holds cash when nothing is trending or fading", () => {
    expect(classWeights({ equities: "cash", gold: "warming", bonds: "base" })).toEqual({});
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
});
