import type { Candle } from "@/components/chart/TradingChart";
import { nySessionDate } from "@/lib/cashSession";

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
  return typeof bar.time === "number" ? nySessionDate(bar.time) : bar.time;
}

/** Never draw an intraday bracket on a different session or a daily fallback. */
export function chartWarning(
  series: Series, requested: "1d" | "5m", referencePrice?: number | null, sessionDate?: string | null
) {
  if (requested === "5m" && series.interval === "1d") return "5m unavailable · showing daily candles";
  const last = series.candles[series.candles.length - 1];
  if (sessionDate && (series.interval !== "5m" || barDate(last) !== sessionDate)) {
    return "Opening range requires the matching 5m session";
  }
  if (referencePrice != null && referencePrice > 0 && Math.abs(last.close - referencePrice) / referencePrice >= 0.08) {
    return "Chart and reference prices differ by 8% or more";
  }
  return null;
}
