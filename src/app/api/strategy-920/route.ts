import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/paginate";
import {
  hitIsActionable,
  scanStrategy920,
  STRATEGY_920_DEFAULTS,
  type Strategy920Hit,
  type Strategy920Phase,
} from "@/lib/strategy920";
import {
  STRATEGY_920_DEFAULT_SYMBOLS,
  STRATEGY_920_SCAN_MAX_SYMBOLS,
} from "@/lib/strategy920Config";
import { fetchYahooIntraday } from "@/lib/yahooIntraday";

export const revalidate = 0;
export const maxDuration = 60;

const MIN_BARS = 28;

const DISCLAIMER =
  "9/20 EMA trend-continuation heuristic on 2m bars (ABCD-style pullback). Entries cluster at the 20 EMA; " +
  "partials at the 9, extensions toward session high/low. Not a trade signal — validate with your own book.";

export type Strategy920ApiRow = Strategy920Hit & {
  symbol: string;
  companyName: string;
};

async function resolveUniverse(sb: ReturnType<typeof createServerClient>): Promise<string[]> {
  const out = new Set<string>(STRATEGY_920_DEFAULT_SYMBOLS.map((s) => s.toUpperCase()));
  try {
    const rows = await fetchAll<{ symbol: string }>(sb, "ema200_universe", "symbol");
    for (const r of rows) {
      if (r.symbol) out.add(r.symbol.toUpperCase());
    }
  } catch {
    /* optional */
  }
  return Array.from(out).slice(0, STRATEGY_920_SCAN_MAX_SYMBOLS);
}

async function companyNames(sb: ReturnType<typeof createServerClient>, symbols: string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (!symbols.length) return map;
  try {
    const { data } = await sb.from("fundamentals_latest").select("symbol, company_name").in("symbol", symbols);
    for (const row of data ?? []) {
      if (row.symbol) map.set(row.symbol, row.company_name ?? row.symbol);
    }
  } catch {
    /* optional */
  }
  return map;
}

async function mapPool<T, R>(items: T[], concurrency: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let i = 0;
  async function worker() {
    while (i < items.length) {
      const idx = i++;
      results[idx] = await fn(items[idx]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()));
  return results;
}

export async function GET(req: NextRequest) {
  const phase = req.nextUrl.searchParams.get("phase") as Strategy920Phase | "all" | null;
  const side = req.nextUrl.searchParams.get("side") as "long" | "short" | "all" | null;
  const minScore = Number(req.nextUrl.searchParams.get("minScore") ?? "35");
  const actionableOnly = req.nextUrl.searchParams.get("actionable") !== "0";

  const sb = createServerClient();
  const symbols = await resolveUniverse(sb);
  const names = await companyNames(sb, symbols);

  const scanned = await mapPool(symbols, 6, async (symbol) => {
    let bars = await fetchYahooIntraday(symbol, "2m");
    let interval: 2 | 5 = 2;
    if (bars.length < STRATEGY_920_DEFAULTS.minTrendBars + 25) {
      bars = await fetchYahooIntraday(symbol, "5m");
      interval = 5;
    }
    if (bars.length < MIN_BARS) return null;
    const hit = scanStrategy920(bars, interval);
    if (!hit) return null;
    return { symbol, hit };
  });

  let rows: Strategy920ApiRow[] = scanned
    .filter((x): x is { symbol: string; hit: Strategy920Hit } => x != null)
    .map(({ symbol, hit }) => ({
      ...hit,
      symbol,
      companyName: names.get(symbol) ?? symbol,
    }))
    .filter((r) => r.score >= minScore)
    .filter((r) => (actionableOnly ? hitIsActionable(r) : true))
    .filter((r) => (side && side !== "all" ? r.side === side : true))
    .filter((r) => (phase && phase !== "all" ? r.phase === phase : true));
  rows.sort((a, b) => b.score - a.score);

  const sessionDate = rows[0]?.sessionDate ?? null;
  const headline = rows.length
    ? `${rows.length} 9/20 setups · ${sessionDate ?? "session"}`
    : "No active 9/20 pullbacks in scan universe";

  return NextResponse.json({
    sessionDate,
    headline,
    names: rows.length,
    rows,
    universeSize: symbols.length,
    interval: "2m",
    disclaimer: DISCLAIMER,
    dataSource: "yahoo_intraday_live",
  });
}