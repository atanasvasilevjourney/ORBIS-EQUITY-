/**
 * CLASS desk: equal-slot rotation across the six economic classes the
 * trend diagnostic already scores.
 *
 * A class in trend takes a full slot, a fading class takes half a slot,
 * and a downtrend or a flat tape is cash. One live class can use 90% of
 * equity. Two or more share that budget, and no class exceeds 50%.
 * The book trades when a weight moves by 5 percentage points. Fills are
 * at the close, marked to the next close, with 5 bps per side.
 *
 * Forecasts come from the same `diagnoseSeries` the /diagnostics page uses,
 * including the crypto lookback stretch. Research paper book. Not advice.
 */
import {
  diagnoseSeries,
  type ForecastPoint,
  type PriceBar,
} from "@/lib/trendDiagnostics";

export const CLASS_EQUITY = 100_000;
export const CLASS_GROSS = 0.9;
export const CLASS_MULTI_CAP = 0.5;
export const CLASS_FADE = 0.5;
export const CLASS_BAND = 0.05;
export const CLASS_COST_BPS = 5;
export const EWMAC_FLAT = 5;
export const ACCEL_FLAT = 2;

export type ClassAsset = {
  key: string;
  label: string;
  symbol: string;
  crypto: boolean;
};

export const CLASS_ASSETS: readonly ClassAsset[] = [
  { key: "equities", label: "Equities", symbol: "SPY", crypto: false },
  { key: "bonds", label: "Bonds", symbol: "TLT", crypto: false },
  { key: "gold", label: "Gold", symbol: "GLD", crypto: false },
  { key: "commodities", label: "Commodities", symbol: "DBC", crypto: false },
  { key: "dollar", label: "US dollar", symbol: "UUP", crypto: false },
  { key: "crypto", label: "Crypto", symbol: "BTC-USD", crypto: true },
] as const;

export type ClassPosture = "trend" | "fading" | "cash" | "base" | "warming";

export function classPosture(ewmac: number | null, accel: number | null): ClassPosture {
  if (ewmac == null || accel == null || !Number.isFinite(ewmac) || !Number.isFinite(accel)) return "warming";
  if (ewmac > EWMAC_FLAT && accel >= -ACCEL_FLAT) return "trend";
  if (ewmac > EWMAC_FLAT && accel < -ACCEL_FLAT) return "fading";
  if (ewmac < -EWMAC_FLAT || (Math.abs(ewmac) <= EWMAC_FLAT && accel < -ACCEL_FLAT)) return "cash";
  return "base";
}

function slotScore(label: string): number {
  if (label === "trend") return 1;
  if (label === "fading") return CLASS_FADE;
  return 0;
}

function waterfill(raw: Record<string, number>, budget: number, cap: number): Record<string, number> {
  const free: Record<string, number> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (value > 0) free[key] = value;
  }
  const locked: Record<string, number> = {};
  const keys = Object.keys(free);
  for (let pass = 0; pass < keys.length + 1; pass++) {
    const room = budget - Object.values(locked).reduce((s, v) => s + v, 0);
    const total = Object.values(free).reduce((s, v) => s + v, 0);
    if (room <= 1e-12 || total <= 0 || Object.keys(free).length === 0) break;
    const proposed: Record<string, number> = {};
    for (const [key, value] of Object.entries(free)) proposed[key] = (room * value) / total;
    const offenders = Object.entries(proposed).filter(([, weight]) => weight > cap + 1e-9).map(([key]) => key);
    if (offenders.length === 0) {
      Object.assign(locked, proposed);
      break;
    }
    for (const key of offenders) {
      locked[key] = cap;
      delete free[key];
    }
  }
  const out: Record<string, number> = {};
  for (const [key, weight] of Object.entries(locked)) {
    if (weight > 1e-8) out[key] = weight;
  }
  return out;
}

/** Equal-slot weights. Fractions of equity, summing to at most `gross`. */
export function classWeights(
  labels: Record<string, string>,
  gross = CLASS_GROSS,
  multiCap = CLASS_MULTI_CAP,
): Record<string, number> {
  const scores: Record<string, number> = {};
  for (const [key, label] of Object.entries(labels)) {
    const score = slotScore(label);
    if (score > 0) scores[key] = score;
  }
  const active = Object.keys(scores);
  if (active.length === 0 || gross <= 0) return {};
  const anyTrend = active.some((key) => labels[key] === "trend");
  const budget = anyTrend ? gross : gross * CLASS_FADE;
  const cap = active.length === 1 ? budget : Math.min(multiCap, budget);
  return waterfill(scores, budget, cap);
}

export type ClassHolding = {
  key: string;
  label: string;
  symbol: string;
  posture: ClassPosture;
  ewmac: number | null;
  accel: number | null;
  weight: number;
  heldWeight: number;
  last: number | null;
  dayPct: number | null;
  shares: number;
  entry: number | null;
  notional: number;
  unrealizedPnl: number;
};

export type ClassTrade = {
  symbol: string;
  label: string;
  shares: number;
  entry: number;
  exit: number;
  pnlUsd: number;
  returnPct: number;
  entryDate: string;
  exitDate: string;
  reason: string;
};

export type ClassBook = {
  start: string | null;
  end: string | null;
  equity: number;
  pnlUsd: number;
  realizedPnlUsd: number;
  unrealizedPnlUsd: number;
  cagr: number | null;
  sharpe: number | null;
  maxDrawdown: number | null;
  exposure: number | null;
  cashWeight: number;
  holdings: ClassHolding[];
  journal: ClassTrade[];
  closedTrades: number;
  winRatePct: number | null;
  monthly: { date: string; equity: number }[];
};

type Lot = { shares: number; entry: number; day: string };

function finite(v: ForecastPoint): number | null {
  return v != null && Number.isFinite(v) ? v : null;
}

function metrics(rets: number[]): { cagr: number | null; sharpe: number | null; maxDrawdown: number | null } {
  if (rets.length < 2) return { cagr: null, sharpe: null, maxDrawdown: null };
  let equity = 1;
  let peak = 1;
  let maxDd = 0;
  let sum = 0;
  let sumSq = 0;
  for (const r of rets) {
    equity *= 1 + r;
    if (equity > peak) peak = equity;
    const dd = equity / peak - 1;
    if (dd < maxDd) maxDd = dd;
    sum += r;
    sumSq += r * r;
  }
  const n = rets.length;
  const mean = sum / n;
  const variance = Math.max(0, sumSq / n - mean * mean);
  const vol = Math.sqrt(variance);
  const years = n / 252;
  return {
    cagr: equity ** (1 / years) - 1,
    sharpe: vol > 0 ? (mean / vol) * Math.sqrt(252) : 0,
    maxDrawdown: maxDd,
  };
}

/**
 * Walk the six classes on the SPY calendar. The last close is traded into
 * today's target and is not given a forward return.
 */
export function simulateClassBook(series: Record<string, PriceBar[] | undefined>): ClassBook {
  const prepared = CLASS_ASSETS.map((asset) => {
    const bars = (series[asset.symbol] ?? []).filter((b) => b.close > 0 && Number.isFinite(b.close));
    const close = bars.map((b) => b.close);
    const bundle = close.length ? diagnoseSeries(close, { crypto: asset.crypto }) : null;
    const index = new Map<string, number>();
    bars.forEach((bar, i) => index.set(bar.date.slice(0, 10), i));
    return { asset, bars, close, index, ewmac: bundle?.ewmac ?? [], accel: bundle?.accel ?? [] };
  });

  const calendar: string[] = [];
  for (const bar of prepared[0].bars) {
    const day = bar.date.slice(0, 10);
    const ready = prepared.every((cls) => {
      const i = cls.index.get(day);
      if (i == null) return false;
      return finite(cls.ewmac[i]) != null && finite(cls.accel[i]) != null;
    });
    if (ready) calendar.push(day);
  }

  const emptyHoldings = (): ClassHolding[] =>
    CLASS_ASSETS.map((asset) => ({
      key: asset.key,
      label: asset.label,
      symbol: asset.symbol,
      posture: "warming",
      ewmac: null,
      accel: null,
      weight: 0,
      heldWeight: 0,
      last: null,
      dayPct: null,
      shares: 0,
      entry: null,
      notional: 0,
      unrealizedPnl: 0,
    }));

  if (calendar.length < 2) {
    return {
      start: calendar[0] ?? null,
      end: calendar[0] ?? null,
      equity: CLASS_EQUITY,
      pnlUsd: 0,
      realizedPnlUsd: 0,
      unrealizedPnlUsd: 0,
      cagr: null,
      sharpe: null,
      maxDrawdown: null,
      exposure: null,
      cashWeight: 1,
      holdings: emptyHoldings(),
      journal: [],
      closedTrades: 0,
      winRatePct: null,
      monthly: [],
    };
  }

  let equity = CLASS_EQUITY;
  const shares: Record<string, number> = {};
  const lots: Record<string, Lot[]> = {};
  const journal: ClassTrade[] = [];
  const rets: number[] = [];
  const exposures: number[] = [];
  const monthly: { date: string; equity: number }[] = [];
  let lastMonth = "";

  const quote = (key: string, day: string): { i: number; px: number; posture: ClassPosture; ewmac: number; accel: number } | null => {
    const cls = prepared.find((row) => row.asset.key === key);
    if (!cls) return null;
    const i = cls.index.get(day);
    if (i == null) return null;
    const px = cls.close[i];
    const ewmac = finite(cls.ewmac[i]);
    const accel = finite(cls.accel[i]);
    if (!(px > 0) || ewmac == null || accel == null) return null;
    return { i, px, posture: classPosture(ewmac, accel), ewmac, accel };
  };

  const closeLots = (key: string, qty: number, px: number, day: string, reason: string) => {
    const asset = CLASS_ASSETS.find((row) => row.key === key);
    const book = lots[key] ?? [];
    let rem = qty;
    while (rem > 1e-8 && book.length) {
      const lot = book[0];
      const take = Math.min(rem, lot.shares);
      const pnl = (px - lot.entry) * take;
      journal.push({
        symbol: asset?.symbol ?? key,
        label: asset?.label ?? key,
        shares: take,
        entry: lot.entry,
        exit: px,
        pnlUsd: pnl,
        returnPct: lot.entry > 0 ? (px / lot.entry - 1) * 100 : 0,
        entryDate: lot.day,
        exitDate: day,
        reason,
      });
      lot.shares -= take;
      rem -= take;
      if (lot.shares <= 1e-8) book.shift();
    }
    lots[key] = book;
  };

  const rebalance = (day: string, target: Record<string, number>, price: Record<string, number>, labels: Record<string, string>) => {
    let traded = 0;
    for (const asset of CLASS_ASSETS) {
      const px = price[asset.key];
      if (!(px > 0)) continue;
      const old = shares[asset.key] ?? 0;
      const weight = target[asset.key] ?? 0;
      const next = weight > 0 ? (weight * equity) / px : 0;
      const delta = next - old;
      traded += Math.abs(delta) * px;
      if (delta < -1e-8) {
        const reason = (labels[asset.key] ?? "cash") === "fading" ? "fading" : "cash";
        closeLots(asset.key, -delta, px, day, reason);
      } else if (delta > 1e-8) {
        const book = lots[asset.key] ?? [];
        book.push({ shares: delta, entry: px, day });
        lots[asset.key] = book;
      }
      if (next > 1e-8) shares[asset.key] = next;
      else delete shares[asset.key];
    }
    return traded * (CLASS_COST_BPS / 10_000);
  };

  const targetFor = (day: string) => {
    const labels: Record<string, string> = {};
    const price: Record<string, number> = {};
    const detail: Record<string, { posture: ClassPosture; ewmac: number; accel: number; px: number }> = {};
    for (const asset of CLASS_ASSETS) {
      const row = quote(asset.key, day);
      if (!row) continue;
      labels[asset.key] = row.posture;
      price[asset.key] = row.px;
      detail[asset.key] = row;
    }
    const target: Record<string, number> = {};
    for (const asset of CLASS_ASSETS) target[asset.key] = 0;
    Object.assign(target, classWeights(labels));
    return { labels, price, detail, target };
  };

  for (let step = 0; step < calendar.length - 1; step++) {
    const day = calendar[step];
    const nxt = calendar[step + 1];
    const { price, target, labels } = targetFor(day);
    const nxtPrice: Record<string, number> = {};
    for (const asset of CLASS_ASSETS) {
      const row = quote(asset.key, nxt);
      if (row) nxtPrice[asset.key] = row.px;
    }
    const current: Record<string, number> = {};
    if (equity > 0) {
      for (const [key, sh] of Object.entries(shares)) {
        const px = price[key];
        if (px) current[key] = (sh * px) / equity;
      }
    }
    const moved = step === 0 || CLASS_ASSETS.some((asset) => Math.abs((current[asset.key] ?? 0) - (target[asset.key] ?? 0)) >= CLASS_BAND);
    let cost = 0;
    if (moved) cost = rebalance(day, target, price, labels);

    let held = 0;
    let dayPnl = 0;
    for (const [key, sh] of Object.entries(shares)) {
      const px = price[key];
      const nx = nxtPrice[key];
      if (px) held += sh * px;
      if (px && nx) dayPnl += sh * (nx - px);
    }
    const base = Math.max(equity, 1);
    exposures.push(held / base);
    equity = equity + dayPnl - cost;
    rets.push((dayPnl - cost) / base);
    const month = nxt.slice(0, 7);
    if (month !== lastMonth) {
      monthly.push({ date: nxt, equity });
      lastMonth = month;
    }
  }

  const lastDay = calendar[calendar.length - 1];
  const latest = targetFor(lastDay);
  const current: Record<string, number> = {};
  if (equity > 0) {
    for (const [key, sh] of Object.entries(shares)) {
      const px = latest.price[key];
      if (px) current[key] = (sh * px) / equity;
    }
  }
  const moved = CLASS_ASSETS.some((asset) => Math.abs((current[asset.key] ?? 0) - (latest.target[asset.key] ?? 0)) >= CLASS_BAND);
  if (moved) equity -= rebalance(lastDay, latest.target, latest.price, latest.labels);

  const holdings: ClassHolding[] = CLASS_ASSETS.map((asset) => {
    const row = latest.detail[asset.key];
    const px = latest.price[asset.key] ?? null;
    const sh = shares[asset.key] ?? 0;
    const open = lots[asset.key] ?? [];
    const openShares = open.reduce((s, lot) => s + lot.shares, 0);
    const entry = openShares > 0 ? open.reduce((s, lot) => s + lot.entry * lot.shares, 0) / openShares : null;
    const seriesRow = prepared.find((cls) => cls.asset.key === asset.key);
    const idx = seriesRow?.index.get(lastDay);
    const prev = seriesRow && idx != null && idx > 0 ? seriesRow.close[idx - 1] : null;
    const dayPct = px != null && prev != null && prev > 0 ? (px / prev - 1) * 100 : null;
    return {
      key: asset.key,
      label: asset.label,
      symbol: asset.symbol,
      posture: row?.posture ?? "warming",
      ewmac: row?.ewmac ?? null,
      accel: row?.accel ?? null,
      weight: latest.target[asset.key] ?? 0,
      heldWeight: equity > 0 && px != null ? (sh * px) / equity : 0,
      last: px,
      dayPct,
      shares: sh,
      entry,
      notional: px != null ? sh * px : 0,
      unrealizedPnl: entry != null && px != null ? (px - entry) * sh : 0,
    };
  });

  const realized = journal.reduce((s, trade) => s + trade.pnlUsd, 0);
  const unrealized = holdings.reduce((s, row) => s + row.unrealizedPnl, 0);
  const wins = journal.filter((trade) => trade.pnlUsd > 0).length;
  const stats = metrics(rets);
  const grossWeight = holdings.reduce((s, row) => s + row.weight, 0);

  return {
    start: calendar[0],
    end: lastDay,
    equity,
    pnlUsd: equity - CLASS_EQUITY,
    realizedPnlUsd: realized,
    unrealizedPnlUsd: unrealized,
    cagr: stats.cagr,
    sharpe: stats.sharpe,
    maxDrawdown: stats.maxDrawdown,
    exposure: exposures.length ? exposures.reduce((s, v) => s + v, 0) / exposures.length : null,
    cashWeight: Math.max(0, 1 - grossWeight),
    holdings,
    journal: journal.slice().reverse(),
    closedTrades: journal.length,
    winRatePct: journal.length ? (wins / journal.length) * 100 : null,
    monthly,
  };
}
