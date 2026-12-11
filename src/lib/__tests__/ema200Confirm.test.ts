import { describe, expect, it } from "vitest";
import { isReversalCandleAtEma } from "@/lib/ema200Confirm";

describe("isReversalCandleAtEma", () => {
  it("detects bullish engulf at EMA", () => {
    const prev = { date: "2024-01-02", open: 101, high: 102, low: 98, close: 99 };
    const bar = { date: "2024-01-03", open: 98.5, high: 102, low: 97, close: 101 };
    expect(isReversalCandleAtEma(bar, prev, 100, 2)).toBe(true);
  });
});