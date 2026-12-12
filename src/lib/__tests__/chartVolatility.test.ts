import { describe, expect, it } from "vitest";
import { computeVolatilityStudy, wilderAtrSeries } from "@/lib/chartVolatility";

function candles(n: number) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const close = 100 + i * 0.1;
    out.push({ high: close + 1.5, low: close - 1.2, close });
  }
  return out;
}

describe("chartVolatility", () => {
  it("warms up ATR before emitting values", () => {
    const c = candles(30);
    const atr = wilderAtrSeries(
      c.map((x) => x.high),
      c.map((x) => x.low),
      c.map((x) => x.close),
      14
    );
    expect(atr.slice(0, 14).every((v) => v == null)).toBe(true);
    expect(atr[14]).not.toBeNull();
    expect(atr[29]).toBeGreaterThan(0);
  });

  it("returns aligned MACD arrays when enough history exists", () => {
    const study = computeVolatilityStudy(candles(120));
    expect(study).not.toBeNull();
    expect(study!.atrPct.length).toBe(120);
    expect(study!.macdHist.some((v) => v != null)).toBe(true);
    expect(study!.atrPctSma20.at(-1)).not.toBeNull();
  });
});