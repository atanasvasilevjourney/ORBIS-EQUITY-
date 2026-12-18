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
  simulateClassBookPersisted,
} from "@/lib/classRotation";
import { fetchYahooDaily } from "@/lib/yahooDaily";
import type { PriceBar } from "@/lib/trendDiagnostics";

export const revalidate = 600;

const DISCLAIMER =
  "Paper class book on ten-year daily history aligned with /diagnostics. Active classes are sized by EWMAC strength with BTC capped at 20% and every class at 50%. Idle cash earns BIL daily return. Signal at the close; fills execute the next session (10 bps ETFs, 22.5 bps BTC). Not investment advice.";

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

  const book = await simulateClassBookPersisted(series, billSeries.length ? billSeries : undefined);

  const body = {
    disclaimer: DISCLAIMER,
    missing: Array.from(new Set(missing.concat(book.missingSymbols))),
    stale,
    source: "Yahoo Finance daily, adjusted",
    cashYieldSource: book.cashYieldSource,
    config: {
      equityStart: CLASS_EQUITY,
      gross: CLASS_GROSS,
      classCap: CLASS_SINGLE_CAP,
      btcCap: CLASS_BTC_CAP,
      band: CLASS_BAND,
      bandAltCompared: CLASS_BAND_ALT,
      costBpsEtf: CLASS_COST_BPS_ETF,
      costBpsCrypto: CLASS_COST_BPS_CRYPTO,
      sizing: "ewmac-strength",
      execution: "next-session-close",
      historyRange: CLASS_YAHOO_RANGE,
    },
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

  responseCache = { expires: now + 600_000, body };
  return NextResponse.json(body);
}