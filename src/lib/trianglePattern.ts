/**
 * Triangle pattern detection — mirrors pipeline/triangle_scanner/patterns/triangles.py
 * for live chart overlays when Supabase rows are missing.
 *
 * Accuracy gates: volume-confirmed breakouts (≥1.5× 20-bar average),
 * measured-move target (triangle height), stop inside the last opposite swing.
 */

import type { Candle, ChartLevel, ChartSegment } from "@/components/chart/TradingChart";

export type TrianglePatternType = "ascending" | "descending" | "symmetrical";
export type TriangleStatus = "forming" | "breakout_up" | "breakout_down" | "probe_up" | "probe_down";

export type TriangleGeometry = {
  window?: { from: string; to: string };
  support?: {
    from: string;
    to: string;
    price: number;
    price_start?: number;
    price_end?: number;
  };
  resistance?: {
    from: { time: string; price: number };
    to: { time: string; price: number };
  };
};

export type TriangleHit = {
  patternType: TrianglePatternType;
  status: TriangleStatus;
  score: number;
  resistancePrice: number;
  supportPrice: number;
  geometry: TriangleGeometry;
  close: number;
  volumeRatio: number | null;
  volumeConfirmed: boolean;
  target: number | null;
  stop: number | null;
  height: number | null;
  rr: number | null;
};

export type TriangleConfig = {
  lookbackBars: number;
  swingOrder: number;
  minSwingPoints: number;
  flatTolerancePct: number;
  minSlopePctPerBar: number;
  maxSlopePctPerBar: number;
  breakoutBufferPct: number;
  volumeConfirmMultiple: number;
};

export const TRIANGLE_DEFAULTS: TriangleConfig = {
  lookbackBars: 80,
  swingOrder: 3,
  minSwingPoints: 2,
  flatTolerancePct: 1.8,
  minSlopePctPerBar: 0.02,
  maxSlopePctPerBar: 2.5,
  breakoutBufferPct: 0.15,
  volumeConfirmMultiple: 1.5,
};

type Ohlc = { time: string; high: number; low: number; close: number; volume?: number };

function swingPoints(series: number[], order: number, kind: "high" | "low"): { i: number; v: number }[] {
  const out: { i: number; v: number }[] = [];
  if (series.length < order * 2 + 1) return out;
  for (let i = order; i < series.length - order; i++) {
    let winMin = Infinity;
    let winMax = -Infinity;
    for (let j = i - order; j <= i + order; j++) {
      winMin = Math.min(winMin, series[j]);
      winMax = Math.max(winMax, series[j]);
    }
    const v = series[i];
    if (kind === "high" && v === winMax && v > winMin) out.push({ i, v });
    if (kind === "low" && v === winMin && v < winMax) out.push({ i, v });
  }
  return out;
}

function flatEnough(values: number[], tolPct: number): boolean {
  if (values.length < 2) return false;
  const avg = values.reduce((a, b) => a + b, 0) / values.length;
  if (avg <= 0) return false;
  const spread = ((Math.max(...values) - Math.min(...values)) / avg) * 100;
  return spread <= tolPct;
}

function slopePctPerBar(indices: number[], values: number[]): number | null {
  if (indices.length < 2) return null;
  const n = indices.length;
  const xMean = indices.reduce((a, b) => a + b, 0) / n;
  const yMean = values.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let k = 0; k < n; k++) {
    num += (indices[k] - xMean) * (values[k] - yMean);
    den += (indices[k] - xMean) ** 2;
  }
  if (den === 0 || yMean === 0) return null;
  return (num / den / yMean) * 100;
}

function lineValue(i0: number, p0: number, i1: number, p1: number, at: number): number {
  if (i1 === i0) return p0;
  return p0 + ((p1 - p0) / (i1 - i0)) * (at - i0);
}

function volumeStats(bars: Ohlc[], lastI: number, multiple: number) {
  const last = bars[lastI]?.volume;
  const window = bars
    .slice(Math.max(0, lastI - 20), lastI)
    .map((b) => b.volume)
    .filter((v): v is number => v != null && Number.isFinite(v) && v > 0);
  if (!window.length || last == null || !Number.isFinite(last) || last <= 0) {
    return { ratio: null as number | null, confirmed: false };
  }
  const avg = window.reduce((a, b) => a + b, 0) / window.length;
  const ratio = avg > 0 ? last / avg : null;
  return { ratio, confirmed: ratio != null && ratio >= multiple };
}

function classifyBreak(
  lastClose: number,
  prevClose: number,
  resNow: number,
  resPrev: number,
  supportNow: number,
  supportPrev: number,
  buffer: number,
  volume: { ratio: number | null; confirmed: boolean }
): TriangleStatus {
  const up = lastClose > resNow + buffer && prevClose <= resPrev + buffer;
  const down = lastClose < supportNow - buffer && prevClose >= supportPrev - buffer;
  if (!up && !down) return "forming";
  if (up) return volume.confirmed ? "breakout_up" : "probe_up";
  return volume.confirmed ? "breakout_down" : "probe_down";
}

function tradePlan(
  status: TriangleStatus,
  close: number,
  resistance: number,
  support: number,
  lastSwingHigh: number,
  lastSwingLow: number
) {
  const height = Math.abs(resistance - support);
  if (!(height > 0)) return { height: null, target: null, stop: null, rr: null };
  const long = status === "breakout_up" || status === "probe_up" || close >= (resistance + support) / 2;
  const target = long ? resistance + height : support - height;
  const stop = long ? lastSwingLow : lastSwingHigh;
  const risk = Math.abs(close - stop);
  const reward = Math.abs(target - close);
  const rr = risk > 1e-9 && reward > 0 ? reward / risk : null;
  return { height, target, stop, rr };
}

function geometryFromLegs(
  dates: string[],
  lastI: number,
  support: { i0: number; p0: number; i1: number; p1: number },
  resistance: { i0: number; p0: number; i1: number; p1: number }
): TriangleGeometry {
  const last = dates.length - 1;
  const supEnd = lineValue(support.i0, support.p0, support.i1, support.p1, lastI);
  const resEnd = lineValue(resistance.i0, resistance.p0, resistance.i1, resistance.p1, lastI);
  return {
    window: { from: dates[0], to: dates[last] },
    support: {
      from: dates[support.i0],
      to: dates[lastI],
      price: supEnd,
      price_start: support.p0,
      price_end: supEnd,
    },
    resistance: {
      from: { time: dates[resistance.i0], price: resistance.p0 },
      to: { time: dates[lastI], price: resEnd },
    },
  };
}

function hit(
  patternType: TrianglePatternType,
  status: TriangleStatus,
  score: number,
  resistancePrice: number,
  supportPrice: number,
  geometry: TriangleGeometry,
  close: number,
  volume: { ratio: number | null; confirmed: boolean },
  lastSwingHigh: number,
  lastSwingLow: number
): TriangleHit {
  const plan = tradePlan(status, close, resistancePrice, supportPrice, lastSwingHigh, lastSwingLow);
  const volBoost = volume.confirmed ? 12 : 0;
  const rrPenalty = plan.rr != null && plan.rr < 1.2 ? 10 : 0;
  return {
    patternType,
    status,
    score: Math.min(100, Math.max(0, score + volBoost - rrPenalty)),
    resistancePrice,
    supportPrice,
    geometry,
    close,
    volumeRatio: volume.ratio,
    volumeConfirmed: volume.confirmed,
    target: plan.target,
    stop: plan.stop,
    height: plan.height,
    rr: plan.rr == null ? null : Math.round(plan.rr * 100) / 100,
  };
}

export function detectTriangleFromOhlc(
  bars: Ohlc[],
  pattern: TrianglePatternType,
  cfg: TriangleConfig = TRIANGLE_DEFAULTS
): TriangleHit | null {
  if (bars.length < cfg.lookbackBars) return null;
  const window = bars.slice(-cfg.lookbackBars);
  const dates = window.map((b) => b.time.slice(0, 10));
  const high = window.map((b) => b.high);
  const low = window.map((b) => b.low);
  const close = window.map((b) => b.close);
  const n = window.length;
  const lastI = n - 1;
  const lastClose = close[lastI];
  const prevClose = close[lastI - 1] ?? lastClose;
  const volume = volumeStats(window, lastI, cfg.volumeConfirmMultiple);

  const sh = swingPoints(high, cfg.swingOrder, "high");
  const sl = swingPoints(low, cfg.swingOrder, "low");
  if (sh.length < cfg.minSwingPoints || sl.length < cfg.minSwingPoints) return null;

  if (pattern === "symmetrical") {
    const highsPts = sh.slice(-cfg.minSwingPoints);
    const lowsPts = sl.slice(-cfg.minSwingPoints);
    const slopeHi = slopePctPerBar(highsPts.map((h) => h.i), highsPts.map((h) => h.v));
    const slopeLo = slopePctPerBar(lowsPts.map((l) => l.i), lowsPts.map((l) => l.v));
    if (
      slopeHi == null ||
      slopeLo == null ||
      slopeHi > -cfg.minSlopePctPerBar ||
      slopeHi < -cfg.maxSlopePctPerBar ||
      slopeLo < cfg.minSlopePctPerBar ||
      slopeLo > cfg.maxSlopePctPerBar
    ) {
      return null;
    }
    const hi0 = highsPts[0];
    const hi1 = highsPts[highsPts.length - 1];
    const lo0 = lowsPts[0];
    const lo1 = lowsPts[lowsPts.length - 1];
    const resistanceNow = lineValue(hi0.i, hi0.v, hi1.i, hi1.v, lastI);
    const resistancePrev = lineValue(hi0.i, hi0.v, hi1.i, hi1.v, lastI - 1);
    const supportNow = lineValue(lo0.i, lo0.v, lo1.i, lo1.v, lastI);
    const supportPrev = lineValue(lo0.i, lo0.v, lo1.i, lo1.v, lastI - 1);
    if (!(resistanceNow > supportNow)) return null;
    const buffer = resistanceNow * (cfg.breakoutBufferPct / 100);
    const status = classifyBreak(
      lastClose,
      prevClose,
      resistanceNow,
      resistancePrev,
      supportNow,
      supportPrev,
      buffer,
      volume
    );
    const score = Math.min(100, 42 + Math.abs(slopeHi) * 6 + slopeLo * 6 + highsPts.length * 4);
    const geom = geometryFromLegs(
      dates,
      lastI,
      { i0: lo0.i, p0: lo0.v, i1: lo1.i, p1: lo1.v },
      { i0: hi0.i, p0: hi0.v, i1: hi1.i, p1: hi1.v }
    );
    return hit(
      "symmetrical",
      status,
      score,
      resistanceNow,
      supportNow,
      geom,
      lastClose,
      volume,
      hi1.v,
      lo1.v
    );
  }

  if (pattern === "ascending") {
    const maxHi = Math.max(...sh.map((h) => h.v));
    const tolFrac = cfg.flatTolerancePct / 100;
    const highs = sh.filter((h) => h.v >= maxHi * (1 - tolFrac));
    if (highs.length < cfg.minSwingPoints) return null;
    const hiPts = highs.slice(-cfg.minSwingPoints);
    if (!flatEnough(hiPts.map((h) => h.v), cfg.flatTolerancePct)) return null;
    const loMin = Math.min(...low);
    const loMax = Math.max(...low);
    const loSpan = loMax - loMin;
    const loCut = loSpan > 0 ? loMin + loSpan * 0.35 : loMin;
    const sigLows = sl.filter((l) => l.v >= loCut);
    if (sigLows.length < cfg.minSwingPoints) return null;
    const slope = slopePctPerBar(sigLows.map((l) => l.i), sigLows.map((l) => l.v));
    if (slope == null || slope < cfg.minSlopePctPerBar || slope > cfg.maxSlopePctPerBar) return null;
    const lows = sigLows.slice(-cfg.minSwingPoints);
    const lo0 = lows[0];
    const lo1 = lows[lows.length - 1];
    const hi0 = hiPts[0];
    const hi1 = hiPts[hiPts.length - 1];
    const resistance = hiPts.reduce((a, h) => a + h.v, 0) / hiPts.length;
    const supportNow = lineValue(lo0.i, lo0.v, lo1.i, lo1.v, lastI);
    const supportPrev = lineValue(lo0.i, lo0.v, lo1.i, lo1.v, lastI - 1);
    const buffer = resistance * (cfg.breakoutBufferPct / 100);
    const status = classifyBreak(
      lastClose,
      prevClose,
      resistance,
      resistance,
      supportNow,
      supportPrev,
      buffer,
      volume
    );
    const score = Math.min(100, 40 + slope * 8 + hiPts.length * 5);
    const geom = geometryFromLegs(
      dates,
      lastI,
      { i0: lo0.i, p0: lo0.v, i1: lo1.i, p1: lo1.v },
      { i0: hi0.i, p0: resistance, i1: hi1.i, p1: resistance }
    );
    return hit(
      "ascending",
      status,
      score,
      resistance,
      supportNow,
      geom,
      lastClose,
      volume,
      hi1.v,
      lo1.v
    );
  }

  const minLo = Math.min(...sl.map((l) => l.v));
  const tolFrac = cfg.flatTolerancePct / 100;
  const lowsFiltered = sl.filter((l) => l.v <= minLo * (1 + tolFrac));
  if (lowsFiltered.length < cfg.minSwingPoints) return null;
  const lowsPts = lowsFiltered.slice(-cfg.minSwingPoints);
  if (!flatEnough(lowsPts.map((l) => l.v), cfg.flatTolerancePct)) return null;
  const hiMax = Math.max(...high);
  const hiMin = Math.min(...high);
  const hiSpan = hiMax - hiMin;
  const hiCut = hiSpan > 0 ? hiMax - hiSpan * 0.35 : hiMax;
  const sigHighs = sh.filter((h) => h.v >= hiCut);
  if (sigHighs.length < cfg.minSwingPoints) return null;
  const slopeHi = slopePctPerBar(sigHighs.map((h) => h.i), sigHighs.map((h) => h.v));
  const highsPts = sigHighs.slice(-cfg.minSwingPoints);
  if (slopeHi == null || slopeHi > -cfg.minSlopePctPerBar || slopeHi < -cfg.maxSlopePctPerBar) return null;
  const lo0 = lowsPts[0];
  const lo1 = lowsPts[lowsPts.length - 1];
  const hi0 = highsPts[0];
  const hi1 = highsPts[highsPts.length - 1];
  const support = lowsPts.reduce((a, l) => a + l.v, 0) / lowsPts.length;
  const resistanceNow = lineValue(hi0.i, hi0.v, hi1.i, hi1.v, lastI);
  const resistancePrev = lineValue(hi0.i, hi0.v, hi1.i, hi1.v, lastI - 1);
  const buffer = resistanceNow * (cfg.breakoutBufferPct / 100);
  const status = classifyBreak(
    lastClose,
    prevClose,
    resistanceNow,
    resistancePrev,
    support,
    support,
    buffer,
    volume
  );
  const score = Math.min(100, 40 + Math.abs(slopeHi) * 8 + highsPts.length * 5);
  const geom = geometryFromLegs(
    dates,
    lastI,
    { i0: lo0.i, p0: support, i1: lo1.i, p1: support },
    { i0: hi0.i, p0: hi0.v, i1: hi1.i, p1: hi1.v }
  );
  return hit(
    "descending",
    status,
    score,
    resistanceNow,
    support,
    geom,
    lastClose,
    volume,
    hi1.v,
    lo1.v
  );
}

export function detectTrianglesFromCandles(candles: Candle[], cfg?: TriangleConfig): TriangleHit[] {
  const bars: Ohlc[] = candles.map((c) => ({
    time: String(c.time),
    high: c.high,
    low: c.low,
    close: c.close,
    volume: c.volume,
  }));
  const out: TriangleHit[] = [];
  for (const p of ["ascending", "descending", "symmetrical"] as TrianglePatternType[]) {
    const found = detectTriangleFromOhlc(bars, p, cfg);
    if (found) out.push(found);
  }
  return out;
}

export function triangleGeometryToChart(
  geom: TriangleGeometry | null | undefined,
  patternType: TrianglePatternType,
  extras?: { target?: number | null; stop?: number | null }
): { segments: ChartSegment[]; levels: ChartLevel[] } {
  if (!geom) return { segments: [], levels: [] };
  const segments: ChartSegment[] = [];
  const levels: ChartLevel[] = [];
  const res = geom.resistance;
  if (res?.from && res?.to) {
    const falling = res.to.price < res.from.price - 1e-9;
    segments.push({
      title: falling ? "Resistance (desc)" : "Resistance (flat)",
      color: "var(--accent-warning)",
      dashed: false,
      points: [
        { time: res.from.time, price: res.from.price },
        { time: res.to.time, price: res.to.price },
      ],
    });
  }
  const sup = geom.support;
  if (sup) {
    const rising = sup.price_start != null && sup.price_end != null && sup.price_end > sup.price_start + 1e-9;
    if (sup.price_start != null && sup.price_end != null && sup.from && sup.to) {
      segments.push({
        title: rising || patternType === "ascending" || patternType === "symmetrical" ? "Support (rising)" : "Support (flat)",
        color: "var(--accent-bull)",
        dashed: true,
        points: [
          { time: sup.from, price: sup.price_start },
          { time: sup.to, price: sup.price_end },
        ],
      });
    } else if (sup.price != null && sup.from && sup.to) {
      segments.push({
        title: "Support (flat)",
        color: "var(--accent-bull)",
        dashed: true,
        points: [
          { time: sup.from, price: sup.price },
          { time: sup.to, price: sup.price },
        ],
      });
    }
    levels.push({
      price: sup.price,
      title: "triangle support",
      color: "var(--accent-bull)",
      dashed: true,
    });
  }
  if (extras?.target != null && Number.isFinite(extras.target)) {
    levels.push({
      price: extras.target,
      title: "measured target",
      color: "var(--accent-info)",
      dashed: true,
    });
  }
  if (extras?.stop != null && Number.isFinite(extras.stop)) {
    levels.push({
      price: extras.stop,
      title: "invalidation",
      color: "var(--accent-bear)",
      dashed: true,
    });
  }
  return { segments, levels };
}
