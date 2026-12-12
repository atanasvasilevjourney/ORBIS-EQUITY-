import { describe, expect, it } from "vitest";
import { chartWarning, validSeries, selectSession } from "@/lib/chartIntegrity";

const bar = { time: "2026-12-10", open: 100, high: 102, low: 98, close: 101 };
const daily = { ticker: "MSFT", interval: "1d", candles: [bar, { ...bar, time: "2026-12-11" }] };
const intraday = {
  ...daily, interval: "5m",
  candles: [0, 300].map(t => ({ ...bar, time: Date.parse("2026-12-11T14:30Z") / 1000 + t })),
};

describe("chart integrity", () => {
  it("rejects wrong symbols, unordered candles, invalid prices, dates and time units", () => {
    expect(validSeries(daily, "MSFT")).toBe(true);
    expect(validSeries(intraday, "MSFT")).toBe(true);
    expect(validSeries(daily, "META")).toBe(false);
    for (const changes of [{ time: "2026-12-11" }, { time: "2026-02-30" }, { low: 0 }, { close: 103 }, { open: NaN }]) {
      expect(validSeries({ ...daily, candles: [{ ...bar, ...changes }, daily.candles[1]] }, "MSFT")).toBe(false);
    }
    expect(validSeries({ ...daily, interval: "5m" }, "MSFT")).toBe(false);
  });

  it("labels daily fallback and suppresses ORB levels outside their intraday session", () => {
    expect(chartWarning(daily, "5m", null, "2026-12-11")).toMatch(/daily/i);
    expect(chartWarning(daily, "1d", null, "2026-12-11")).toBeNull();
    expect(chartWarning(daily, "1d", null, "2026-12-10")).toMatch(/levels use 2026-12-10/);
    expect(chartWarning(intraday, "5m", null, "2026-12-10")).toMatch(/session/i);
    expect(chartWarning(intraday, "5m", null, "2026-12-11")).toBeNull();
  });

  it("preserves the bias 8% guard at the boundary", () => {
    expect(chartWarning(intraday, "5m", 100)).toBeNull();
    expect(chartWarning(intraday, "5m", 90)).toMatch(/price/i);
    expect(chartWarning({ ...intraday, candles: [{ ...bar, close: 108 }] }, "5m", 100)).toMatch(/price/i);
  });

  it("isolates a prior ORB session without shifting either VWAP series", () => {
    const series = {
      ...intraday,
      candles: [-86400, 0, 86400].flatMap(delta => intraday.candles.map(c => ({ ...c, time: c.time + delta }))),
      vwapSession: [1, 2, 3, 4, 5, 6], vwapAnchored: [null, 10, 20, 30, 40, 50],
    };
    const result = selectSession(series, "2026-12-11");
    expect(result.candles).toEqual(intraday.candles);
    expect(result.vwapSession).toEqual([3, 4]);
    expect(result.vwapAnchored).toEqual([20, 30]);
    expect(selectSession(series, "2026-12-01")).toBe(series);
    expect(selectSession(daily, "2026-12-11")).toBe(daily);
  });
});
