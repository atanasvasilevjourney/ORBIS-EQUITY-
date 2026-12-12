import type { Candle } from "@/components/chart/TradingChart";
import { etSessionKey } from "@/lib/vwap";

type Series = { ticker?: string; interval?: string; candles: Candle[] };

export function validSeries(series: Series, symbol: string) {
  if (series.ticker != null && series.ticker !== symbol) return false;
  if (series.interval !== "1d" && series.interval !== "5m") return false;
  if (!Array.isArray(series.candles) || series.candles.length < 2) return false;
  return series.candles.every((bar, i, bars) => {
    if (!bar) return false;
    const { time, open, high, low, close, volume } = bar;
    if (series.interval === "1d") {
      if (typeof time !== "string" || !/^\d{4}-\d\d-\d\d$/.test(time) ||
          !Number.isFinite(Date.parse(time)) || new Date(time).toISOString().slice(0, 10) !== time) return false;
    } else if (typeof time !== "number" || !Number.isInteger(time) || time <= 0 || time >= 1e10) return false;
    return (!i || time > bars[i - 1].time) &&
      [open, high, low, close].every(n => Number.isFinite(n) && n > 0) &&
      high >= Math.max(open, close) && low <= Math.min(open, close) &&
      (volume == null || (Number.isFinite(volume) && volume >= 0));
  });
}

export function barDate(bar: Candle) {
  return typeof bar.time === "number" ? etSessionKey(bar.time) : bar.time;
}

/** The latest ORB run may describe an earlier session in the five-day tape.
 * Keep the VWAP history aligned, including the original weekly anchor. */
export function selectSession<T extends Series & {
  vwapSession?: (number | null)[];
  vwapAnchored?: (number | null)[];
}>(series: T, sessionDate?: string | null): T {
  if (!sessionDate || series.interval !== "5m") return series;
  const start = series.candles.findIndex(c => barDate(c) === sessionDate);
  if (start === -1) return series;
  let end = start + 1;
  while (end < series.candles.length && barDate(series.candles[end]) === sessionDate) end++;
  if (end - start < 2) return series;
  return {
    ...series,
    candles: series.candles.slice(start, end),
    vwapSession: series.vwapSession?.slice(start, end),
    vwapAnchored: series.vwapAnchored?.slice(start, end),
  };
}

/** Never draw an intraday bracket on a different session or a daily fallback. */
export function chartWarning(
  series: Series, requested: "1d" | "5m", referencePrice?: number | null, sessionDate?: string | null
) {
  if (requested === "5m" && series.interval === "1d") return "5m unavailable · showing daily candles";
  const last = series.candles[series.candles.length - 1];
  if (
    requested === "5m" &&
    sessionDate &&
    (series.interval !== "5m" || barDate(last) !== sessionDate || barDate(series.candles[0]) !== sessionDate)
  ) {
    return "Opening range requires the matching 5m session";
  }
  if (referencePrice != null && referencePrice > 0 && Math.abs(last.close - referencePrice) / referencePrice >= 0.08) {
    return "Chart and reference prices differ by 8% or more";
  }
  const tapeDate = barDate(last);
  if (sessionDate && series.interval === "1d" && tapeDate > sessionDate) {
    return `Chart through ${tapeDate} · levels use ${sessionDate}`;
  }
  return null;
}
