import { describe, expect, it } from "vitest";
import { buildEarningsNewsSummary } from "@/lib/earningsNewsSummary";

describe("buildEarningsNewsSummary", () => {
  it("matches reported/upcoming and beat/miss counts", () => {
    const summary = buildEarningsNewsSummary(
      [
        { confirmed: true, surprisePct: 2 },
        { confirmed: true, surprisePct: -1 },
        { confirmed: false, surprisePct: null },
      ],
      4
    );
    expect(summary).toEqual({
      totalEarnings: 3,
      reported: 2,
      upcoming: 1,
      beats: 1,
      misses: 1,
      avgSurprise: 0.5,
      totalNews: 4,
    });
  });
});