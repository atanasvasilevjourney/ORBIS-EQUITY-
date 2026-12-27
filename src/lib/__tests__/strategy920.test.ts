import { describe, expect, it } from "vitest";
import { scanStrategy920, STRATEGY_920_DEFAULTS } from "@/lib/strategy920";
import type { YahooIntradayBar as Bar } from "@/lib/yahooIntraday";

/** Build a synthetic RTH session on a fixed ET calendar day (unix base). */
function rthSession(
  specs: Array<{ o: number; h: number; l: number; c: number }>,
  day = "2026-06-02"
): Bar[] {
  const base = Math.floor(Date.parse(`${day}T13:30:00Z`) / 1000);
  const step = 120;
  return specs.map((s, i) => ({
    time: base + i * step,
    open: s.o,
    high: s.h,
    low: s.l,
    close: s.c,
    volume: 10_000,
  }));
}

function warmupBars(n: number, start = 100): Bar[] {
  const out: Bar[] = [];
  let px = start;
  const t0 = Math.floor(Date.parse("2026-06-01T13:30:00Z") / 1000);
  for (let i = 0; i < n; i++) {
    px += 0.02;
    out.push({
      time: t0 + i * 120,
      open: px,
      high: px + 0.05,
      low: px - 0.03,
      close: px,
      volume: 5000,
    });
  }
  return out;
}

describe("strategy920", () => {
  it("detects a bullish pullback to the 20 EMA after a steady rise", () => {
    const trend: Array<{ o: number; h: number; l: number; c: number }> = [];
    let px = 100;
    for (let i = 0; i < 14; i++) {
      const c = px + 0.35;
      trend.push({ o: px, h: c + 0.08, l: px - 0.02, c });
      px = c;
    }
    const peak = px;
    trend.push({ o: peak, h: peak + 0.05, l: peak - 0.55, c: peak - 0.4 });
    // Tag the rising 20 EMA, then stabilize slightly above it (continuation entry zone)
    trend.push({ o: peak - 0.4, h: peak - 0.12, l: peak - 2.2, c: peak - 1.55 });

    const candles = [...warmupBars(40, 98), ...rthSession(trend)];
    const hit = scanStrategy920(candles, 2, {
      ...STRATEGY_920_DEFAULTS,
      minTrendBars: 6,
      minAdvancePct: 0.2,
    });
    expect(hit).not.toBeNull();
    expect(hit!.side).toBe("long");
    expect(["at_20", "bounce", "approach"]).toContain(hit!.phase);
    expect(hit!.advancePct).toBeGreaterThan(0.2);
  });

  it("returns null when price chops without a trend", () => {
    const chop = Array.from({ length: 16 }, (_, i) => {
      const wobble = (i % 2 === 0 ? 1 : -1) * 0.4;
      const c = 50 + wobble;
      return { o: c, h: c + 0.2, l: c - 0.2, c };
    });
    const hit = scanStrategy920([...warmupBars(30), ...rthSession(chop)], 2);
    expect(hit).toBeNull();
  });
});