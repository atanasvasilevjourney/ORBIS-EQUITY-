import { describe, expect, it } from "vitest";
import {
  classifyEma200State,
  weeklyContextFromRow,
  type Ema200FeatureRow,
} from "@/lib/ema200Watchlist";

const watchBase: Ema200FeatureRow = {
  symbol: "AMZN",
  close: 250,
  ema200: 248,
  dist_atr: 0.4,
  ribbon_dist_atr: 0.35,
  days_above: 22,
  above60: 0.95,
  ema200_slope: 0.002,
  confirm_reversal: false,
  weekly_above: true,
};

describe("classifyEma200State", () => {
  it("accepts WATCH", () => {
    expect(classifyEma200State(watchBase)).toBe("WATCH");
  });

  it("accepts CONFIRMED when quality bundle + reversal", () => {
    expect(
      classifyEma200State({
        ...watchBase,
        confirm_reversal: true,
        confirm_quality: true,
      })
    ).toBe("CONFIRMED");
  });

  it("rejects CONFIRMED reversal without quality bundle", () => {
    expect(classifyEma200State({ ...watchBase, confirm_reversal: true, confirm_quality: false })).toBe(
      "WATCH"
    );
  });

  it("accepts MA 2026-09-30 ribbon retrace (reference bar)", () => {
    expect(
      classifyEma200State({
        symbol: "MA",
        close: 550.64,
        ema200: 539.57,
        ema200_high: 544.57,
        dist_atr: 1.231,
        ribbon_dist_atr: 0.67,
        days_above: 58,
        above60: 0.97,
        ema200_slope: 0.011556,
      })
    ).toBe("WATCH");
  });

  it("rejects MA 2026-09-29 extended above ribbon", () => {
    expect(
      classifyEma200State({
        symbol: "MA",
        close: 562.73,
        ema200: 539.46,
        dist_atr: 2.733,
        ribbon_dist_atr: 2.15,
        days_above: 57,
        above60: 0.95,
        ema200_slope: 0.01224,
      })
    ).toBeNull();
  });

  it("rejects without trend context (above60)", () => {
    expect(classifyEma200State({ ...watchBase, above60: 0.5 })).toBeNull();
  });

  it("accepts Postgres numeric strings", () => {
    expect(
      classifyEma200State({
        ...watchBase,
        close: "250",
        ema200: "248",
        dist_atr: "0.40",
        ribbon_dist_atr: "0.35",
        days_above: "22",
        above60: "0.95",
        ema200_slope: "0.002",
      })
    ).toBe("WATCH");
  });

  it("maps weekly context badge", () => {
    expect(weeklyContextFromRow({ ...watchBase, weekly_above: true })).toBe("ABOVE");
    expect(weeklyContextFromRow({ ...watchBase, weekly_above: false })).toBe("BELOW");
  });
});