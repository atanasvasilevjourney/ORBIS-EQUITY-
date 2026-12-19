/**
 * CLASS desk: EWMAC-weighted rotation across six economic classes.
 *
 * Trend strength sets relative weights; fading sleeves use half strength.
 * BTC is capped at 20%; every class is capped at 50%, including a lone
 * live sleeve. Idle cash earns short Treasury yield (BIL daily return).
 *
 * Signal at the close; fills execute the next session at asset-specific
 * costs (10 bps ETFs, 22.5 bps BTC). Rebalance when drift exceeds 7.5 pp.
 *
 * Forecasts use `diagnoseSeries` with the crypto calendar stretch, matching
 * /diagnostics. Research paper book. Not advice.
 */
import {
  diagnoseSeries,
  type ForecastPoint,
  type PriceBar,
} from "@/lib/trendDiagnostics";
import {
  CLASS_LEDGER_VERSION,
  type ClassBookLedger,
  type ClassLedgerLot,
  readClassBookLedger,
  writeClassBookLedger,
} from "@/lib/classBookLedger";
import type { ClassRiskProfile } from "@/lib/classRotationProfiles";

export const CLASS_EQUITY = 100_000;
export const CLASS_GROSS = 0.9;
export const CLASS_SINGLE_CAP = 0.5;
export const CLASS_BTC_CAP = 0.2;
export const CLASS_FADE = 0.5;
export const CLASS_BAND = 0.075;
export const CLASS_BAND_ALT = 0.1;
export const CLASS_COST_BPS_ETF = 10;
export const CLASS_COST_BPS_CRYPTO = 22.5;
export const CLASS_YAHOO_RANGE = "10y";
export const CLASS_CASH_YIELD_SYMBOL = "BIL";
export const EWMAC_FLAT = 5;
export const ACCEL_FLAT = 2;

/** @deprecated use CLASS_SINGLE_CAP */
export const CLASS_MULTI_CAP = CLASS_SINGLE_CAP;
/** @deprecated use CLASS_COST_BPS_ETF */
export const CLASS_COST_BPS = CLASS_COST_BPS_ETF;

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

function waterfillUniform(raw: Record<string, number>, budget: number, cap: number): Record<string, number> {
  const caps: Record<string, number> = {};
  for (const key of Object.keys(raw)) caps[key] = cap;
  return waterfillCapped(raw, budget, caps);
}

/** PR #155 equal-slot weights (no BTC cap; one live class may take full budget). */
export function classWeightsEqualSlots(labels: Record<string, string>, gross = CLASS_GROSS): Record<string, number> {
  const scores: Record<string, number> = {};
  for (const [key, label] of Object.entries(labels)) {
    const score = slotScore(label);
    if (score > 0) scores[key] = score;
  }
  const active = Object.keys(scores);
  if (active.length === 0 || gross <= 0) return {};
  const anyTrend = active.some((key) => labels[key] === "trend");
  const budget = anyTrend ? gross : gross * CLASS_FADE;
  const cap = active.length === 1 ? budget : Math.min(CLASS_SINGLE_CAP, budget);
  return waterfillUniform(scores, budget, cap);
}

function ewmacScore(label: string, ewmac: number): number {
  if (!(ewmac > 0)) return 0;
  if (label === "trend") return ewmac;
  if (label === "fading") return ewmac * CLASS_FADE;
  return 0;
}

function capForKey(key: string, singleCap: number, btcCap: number): number {
  if (key === "crypto") return Math.min(singleCap, btcCap);
  return singleCap;
}

function waterfillCapped(
  raw: Record<string, number>,
  budget: number,
  caps: Record<string, number>,
): Record<string, number> {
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
    const offenders = Object.entries(proposed).filter(([key, weight]) => weight > (caps[key] ?? budget) + 1e-9);
    if (offenders.length === 0) {
      Object.assign(locked, proposed);
      break;
    }
    for (const [key] of offenders) {
      locked[key] = caps[key] ?? budget;
      delete free[key];
    }
  }
  const out: Record<string, number> = {};
  for (const [key, weight] of Object.entries(locked)) {
    if (weight > 1e-8) out[key] = weight;
  }
  return out;
}

/** EWMAC-weighted targets. Fractions of equity, summing to at most `gross`. */
export function classWeights(
  labels: Record<string, string>,
  ewmacByKey: Record<string, number | null | undefined>,
  opts: {
    gross?: number;
    singleCap?: number;
    btcCap?: number;
  } = {},
): Record<string, number> {
  const gross = opts.gross ?? CLASS_GROSS;
  const singleCap = opts.singleCap ?? CLASS_SINGLE_CAP;
  const btcCap = opts.btcCap ?? CLASS_BTC_CAP;

  const scores: Record<string, number> = {};
  for (const [key, label] of Object.entries(labels)) {
    const ew = ewmacByKey[key];
    if (ew == null || !Number.isFinite(ew)) continue;
    const score = ewmacScore(label, ew);
    if (score > 0) scores[key] = score;
  }
  const active = Object.keys(scores);
  if (active.length === 0 || gross <= 0) return {};
  const anyTrend = active.some((key) => labels[key] === "trend");
  const budget = anyTrend ? gross : gross * CLASS_FADE;
  const caps: Record<string, number> = {};
  for (const key of active) caps[key] = capForKey(key, singleCap, btcCap);
  return waterfillCapped(scores, budget, caps);
}

export function costBpsForAsset(asset: ClassAsset): number {
  return asset.crypto ? CLASS_COST_BPS_CRYPTO : CLASS_COST_BPS_ETF;
}

export function buildDailyReturns(bars: PriceBar[] | undefined): Map<string, number> {
  const out = new Map<string, number>();
  const clean = (bars ?? []).filter((b) => b.close > 0 && Number.isFinite(b.close));
  for (let i = 1; i < clean.length; i++) {
    const prev = clean[i - 1].close;
    const day = clean[i].date.slice(0, 10);
    out.set(day, clean[i].close / prev - 1);
  }
  return out;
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
  dataStale?: boolean;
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
  rebalances: number;
  totalCostsUsd: number;
  missingSymbols: string[];
  cashYieldSource: string | null;
  ledgerVersion: number;
};

type Lot = ClassLedgerLot;

type SimulationEngine = {
  profile: ClassRiskProfile;
  band: number;
  sameClose: boolean;
  flatCostBps: number | null;
  useBill: boolean;
  equalSlots: boolean;
};

function engineFor(profile: ClassRiskProfile): SimulationEngine {
  if (profile === "aggressive") {
    return {
      profile: "aggressive",
      band: 0.05,
      sameClose: true,
      flatCostBps: 5,
      useBill: false,
      equalSlots: true,
    };
  }
  return {
    profile: "conservative",
    band: CLASS_BAND,
    sameClose: false,
    flatCostBps: null,
    useBill: true,
    equalSlots: false,
  };
}

type SimOpts = {
  band?: number;
  persist?: boolean;
  ledger?: ClassBookLedger | null;
  profile?: ClassRiskProfile;
  stretchCrypto?: boolean;
};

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

type Prepared = {
  asset: ClassAsset;
  bars: PriceBar[];
  close: number[];
  index: Map<string, number>;
  ewmac: ForecastPoint[];
  accel: ForecastPoint[];
  missing: boolean;
};

function prepareSeries(
  series: Record<string, PriceBar[] | undefined>,
  stretchCrypto = true,
): { prepared: Prepared[]; missingSymbols: string[] } {
  const missingSymbols: string[] = [];
  const prepared = CLASS_ASSETS.map((asset) => {
    const bars = (series[asset.symbol] ?? []).filter((b) => b.close > 0 && Number.isFinite(b.close));
    if (bars.length < 2) missingSymbols.push(asset.symbol);
    const close = bars.map((b) => b.close);
    const bundle = close.length
      ? diagnoseSeries(close, { crypto: stretchCrypto && asset.crypto })
      : null;
    const index = new Map<string, number>();
    bars.forEach((bar, i) => index.set(bar.date.slice(0, 10), i));
    return {
      asset,
      bars,
      close,
      index,
      ewmac: bundle?.ewmac ?? [],
      accel: bundle?.accel ?? [],
      missing: bars.length < 2,
    };
  });
  return { prepared, missingSymbols };
}

function spyCalendar(prepared: Prepared[], requireAllForecasts: boolean): string[] {
  const spy = prepared.find((row) => row.asset.symbol === "SPY") ?? prepared.find((row) => !row.missing);
  if (!spy || spy.bars.length === 0) return [];
  if (!requireAllForecasts) return spy.bars.map((b) => b.date.slice(0, 10));
  const out: string[] = [];
  for (const bar of spy.bars) {
    const day = bar.date.slice(0, 10);
    const ready = prepared.every((cls) => {
      if (cls.missing) return false;
      const i = cls.index.get(day);
      if (i == null) return false;
      return finite(cls.ewmac[i]) != null && finite(cls.accel[i]) != null;
    });
    if (ready) out.push(day);
  }
  return out;
}

function runSimulation(
  prepared: Prepared[],
  calendar: string[],
  billReturns: Map<string, number>,
  missingSymbols: string[],
  opts: SimOpts,
  seed: ClassBookLedger | null,
): { book: ClassBook; ledger: ClassBookLedger } {
  const engine = engineFor(opts.profile ?? "conservative");
  const band = opts.band ?? engine.band;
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
      dataStale: asset.symbol === "BTC-USD" ? missingSymbols.includes(asset.symbol) : missingSymbols.includes(asset.symbol),
    }));

  const emptyLedger = (): ClassBookLedger => ({
    version: CLASS_LEDGER_VERSION,
    savedAt: new Date().toISOString(),
    start: calendar[0] ?? null,
    lastDay: calendar[0] ?? null,
    equity: CLASS_EQUITY,
    shares: {},
    lots: {},
    journal: [],
    monthly: [],
    rets: [],
    exposures: [],
    rebalances: 0,
    totalCostsUsd: 0,
  });

  if (calendar.length < 2) {
    const book: ClassBook = {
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
      rebalances: 0,
      totalCostsUsd: 0,
      missingSymbols,
      cashYieldSource: billReturns.size ? `Yahoo daily adjusted close, ${CLASS_CASH_YIELD_SYMBOL}` : null,
      ledgerVersion: CLASS_LEDGER_VERSION,
    };
    return { book, ledger: emptyLedger() };
  }

  let startIdx = 1;
  let equity = seed?.equity ?? CLASS_EQUITY;
  const shares: Record<string, number> = seed?.shares ? { ...seed.shares } : {};
  const lots: Record<string, Lot[]> = seed?.lots
    ? Object.fromEntries(Object.entries(seed.lots).map(([k, v]) => [k, v.map((lot) => ({ ...lot }))]))
    : {};
  const journal: ClassTrade[] = seed?.journal ? [...seed.journal] : [];
  const rets: number[] = seed?.rets ? [...seed.rets] : [];
  const exposures: number[] = seed?.exposures ? [...seed.exposures] : [];
  const monthly: { date: string; equity: number }[] = seed?.monthly ? [...seed.monthly] : [];
  let lastMonth = monthly.length ? monthly[monthly.length - 1].date.slice(0, 7) : "";
  let rebalances = seed?.rebalances ?? 0;
  let totalCostsUsd = seed?.totalCostsUsd ?? 0;
  let pending: { signalDay: string; executeDay: string; target: Record<string, number>; labels: Record<string, string> } | null =
    null;

  if (seed?.lastDay) {
    const idx = calendar.indexOf(seed.lastDay);
    if (idx >= 0) startIdx = Math.max(1, idx + 1);
  }

  const quote = (
    key: string,
    day: string,
  ): { i: number; px: number; posture: ClassPosture; ewmac: number; accel: number } | null => {
    const cls = prepared.find((row) => row.asset.key === key);
    if (!cls || cls.missing) return null;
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
    let cost = 0;
    for (const asset of CLASS_ASSETS) {
      const px = price[asset.key];
      if (!(px > 0)) continue;
      const old = shares[asset.key] ?? 0;
      const weight = target[asset.key] ?? 0;
      const next = weight > 0 ? (weight * equity) / px : 0;
      const delta = next - old;
      const bps = engine.flatCostBps ?? costBpsForAsset(asset);
      cost += Math.abs(delta) * px * (bps / 10_000);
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
    return cost;
  };

  const targetFor = (day: string) => {
    const labels: Record<string, string> = {};
    const ewmacMap: Record<string, number | null> = {};
    const price: Record<string, number> = {};
    const detail: Record<string, { posture: ClassPosture; ewmac: number; accel: number; px: number }> = {};
    let readyCount = 0;
    for (const asset of CLASS_ASSETS) {
      const row = quote(asset.key, day);
      if (!row) {
        labels[asset.key] = prepared.find((p) => p.asset.key === asset.key)?.missing ? "warming" : "warming";
        ewmacMap[asset.key] = null;
        continue;
      }
      readyCount += 1;
      labels[asset.key] = row.posture;
      ewmacMap[asset.key] = row.ewmac;
      price[asset.key] = row.px;
      detail[asset.key] = row;
    }
    const target: Record<string, number> = {};
    for (const asset of CLASS_ASSETS) target[asset.key] = 0;
    if (readyCount > 0) {
      Object.assign(
        target,
        engine.equalSlots ? classWeightsEqualSlots(labels) : classWeights(labels, ewmacMap),
      );
    }
    return { labels, price, detail, target, ewmacMap };
  };

  const startDay = seed?.start ?? calendar[0];

  const weightsAtClose = (day: string, eq: number) => {
    const current: Record<string, number> = {};
    if (eq <= 0) return current;
    const q = targetFor(day).price;
    for (const [key, sh] of Object.entries(shares)) {
      const px = q[key];
      if (px) current[key] = (sh * px) / eq;
    }
    return current;
  };

  if (!engine.sameClose && !seed && startIdx <= 1 && calendar.length >= 2) {
    const day0 = calendar[0];
    const t0 = targetFor(day0);
    const current0 = weightsAtClose(day0, equity);
    const drift0 = CLASS_ASSETS.some((asset) => Math.abs((current0[asset.key] ?? 0) - (t0.target[asset.key] ?? 0)) >= band);
    if (drift0) {
      pending = { signalDay: day0, executeDay: calendar[1], target: t0.target, labels: t0.labels };
    }
  }

  const loopFrom = engine.sameClose ? 0 : startIdx;

  for (let step = loopFrom; step < calendar.length - (engine.sameClose ? 1 : 0); step++) {
    if (engine.sameClose) {
      const day = calendar[step];
      const nxt = calendar[step + 1];
      const snap = targetFor(day);
      const current = weightsAtClose(day, equity);
      const moved =
        step === 0 ||
        CLASS_ASSETS.some((asset) => Math.abs((current[asset.key] ?? 0) - (snap.target[asset.key] ?? 0)) >= band);
      let cost = 0;
      if (moved) {
        cost = rebalance(day, snap.target, snap.price, snap.labels);
        if (cost > 0) {
          rebalances += 1;
          totalCostsUsd += cost;
        }
      }
      let held = 0;
      let dayPnl = 0;
      for (const [key, sh] of Object.entries(shares)) {
        const px0 = snap.price[key];
        const row = quote(key, nxt);
        const px1 = row?.px;
        if (px0) held += sh * px0;
        if (px0 && px1) dayPnl += sh * (px1 - px0);
      }
      if (engine.useBill) {
        const billRet = billReturns.get(nxt) ?? 0;
        const cashPct = equity > 0 ? Math.max(0, 1 - held / equity) : 1;
        dayPnl += equity * cashPct * billRet;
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
      continue;
    }

    const day = calendar[step];
    const prev = calendar[step - 1];

    let cost = 0;
    if (pending && pending.executeDay === day) {
      const execPrices = targetFor(day).price;
      const c = rebalance(day, pending.target, execPrices, pending.labels);
      if (c > 0) {
        rebalances += 1;
        totalCostsUsd += c;
      }
      cost += c;
      pending = null;
    }

    const prevPrices = targetFor(prev).price;
    const dayPrices = targetFor(day).price;
    let held = 0;
    let dayPnl = 0;
    for (const [key, sh] of Object.entries(shares)) {
      const px0 = prevPrices[key];
      const px1 = dayPrices[key];
      if (px0) held += sh * px0;
      if (px0 && px1) dayPnl += sh * (px1 - px0);
    }
    if (engine.useBill) {
      const billRet = billReturns.get(day) ?? 0;
      const cashPct = equity > 0 ? Math.max(0, 1 - held / equity) : 1;
      dayPnl += equity * cashPct * billRet;
    }

    const base = Math.max(equity, 1);
    exposures.push(held / base);
    equity = equity + dayPnl - cost;
    rets.push((dayPnl - cost) / base);

    const snap = targetFor(day);
    const current = weightsAtClose(day, equity);
    const drifted = CLASS_ASSETS.some((asset) => Math.abs((current[asset.key] ?? 0) - (snap.target[asset.key] ?? 0)) >= band);
    if (drifted && step < calendar.length - 1) {
      pending = { signalDay: day, executeDay: calendar[step + 1], target: snap.target, labels: snap.labels };
    }

    const month = day.slice(0, 7);
    if (month !== lastMonth) {
      monthly.push({ date: day, equity });
      lastMonth = month;
    }
  }

  const lastDay = calendar[calendar.length - 1];
  const latest = targetFor(lastDay);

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
      posture: row?.posture ?? (seriesRow?.missing ? "warming" : "warming"),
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
      dataStale: seriesRow?.missing ?? false,
    };
  });

  const realized = journal.reduce((s, trade) => s + trade.pnlUsd, 0);
  const unrealized = holdings.reduce((s, row) => s + row.unrealizedPnl, 0);
  const wins = journal.filter((trade) => trade.pnlUsd > 0).length;
  const stats = metrics(rets);
  const grossWeight = holdings.reduce((s, row) => s + row.weight, 0);

  const book: ClassBook = {
    start: startDay,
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
    rebalances,
    totalCostsUsd,
    missingSymbols,
    cashYieldSource: billReturns.size ? `Yahoo daily adjusted close, ${CLASS_CASH_YIELD_SYMBOL}` : null,
    ledgerVersion: CLASS_LEDGER_VERSION,
  };

  return {
    book,
    ledger: {
      version: CLASS_LEDGER_VERSION,
      savedAt: new Date().toISOString(),
      start: startDay,
      lastDay,
      equity,
      shares: { ...shares },
      lots: Object.fromEntries(Object.entries(lots).map(([k, v]) => [k, v.map((lot) => ({ ...lot }))])),
      journal: [...journal],
      monthly: [...monthly],
      rets: [...rets],
      exposures: [...exposures],
      rebalances,
      totalCostsUsd,
    },
  };
}

/**
 * Walk the six classes on the SPY calendar. Signals use the prior close;
 * fills execute on the next session. Optionally continues a persisted ledger.
 */
export function simulateClassBook(
  series: Record<string, PriceBar[] | undefined>,
  opts: SimOpts & { billBars?: PriceBar[] } = {},
): ClassBook {
  const profile = opts.profile ?? "conservative";
  const stretch = opts.stretchCrypto ?? profile === "conservative";
  const { prepared, missingSymbols } = prepareSeries(series, stretch);
  const calendar = spyCalendar(prepared, profile === "aggressive");
  const billReturns = engineFor(profile).useBill ? buildDailyReturns(opts.billBars) : new Map();
  const seed = opts.ledger ?? null;
  return runSimulation(prepared, calendar, billReturns, missingSymbols, { ...opts, profile }, seed).book;
}

export async function simulateClassBookPersisted(
  series: Record<string, PriceBar[] | undefined>,
  billBars?: PriceBar[],
): Promise<ClassBook> {
  const ledger = await readClassBookLedger();
  const { prepared, missingSymbols } = prepareSeries(series, true);
  const calendar = spyCalendar(prepared, false);
  const billReturns = buildDailyReturns(billBars);
  const { book, ledger: next } = runSimulation(
    prepared,
    calendar,
    billReturns,
    missingSymbols,
    { persist: true, ledger, profile: "conservative" },
    ledger,
  );
  if (book.end) {
    await writeClassBookLedger(next);
  }
  return book;
}