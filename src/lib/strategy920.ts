/**
 * 9/20 EMA trend-continuation scanner (ABCD-style pullback to the 20 EMA).
 * Matches room rules: steady trend, entry at/near 20 EMA, partial at 9, stop through 20.
 */
import { emaPineSeries } from "@/lib/chartEma";
import { etSessionKey, sessionVwapSeries } from "@/lib/vwap";
import type { YahooIntradayBar } from "@/lib/yahooIntraday";

export const EMA_FAST = 9;
export const EMA_SLOW = 20;

export type Strategy920Side = "long" | "short";
export type Strategy920Phase = "at_20" | "bounce" | "approach" | "failed";

export type Strategy920Spark = {
  time: number;
  close: number;
  ema9: number | null;
  ema20: number | null;
};

export type Strategy920Params = {
  /** Minimum RTH bars in the trend leg before a pullback counts. */
  minTrendBars: number;
  /** Share of trend bars that must respect 9 > 20 (long) or 9 < 20 (short). */
  minTrendAlignment: number;
  /** Minimum advance from trend start to pullback high/low (%). */
  minAdvancePct: number;
  /** Touch tolerance around EMA20 (% of price). */
  ema20TouchTolPct: number;
  /** VWAP within this % of EMA20 counts as confluence. */
  vwapConfluencePct: number;
  /** Penalize tight ranges before the 20 touch (consolidation). */
  maxConsolidationBars: number;
  consolidationRangePct: number;
};

export const STRATEGY_920_DEFAULTS: Strategy920Params = {
  minTrendBars: 8,
  minTrendAlignment: 0.62,
  minAdvancePct: 0.35,
  ema20TouchTolPct: 0.18,
  vwapConfluencePct: 0.25,
  maxConsolidationBars: 10,
  consolidationRangePct: 0.22,
};

export type Strategy920Hit = {
  side: Strategy920Side;
  phase: Strategy920Phase;
  score: number;
  sessionDate: string;
  barTime: number;
  close: number;
  ema9: number;
  ema20: number;
  vwap: number | null;
  vwapNear20: boolean;
  trendBars: number;
  advancePct: number;
  distToEma20Pct: number;
  hod: number;
  lod: number;
  partialTarget: number;
  extensionTarget: number;
  stop: number;
  flags: string[];
  spark: Strategy920Spark[];
  intervalMinutes: 2 | 5;
};

const NY = "America/New_York";

function etParts(unixSec: number): { date: string; minutes: number } {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: NY,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const parts = fmt.formatToParts(new Date(unixSec * 1000));
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? "0";
  const date = `${g("year")}-${g("month")}-${g("day")}`;
  const minutes = Number(g("hour")) * 60 + Number(g("minute"));
  return { date, minutes };
}

/** Regular hours only (9:30–16:00 ET). */
export function isRthBar(unixSec: number): boolean {
  const { minutes } = etParts(unixSec);
  return minutes >= 9 * 60 + 30 && minutes < 16 * 60;
}

function sessionIndices(candles: YahooIntradayBar[], sessionDate?: string): number[] {
  if (!candles.length) return [];
  const target = sessionDate ?? etSessionKey(candles[candles.length - 1].time);
  const out: number[] = [];
  for (let i = 0; i < candles.length; i++) {
    if (etSessionKey(candles[i].time) !== target) continue;
    if (!isRthBar(candles[i].time)) continue;
    out.push(i);
  }
  return out;
}

function pctDiff(a: number, b: number): number {
  if (!Number.isFinite(a) || !Number.isFinite(b) || b === 0) return 999;
  return (Math.abs(a - b) / Math.abs(b)) * 100;
}

function consolidatePenalty(
  candles: YahooIntradayBar[],
  idxs: number[],
  endLocal: number,
  params: Strategy920Params
): { penalty: number; flagged: boolean } {
  const start = Math.max(0, endLocal - params.maxConsolidationBars);
  let hi = -Infinity;
  let lo = Infinity;
  let n = 0;
  for (let j = start; j < endLocal; j++) {
    const gi = idxs[j];
    if (gi == null) continue;
    hi = Math.max(hi, candles[gi].high);
    lo = Math.min(lo, candles[gi].low);
    n++;
  }
  if (n < 4) return { penalty: 0, flagged: false };
  const mid = (hi + lo) / 2;
  const rangePct = mid > 0 ? ((hi - lo) / mid) * 100 : 999;
  if (rangePct <= params.consolidationRangePct && n >= 6) {
    return { penalty: 18, flagged: true };
  }
  return { penalty: 0, flagged: false };
}

export function scanStrategy920(
  candles: YahooIntradayBar[],
  intervalMinutes: 2 | 5,
  params: Strategy920Params = STRATEGY_920_DEFAULTS,
  sessionDate?: string
): Strategy920Hit | null {
  if (candles.length < EMA_SLOW + 12) return null;

  const close = candles.map((c) => c.close);
  const ema9 = emaPineSeries(close, EMA_FAST);
  const ema20 = emaPineSeries(close, EMA_SLOW);
  const vwap = sessionVwapSeries(candles);

  const idxs = sessionIndices(candles, sessionDate);
  if (idxs.length < params.minTrendBars + 4) return null;

  const lastGi = idxs[idxs.length - 1];
  const e9 = ema9[lastGi];
  const e20 = ema20[lastGi];
  if (e9 == null || e20 == null) return null;

  const side: Strategy920Side = e9 >= e20 ? "long" : "short";
  const last = candles[lastGi];

  let hod = -Infinity;
  let lod = Infinity;
  for (const gi of idxs) {
    hod = Math.max(hod, candles[gi].high);
    lod = Math.min(lod, candles[gi].low);
  }

  const localEnd = idxs.length - 1;
  let swingLocal = localEnd;
  if (side === "long") {
    let peak = -Infinity;
    for (let j = 0; j < localEnd; j++) {
      const gi = idxs[j];
      if (candles[gi].high > peak) {
        peak = candles[gi].high;
        swingLocal = j;
      }
    }
  } else {
    let trough = Infinity;
    for (let j = 0; j < localEnd; j++) {
      const gi = idxs[j];
      if (candles[gi].low < trough) {
        trough = candles[gi].low;
        swingLocal = j;
      }
    }
  }

  const trendStart = Math.max(0, swingLocal - Math.max(params.minTrendBars, 6));
  let aligned = 0;
  let trendCount = 0;
  for (let j = trendStart; j <= swingLocal; j++) {
    const gi = idxs[j];
    const a = ema9[gi];
    const b = ema20[gi];
    if (a == null || b == null) continue;
    trendCount++;
    if (side === "long" && a > b && candles[gi].close >= b) aligned++;
    if (side === "short" && a < b && candles[gi].close <= b) aligned++;
  }
  if (trendCount < params.minTrendBars) return null;
  const alignment = aligned / trendCount;
  if (alignment < params.minTrendAlignment) return null;

  const swingGi = idxs[swingLocal];
  const swingPx = side === "long" ? candles[swingGi].high : candles[swingGi].low;
  const pullGi = idxs[localEnd];
  const touchPx = side === "long" ? candles[pullGi].low : candles[pullGi].high;
  const advancePct =
    side === "long"
      ? ((swingPx - candles[idxs[trendStart]].close) / candles[idxs[trendStart]].close) * 100
      : ((candles[idxs[trendStart]].close - swingPx) / candles[idxs[trendStart]].close) * 100;
  if (advancePct < params.minAdvancePct) return null;

  const distToEma20Pct = pctDiff(touchPx, e20);
  const touched20 = distToEma20Pct <= params.ema20TouchTolPct;
  const near20 = distToEma20Pct <= params.ema20TouchTolPct * 2.2;

  const broke20 =
    side === "long"
      ? candles[pullGi].close < e20 * (1 - params.ema20TouchTolPct / 100)
      : candles[pullGi].close > e20 * (1 + params.ema20TouchTolPct / 100);

  let phase: Strategy920Phase;
  if (broke20) phase = "failed";
  else if (touched20) phase = "at_20";
  else if (near20) phase = "approach";
  else {
    const bounced =
      side === "long"
        ? candles[pullGi].low <= (ema20[pullGi] ?? e20) * (1 + params.ema20TouchTolPct / 100) &&
          candles[pullGi].close > (ema9[pullGi] ?? e9) * 0.998
        : candles[pullGi].high >= (ema20[pullGi] ?? e20) * (1 - params.ema20TouchTolPct / 100) &&
          candles[pullGi].close < (ema9[pullGi] ?? e9) * 1.002;
    if (!bounced) return null;
    phase = "bounce";
  }

  if (phase === "approach" && alignment < 0.72) return null;

  const vwapNow = vwap[lastGi];
  const vwapNear20 =
    vwapNow != null && pctDiff(vwapNow, e20) <= params.vwapConfluencePct;

  const { penalty: consPenalty, flagged: consolidation } = consolidatePenalty(
    candles,
    idxs,
    localEnd,
    params
  );
  if (consolidation && phase !== "bounce") return null;

  let score = 40;
  score += Math.min(25, advancePct * 3);
  score += alignment * 20;
  if (touched20) score += 12;
  if (phase === "bounce") score += 8;
  if (vwapNear20) score += 10;
  if (side === "long") score += 4;
  score -= consPenalty;
  if (phase === "failed") score -= 30;
  if (phase === "approach") score -= 6;
  score = Math.max(0, Math.min(100, score));

  const flags: string[] = [];
  if (vwapNear20) flags.push("vwap_confluence");
  if (consolidation) flags.push("tight_consolidation");
  if (side === "short") flags.push("bear_continuation");
  if (phase === "failed") flags.push("lost_20");

  const partialTarget = e9;
  const extensionTarget = side === "long" ? hod : lod;
  const stop =
    side === "long"
      ? e20 * (1 - params.ema20TouchTolPct / 100)
      : e20 * (1 + params.ema20TouchTolPct / 100);

  const sparkN = Math.min(48, idxs.length);
  const sparkStart = idxs.length - sparkN;
  const spark: Strategy920Spark[] = [];
  for (let j = sparkStart; j < idxs.length; j++) {
    const gi = idxs[j];
    spark.push({
      time: candles[gi].time,
      close: candles[gi].close,
      ema9: ema9[gi],
      ema20: ema20[gi],
    });
  }

  return {
    side,
    phase,
    score,
    sessionDate: etSessionKey(last.time),
    barTime: last.time,
    close: last.close,
    ema9: e9,
    ema20: e20,
    vwap: vwapNow,
    vwapNear20,
    trendBars: trendCount,
    advancePct,
    distToEma20Pct,
    hod,
    lod,
    partialTarget,
    extensionTarget,
    stop,
    flags,
    spark,
    intervalMinutes: intervalMinutes,
  };
}

export function hitIsActionable(hit: Strategy920Hit): boolean {
  return hit.phase === "at_20" || hit.phase === "bounce" || hit.phase === "approach";
}