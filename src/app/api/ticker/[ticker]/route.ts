import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase/server";
import { isIgnorableReadError } from "@/lib/supabase/errors";
import { resolveTickerAlias } from "@/lib/tickerAlias";

export const revalidate = 900; // 15-minute cache — EOD data

export async function GET(
  _req: NextRequest,
  { params }: { params: { ticker: string } }
) {
  const { ticker: rawTicker } = params;
  const requested = rawTicker.toUpperCase();
  const ticker = resolveTickerAlias(requested);
  if (!/^[A-Z0-9.\-]{1,20}$/i.test(ticker)) {
    return NextResponse.json({ error: "Invalid ticker format" }, { status: 400 });
  }
  const sb = createServerClient();

  // Fetch all data for this ticker in parallel
  const [radarRes, fundRes, universeRes, earningsRes, insiderRes] = await Promise.all([
    sb.from("trend_radar").select("*").eq("symbol", ticker).single(),
    sb.from("fundamentals_snapshot").select("*").eq("symbol", ticker).single(),
    sb.from("universe_members").select("*").eq("symbol", ticker).single(),
    sb.from("earnings_calendar").select("*").eq("ticker", ticker).order("event_date", { ascending: false }).limit(8),
    sb.from("insider_trades_snapshot").select("*").eq("symbol", ticker).order("filing_date", { ascending: false }).limit(10),
  ]);

  const queryError = [radarRes, fundRes, universeRes, earningsRes, insiderRes].find(
    (r) => r.error && !isIgnorableReadError(r.error)
  );
  if (queryError?.error) {
    console.error("Supabase ticker query error:", queryError.error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }

  const hasUniverse = Boolean(universeRes.data);
  const hasTape = Boolean(radarRes.data || fundRes.data);
  if (!hasUniverse && !hasTape) {
    return NextResponse.json(
      { error: "Ticker not found", symbol: ticker },
      { status: 404 }
    );
  }

  const universe = universeRes.data ?? {
    symbol: ticker,
    company_name: null,
    sector: null,
    industry: null,
    country: null,
    exchange: null,
    tier: null,
    is_active: false,
  };

  return NextResponse.json({
    requestedSymbol: requested,
    resolvedSymbol: ticker,
    radar: radarRes.data,
    fundamentals: fundRes.data,
    universe,
    offIndexDesk: !hasUniverse,
    earnings: earningsRes.data ?? [],
    insiderTrades: insiderRes.data ?? [],
  });
}