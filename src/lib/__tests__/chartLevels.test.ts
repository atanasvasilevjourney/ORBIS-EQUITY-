import { describe, expect, it } from "vitest";
import {
  classicPivots,
  drawingLevels,
  mergeChartLevels,
  structureLevelsFromCandles,
  swingHighLow,
} from "@/lib/chartLevels";

describe("chartLevels", () => {
  it("computes floor pivots from H L C", () => {
    const p = classicPivots(110, 100, 105);
    expect(p.pp).toBeCloseTo(105);
    expect(p.r1).toBeCloseTo(110);
    expect(p.s1).toBeCloseTo(100);
    expect(p.r2).toBeCloseTo(115);
    expect(p.s2).toBeCloseTo(95);
  });

  it("finds the latest swing high and low", () => {
    const highs = Array.from({ length: 30 }, (_, i) => 100 + (i === 18 ? 20 : 0));
    const lows = Array.from({ length: 30 }, (_, i) => 90 - (i === 10 ? 15 : 0));
    const s = swingHighLow(highs, lows, 2, 40);
    expect(s.high).toBe(120);
    expect(s.low).toBe(75);
  });

  it("builds PP and swing overlays from candles", () => {
    const candles = Array.from({ length: 40 }, (_, i) => ({
      time: `2024-02-${String((i % 28) + 1).padStart(2, "0")}`,
      open: 100,
      high: i === 20 ? 130 : 105,
      low: i === 12 ? 80 : 95,
      close: 100,
      volume: 1_000_000,
    }));
    const { pivots, swings } = structureLevelsFromCandles(candles);
    expect(pivots.map((p) => p.title)).toEqual(["R2", "R1", "PP", "S1", "S2"]);
    expect(swings.some((s) => s.title.startsWith("swing H"))).toBe(true);
    expect(swings.some((s) => s.title.startsWith("swing L"))).toBe(true);
  });

  it("keeps confluence on the existing pivot instead of dropping the swing", () => {
    const merged = mergeChartLevels(
      [{ price: 100, title: "S1", color: "red", dashed: true }],
      [{ price: 100.2, title: "swing L · cluster", color: "orange", dashed: false }],
      100
    );
    expect(merged).toHaveLength(1);
    expect(merged[0].title).toBe("S1 · cluster");
  });

  it("keeps idea and pattern drawings when stripping auto indicator levels", () => {
    const kept = drawingLevels([
      { price: 100, title: "PP", color: "blue" },
      { price: 101, title: "Pivot", color: "gray" },
      { price: 102, title: "SMA 20", color: "gray" },
      { price: 90, title: "idea 1 LONG @ 90", color: "orange" },
      { price: 95, title: "triangle support", color: "green" },
      { price: 110, title: "Prior high", color: "gray" },
    ]);
    expect(kept.map((l) => l.title)).toEqual(["idea 1 LONG @ 90", "triangle support", "Prior high"]);
  });
});
