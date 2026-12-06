/** Live-bar helpers for confirm_reversal + weekly_above (matches pipeline/ema200_scanner/indicators/confirm.py). */

import { emaPineSeries } from "@/lib/chartEma";

type Bar = { date: string; open: number; high: number; low: number; close: number };

export function above60Series(close: number[], ema: (number | null)[]): (number | null)[] {
  const out: (number | null)[] = Array(close.length).fill(null);
  for (let i = 59; i < close.length; i++) {
    let above = 0;
    for (let j = i - 59; j <= i; j++) {
      const e = ema[j];
      if (e == null) {
        above = -1;
        break;
      }
      if (close[j] > e) above += 1;
    }
    if (above >= 0) out[i] = above / 60;
  }
  return out;
}

export function isReversalCandleAtEma(
  bar: Bar,
  prev: Bar | null,
  ema: number,
  atr: number,
  touchToleranceAtr = 0.25,
  hammerWickBody = 2
): boolean {
  if (atr <= 0 || bar.close < ema) return false;
  if (bar.low > ema + touchToleranceAtr * atr) return false;
  const body = Math.abs(bar.close - bar.open);
  const rng = bar.high - bar.low;
  const engulf =
    prev != null &&
    bar.close > bar.open &&
    prev.close < prev.open &&
    bar.open <= prev.close &&
    bar.close >= prev.open;
  const lowerWick = Math.min(bar.open, bar.close) - bar.low;
  const hammer =
    bar.close > bar.open &&
    lowerWick >= hammerWickBody * body &&
    rng > 0 &&
    (bar.high - bar.close) / rng <= 0.25;
  return Boolean(engulf || hammer);
}

/** Last completed week close vs weekly EMA200 at daily bar index i. */
export function weeklyAboveAtIndex(bars: Bar[], emaDaily: (number | null)[], i: number): boolean | null {
  if (i < 0 || !bars.length) return null;
  const slice = bars.slice(0, i + 1);
  const weekly = resampleWeekly(slice);
  if (weekly.length < 2) return null;
  const closes = weekly.map((w) => w.close);
  const we = emaPineSeries(closes, 200);
  const lastIdx = weekly.length - 1;
  const prevIdx = lastIdx - 1;
  const wc = closes[prevIdx];
  const wePrev = we[prevIdx];
  if (wc == null || wePrev == null) return null;
  return wc > wePrev;
}

function resampleWeekly(bars: Bar[]): Bar[] {
  const buckets = new Map<string, Bar>();
  for (const b of bars) {
    const d = new Date(`${b.date}T12:00:00Z`);
    const day = d.getUTCDay();
    const diff = (day + 6) % 7;
    d.setUTCDate(d.getUTCDate() + (4 - diff));
    const key = d.toISOString().slice(0, 10);
    buckets.set(key, b);
  }
  return Array.from(buckets.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([, bar]) => bar);
}