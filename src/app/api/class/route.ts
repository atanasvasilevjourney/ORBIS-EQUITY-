import { NextResponse } from "next/server";
import {
  CLASS_ASSETS,
  CLASS_BAND,
  CLASS_BAND_ALT,
  CLASS_BTC_CAP,
  CLASS_COST_BPS_CRYPTO,
  CLASS_COST_BPS_ETF,
  CLASS_CASH_YIELD_SYMBOL,
  CLASS_EQUITY,
  CLASS_GROSS,
  CLASS_SINGLE_CAP,
  CLASS_YAHOO_RANGE,
  simulateClassBook,
  simulateClassBookPersisted,
  type ClassBook,
} from "@/lib/classRotation";
import {
  CLASS_RESEARCH_BENCHMARKS,
  CLASS_RISK_PROFILES,
  type ClassRiskProfile,
} from "@/lib/classRotationProfiles";
import { fetchYahooDaily } from "@/lib/yahooDaily";
import type { PriceBar } from "@/lib/trendDiagnostics";

export const revalidate = 600;

type ApiCache = { expires: number; body: Record<string, unknown> };
let responseCache: ApiCache | null = null;

function round(v: number | null, digits = 2): number | null {
  if (v == null || !Number.isFinite(v)) return null;
  const m = 10 ** digits;
  return Math.round(v * m) / m;
}

async function loadSeries(): Promise<{
  series: Record<string, PriceBar[]>;
  missing: string[];
  stale: string[];
}> {
  const missing: string[] = [];
  const stale: string[] = [];
  const series: Record<string, PriceBar[]> = {};
  const asOf = Date.now();
  await Promise.all(
    CLASS_ASSETS.map(async (asset) => {
      const bars = await fetchYahooDaily(asset.symbol, CLASS_YAHOO_RANGE);
      if (bars.length < 2) {
        missing.push(asset.symbol);
        series[asset.symbol] = [];
        return;
      }
      const lastTs = new Date(`${bars[bars.length - 1].date.slice(0, 10)}T20:00:00Z`).getTime();
      if (asOf - lastTs > 4 * 24 * 60 * 60 * 1000) stale.push(asset.symbol);
      series[asset.symbol] = bars.map((bar) => ({
        date: bar.date,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
      }));
    }),
  );
  return { series, missing, stale };
}

function serializeBook(book: ClassBook, profile: ClassRiskProfile) {
  return {
    meta: CLASS_RISK_PROFILES[profile],
    summary: {
      start: book.start,
      asOf: book.end,
      equity: round(book.equity),
      pnlUsd: round(book.pnlUsd),
      realizedPnlUsd: round(book.realizedPnlUsd),
      unrealizedPnlUsd: round(book.unrealizedPnlUsd),
      cagr: round(book.cagr, 4),
      sharpe: round(book.sharpe, 2),
      maxDrawdown: round(book.maxDrawdown, 4),
      exposure: round(book.exposure, 4),
      cashWeight: round(book.cashWeight, 4),
      closedTrades: book.closedTrades,
      winRatePct: round(book.winRatePct, 1),
      rebalances: book.rebalances,
      totalCostsUsd: round(book.totalCostsUsd),
      ledgerVersion: book.ledgerVersion,
    },
    holdings: book.holdings.map((row) => ({
      ...row,
      ewmac: round(row.ewmac, 1),
      accel: round(row.accel, 1),
      weight: round(row.weight, 4),
      heldWeight: round(row.heldWeight, 4),
      last: round(row.last, 2),
      dayPct: round(row.dayPct, 2),
      shares: round(row.shares, 4),
      entry: round(row.entry, 2),
      notional: round(row.notional),
      unrealizedPnl: round(row.unrealizedPnl),
    })),
    journal: book.journal.slice(0, 40).map((trade) => ({
      ...trade,
      shares: round(trade.shares, 4),
      entry: round(trade.entry, 2),
      exit: round(trade.exit, 2),
      pnlUsd: round(trade.pnlUsd),
      returnPct: round(trade.returnPct, 2),
    })),
    monthly: book.monthly.map((point) => ({ date: point.date, equity: round(point.equity) })),
  };
}

export async function GET() {
  const now = Date.now();
  if (responseCache && responseCache.expires > now) {
    return NextResponse.json(responseCache.body);
  }

  const { series, missing, stale } = await loadSeries();
  const billBars = await fetchYahooDaily(CLASS_CASH_YIELD_SYMBOL, CLASS_YAHOO_RANGE);
  const billSeries: PriceBar[] =
    billBars.length >= 2
      ? billBars.map((bar) => ({
          date: bar.date,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
        }))
      : [];

  const conservative = await simulateClassBookPersisted(series, billSeries.length ? billSeries : undefined);
  const aggressive = simulateClassBook(series, {
    profile: "aggressive",
    billBars: billSeries.length ? billSeries : undefined,
    stretchCrypto: false,
  });

  const body = {
    disclaimer:
      "Paper class rotation on the same macro classes as /diagnostics. Pick Investor (safe exposure) or Quant (high appetite). Research benchmarks are ~10y backtests; live marks follow each rule set. Not investment advice.",
    missing: Array.from(new Set(missing.concat(conservative.missingSymbols, aggressive.missingSymbols))),
    stale,
    source: "Yahoo Finance daily, adjusted",
    cashYieldSource: conservative.cashYieldSource,
    research: CLASS_RESEARCH_BENCHMARKS,
    config: {
      equityStart: CLASS_EQUITY,
      gross: CLASS_GROSS,
      classCap: CLASS_SINGLE_CAP,
      btcCap: CLASS_BTC_CAP,
      band: CLASS_BAND,
      bandAltCompared: CLASS_BAND_ALT,
      costBpsEtf: CLASS_COST_BPS_ETF,
      costBpsCrypto: CLASS_COST_BPS_CRYPTO,
      historyRange: CLASS_YAHOO_RANGE,
    },
    profiles: {
      conservative: serializeBook(conservative, "conservative"),
      aggressive: serializeBook(aggressive, "aggressive"),
    },
    // Legacy single-book fields (Investor / safe) for older clients
    summary: serializeBook(conservative, "conservative").summary,
    holdings: serializeBook(conservative, "conservative").holdings,
    journal: serializeBook(conservative, "conservative").journal,
    monthly: serializeBook(conservative, "conservative").monthly,
  };

  responseCache = { expires: now + 600_000, body };
  return NextResponse.json(body);
}