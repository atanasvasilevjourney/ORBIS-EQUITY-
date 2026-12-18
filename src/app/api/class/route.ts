import { NextResponse } from "next/server";
import { CLASS_ASSETS, CLASS_BAND, CLASS_COST_BPS, CLASS_EQUITY, CLASS_GROSS, CLASS_MULTI_CAP, simulateClassBook } from "@/lib/classRotation";
import { fetchYahooDaily } from "@/lib/yahooDaily";
import type { PriceBar } from "@/lib/trendDiagnostics";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const maxDuration = 60;

const DISCLAIMER =
  "Paper class book on the same five-year daily history as the trend page. A trending class takes a full slot, a fading class takes half, and a downtrend is cash. One live class can use 90% of equity. Several classes share that budget, capped at 50% each. Fills at the close, 5 bps per side. Not investment advice.";

function round(v: number | null, digits = 2): number | null {
  if (v == null || !Number.isFinite(v)) return null;
  const m = 10 ** digits;
  return Math.round(v * m) / m;
}

export async function GET() {
  const missing: string[] = [];
  const series: Record<string, PriceBar[]> = {};
  await Promise.all(
    CLASS_ASSETS.map(async (asset) => {
      const bars = await fetchYahooDaily(asset.symbol, "5y");
      if (bars.length < 2) {
        missing.push(asset.symbol);
        series[asset.symbol] = [];
        return;
      }
      series[asset.symbol] = bars.map((bar) => ({
        date: bar.date,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
      }));
    }),
  );

  const book = simulateClassBook(series);
  return NextResponse.json({
    disclaimer: DISCLAIMER,
    missing,
    source: "Yahoo Finance daily, adjusted",
    config: {
      equityStart: CLASS_EQUITY,
      gross: CLASS_GROSS,
      classCap: CLASS_MULTI_CAP,
      band: CLASS_BAND,
      costBps: CLASS_COST_BPS,
      sizing: "equal-slot",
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
  });
}
