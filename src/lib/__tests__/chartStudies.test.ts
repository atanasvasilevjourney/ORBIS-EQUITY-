import { describe, expect, it } from "vitest";
import { bollingerSeries, rsiSeries } from "@/lib/chartStudies";

describe("chart studies", () => {
  it("computes RSI after the warmup window", () => {
    const closes = Array.from({ length: 30 }, (_, i) => 100 + (i % 2 === 0 ? 1 : -0.4) * (i + 1));
    const rsi = rsiSeries(closes, 14);
    expect(rsi[13]).toBeNull();
    expect(rsi[14]).toBeGreaterThan(0);
    expect(rsi[14]).toBeLessThanOrEqual(100);
    expect(rsi.at(-1)).toBeGreaterThan(0);
  });

  it("places Bollinger bands around the mean", () => {
    const closes = Array.from({ length: 25 }, (_, i) => 50 + i);
    const bands = bollingerSeries(closes, 20, 2);
    expect(bands.mid[18]).toBeNull();
    expect(bands.upper[19]).toBeGreaterThan(bands.mid[19]!);
    expect(bands.lower[19]).toBeLessThan(bands.mid[19]!);
  });
});