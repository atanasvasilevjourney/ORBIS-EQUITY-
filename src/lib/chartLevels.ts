import type { Candle, ChartLevel } from "@/components/chart/TradingChart";

export type FloorPivots = {
  pp: number;
  r1: number;
  r2: number;
  s1: number;
  s2: number;
};

/** Classic floor pivots from one completed session (H+L+C)/3. */
export function classicPivots(high: number, low: number, close: number): FloorPivots {
  const pp = (high + low + close) / 3;
  return {
    pp,
    r1: 2 * pp - low,
    s1: 2 * pp - high,
    r2: pp + (high - low),
    s2: pp - (high - low),
  };
}

export function swingHighLow(
  highs: number[],
  lows: number[],
  order = 5,
  lookback = 40
): { high: number | null; low: number | null } {
  if (highs.length < order * 2 + 3) return { high: null, low: null };
  const start = Math.max(order, highs.length - lookback);
  let high: number | null = null;
  let low: number | null = null;
  for (let i = start; i < highs.length - order; i++) {
    let max = -Infinity;
    let min = Infinity;
    for (let j = i - order; j <= i + order; j++) {
      max = Math.max(max, highs[j]);
      min = Math.min(min, lows[j]);
    }
    if (highs[i] === max && highs[i] > -Infinity) {
      let unique = true;
      for (let j = i - order; j <= i + order; j++) {
        if (j !== i && highs[j] >= highs[i] - 1e-12) unique = false;
      }
      if (unique) high = highs[i];
    }
    if (lows[i] === min && lows[i] < Infinity) {
      let unique = true;
      for (let j = i - order; j <= i + order; j++) {
        if (j !== i && lows[j] <= lows[i] + 1e-12) unique = false;
      }
      if (unique) low = lows[i];
    }
  }
  return { high, low };
}

function px(v: number) {
  const a = Math.abs(v);
  if (a >= 1000) return Math.round(v * 10) / 10;
  if (a >= 10) return Math.round(v * 100) / 100;
  return Math.round(v * 10000) / 10000;
}

function near(a: number, b: number, last: number) {
  return last > 0 && Math.abs(a - b) / last <= 0.003;
}

/** Decision levels from the last completed daily bar + recent swings. */
export function structureLevelsFromCandles(candles: Candle[]): {
  pivots: ChartLevel[];
  swings: ChartLevel[];
} {
  if (candles.length < 5) return { pivots: [], swings: [] };
  const last = candles[candles.length - 1];
  const piv = classicPivots(last.high, last.low, last.close);
  const swing = swingHighLow(
    candles.map((c) => c.high),
    candles.map((c) => c.low)
  );
  const pivots: ChartLevel[] = [
    { price: px(piv.r2), title: "R2", color: "var(--accent-bear)", dashed: true },
    { price: px(piv.r1), title: "R1", color: "var(--accent-bear)", dashed: true },
    { price: px(piv.pp), title: "PP", color: "var(--accent-info)", dashed: true },
    { price: px(piv.s1), title: "S1", color: "var(--accent-bull)", dashed: true },
    { price: px(piv.s2), title: "S2", color: "var(--accent-bull)", dashed: true },
  ];
  const swings: ChartLevel[] = [];
  if (swing.high != null) {
    const cluster = pivots.some((p) => near(p.price, swing.high!, last.close));
    swings.push({
      price: px(swing.high),
      title: cluster ? "swing H · cluster" : "swing H",
      color: "var(--accent-warning)",
      dashed: false,
    });
  }
  if (swing.low != null) {
    const cluster = pivots.some((p) => near(p.price, swing.low!, last.close));
    swings.push({
      price: px(swing.low),
      title: cluster ? "swing L · cluster" : "swing L",
      color: "var(--accent-warning)",
      dashed: false,
    });
  }
  return { pivots, swings };
}

/** Auto studies (pivots, SMA, swings) vs drawings (ideas, triangle legs, prior/OR). */
export function isAutoIndicatorLevel(level: ChartLevel): boolean {
  const title = level.title.trim();
  if (title.startsWith("idea ")) return false;
  if (/^(triangle\b|measured\b|invalidation\b|resistance\b|support\b)/i.test(title)) return false;
  if (/^Prior /i.test(title) || /^OR /i.test(title)) return false;
  if (/^(R[123]|S[123]|PP)\b/.test(title)) return true;
  if (/^Pivot/i.test(title)) return true;
  if (/^SMA |^EMA /i.test(title)) return true;
  if (/^swing /i.test(title)) return true;
  if (title.includes("cluster")) return true;
  return false;
}

export function drawingLevels(levels: ChartLevel[]): ChartLevel[] {
  return levels.filter((level) => !isAutoIndicatorLevel(level));
}

export function mergeChartLevels(base: ChartLevel[], extra: ChartLevel[], lastPrice: number): ChartLevel[] {
  const out = base.map((row) => ({ ...row }));
  const ranked = [...extra].sort(
    (a, b) => Math.abs(a.price - lastPrice) - Math.abs(b.price - lastPrice)
  );
  for (const level of ranked) {
    if (!Number.isFinite(level.price)) continue;
    const hit = out.find((row) => near(row.price, level.price, lastPrice || level.price));
    if (hit) {
      if (level.title.includes("cluster") && !hit.title.includes("cluster")) {
        hit.title = `${hit.title} · cluster`;
      }
      continue;
    }
    out.push({ ...level });
  }
  return out;
}
