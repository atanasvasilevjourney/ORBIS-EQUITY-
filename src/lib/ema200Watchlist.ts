/** Unified 200 EMA watchlist — keep aligned with pipeline/ema200_scanner/watchlist.py */

import { finiteNumber } from "@/lib/adjustOhlc";
import { confirmedTrigger, type Ema200EdgeConfirmOpts } from "@/lib/ema200EdgeRules";

export type Ema200WatchlistOpts = {
  shortlistAtr: number;
  minDaysAbove: number;
  minSlope: number;
  above60Min: number;
  requireCloseAboveEma: boolean;
  requireUptrend: boolean;
};

export const EMA200_DEFAULTS: Ema200WatchlistOpts = {
  shortlistAtr: 1.5,
  minDaysAbove: 20,
  minSlope: 0,
  above60Min: 0.6,
  requireCloseAboveEma: true,
  requireUptrend: true,
};

export type Ema200WatchState = "WATCH" | "CONFIRMED";

/** @deprecated Use Ema200WatchState */
export type Ema200Setup = Ema200WatchState;

export type WeeklyContext = "ABOVE" | "BELOW" | null;

/** Feature numbers may arrive as Postgres numeric strings. */
export type Ema200Num = number | string | null;

export type Ema200FeatureRow = {
  symbol: string;
  bar_date?: string;
  close: Ema200Num;
  ema200: Ema200Num;
  ema200_high?: Ema200Num;
  dist_atr: Ema200Num;
  ribbon_dist_atr?: Ema200Num;
  days_above?: Ema200Num;
  above60?: Ema200Num;
  ema200_slope?: Ema200Num;
  confirm_reversal?: boolean | string | null;
  crossover_retest?: boolean | string | null;
  confirm_quality?: boolean | string | null;
  ema_structure_state?: string | null;
  swing_low?: Ema200Num;
  weekly_above?: boolean | string | null;
  rvol?: Ema200Num;
  regime?: string | null;
};

function watchlistDistAtr(row: Ema200FeatureRow): number | null {
  const raw = finiteNumber(row.ribbon_dist_atr) ?? finiteNumber(row.dist_atr);
  if (raw == null) return null;
  return Math.abs(raw);
}

export function tradingViewUrl(symbol: string): string {
  const tv = symbol.replace(/-/g, "");
  return `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(tv)}`;
}

function isTruthyFlag(v: unknown): boolean {
  return v === true || v === "t" || v === "true" || v === 1 || v === "1";
}

export function weeklyContextFromRow(row: Ema200FeatureRow): WeeklyContext {
  const raw = row.weekly_above;
  if (raw == null) return null;
  if (isTruthyFlag(raw)) return "ABOVE";
  if (raw === false || raw === "f" || raw === "false" || raw === "0") return "BELOW";
  return null;
}

export function isEma200Watch(row: Ema200FeatureRow, opts: Partial<Ema200WatchlistOpts> = {}): boolean {
  const th = { ...EMA200_DEFAULTS, ...opts };
  const dist = watchlistDistAtr(row);
  if (dist == null || dist > th.shortlistAtr) return false;
  const close = finiteNumber(row.close);
  const ema = finiteNumber(row.ema200);
  if (close == null || ema == null) return false;

  const held = close >= ema;
  const daysAbove = finiteNumber(row.days_above) ?? 0;
  const slope = finiteNumber(row.ema200_slope) ?? 0;
  const uptrend = daysAbove >= th.minDaysAbove && slope > th.minSlope;
  const above60 = finiteNumber(row.above60);
  const trendCtx = above60 != null && above60 >= th.above60Min;

  if (th.requireUptrend && !uptrend) return false;
  if (th.requireCloseAboveEma && !held) return false;
  return trendCtx;
}

export function classifyEma200State(
  row: Ema200FeatureRow,
  opts: Partial<Ema200WatchlistOpts> = {},
  edgeOpts: Partial<Ema200EdgeConfirmOpts> = {}
): Ema200WatchState | null {
  if (!isEma200Watch(row, opts)) return null;
  if (confirmedTrigger(row, edgeOpts)) return "CONFIRMED";
  return "WATCH";
}

/** Alias kept for older imports */
export function classifyEma200Setup(
  row: Ema200FeatureRow,
  opts: Partial<Ema200WatchlistOpts> = {}
): Ema200WatchState | null {
  return classifyEma200State(row, opts);
}