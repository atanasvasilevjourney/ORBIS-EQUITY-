import { describe, expect, it } from "vitest";
import { skewMetricsFromNames } from "@/lib/skewDeskSummary";

describe("skewMetricsFromNames", () => {
  it("picks the richest weekend ratio by absolute value", () => {
    const metrics = skewMetricsFromNames([
      { symbol: "AAPL", atm_iv: 0.2, weekend_ratio: 0.01 },
      { symbol: "TSLA", atm_iv: 0.4, weekend_ratio: -0.05 },
    ]);
    expect(metrics.avgAtmIv).toBeCloseTo(0.3);
    expect(metrics.weekendRichest).toBe("TSLA");
  });
});