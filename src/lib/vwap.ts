import type { Candle } from "@/components/chart/TradingChart";

const NY = "America/New_York";
const sessionFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: NY, year: "numeric", month: "2-digit", day: "2-digit",
});

function barMs(time: string | number): number {
  if (typeof time === "number") return time * 1000;
  const t = Date.parse(time);
  return Number.isFinite(t) ? t : 0;
}

/** Calendar date in US/Eastern (session boundary for listed equities). */
export function etSessionKey(time: string | number): string {
  return sessionFormat.format(barMs(time));
}

/** Monday session date (ET) for the bar's week — anchor for multi-day AVWAP on 5m tape. */
export function etWeekAnchorKey(time: string | number): string {
  const day = new Date(`${etSessionKey(time)}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - (day.getUTCDay() + 6) % 7);
  return day.toISOString().slice(0, 10);
}

export function typicalPrice(c: Pick<Candle, "high" | "low" | "close">): number {
  return (c.high + c.low + c.close) / 3;
}

export type VwapAnchor = "session" | "week" | "range";

function cumulativeVwap(
  candles: Candle[],
  boundary: (time: string | number, i: number) => string
): (number | null)[] {
  const out: (number | null)[] = [];
  let key = "";
  let cumPv = 0;
  let cumVol = 0;
  let last: number | null = null;

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const k = boundary(c.time, i);
    if (k !== key) {
      key = k;
      cumPv = 0;
      cumVol = 0;
      last = null;
    }
    const vol = c.volume != null && c.volume > 0 ? c.volume : 0;
    if (vol > 0) {
      cumPv += typicalPrice(c) * vol;
      cumVol += vol;
      last = cumPv / cumVol;
    }
    out.push(last);
  }
  return out;
}

/** Resets each US/Eastern session — intraday fair value on 5m tape. */
export function sessionVwapSeries(candles: Candle[]): (number | null)[] {
  return cumulativeVwap(candles, (t) => etSessionKey(t));
}

/** Resets each Monday (ET) — swing AVWAP for the current week on intraday bars. */
export function weekAnchoredVwapSeries(candles: Candle[]): (number | null)[] {
  return cumulativeVwap(candles, (t) => etWeekAnchorKey(t));
}

/** Cumulative from the first bar in the window (Yahoo 5d range anchor). */
export function rangeAnchoredVwapSeries(candles: Candle[]): (number | null)[] {
  return cumulativeVwap(candles, () => "range");
}

export function vwapOverlaysForIntraday(candles: Candle[]): {
  session: (number | null)[];
  anchored: (number | null)[];
  anchorLabel: string;
} {
  return {
    session: sessionVwapSeries(candles),
    anchored: weekAnchoredVwapSeries(candles),
    anchorLabel: "week (ET)",
  };
}
