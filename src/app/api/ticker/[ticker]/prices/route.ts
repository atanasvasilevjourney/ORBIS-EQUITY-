import { NextRequest, NextResponse } from "next/server";
import { scaleOhlc } from "@/lib/adjustOhlc";
import { createServerClient } from "@/lib/supabase/server";
import { fetchYahooDaily } from "@/lib/yahooDaily";
import { resolveTickerAlias } from "@/lib/tickerAlias";

export const revalidate = 900;

export async function GET(
  req: NextRequest,
  { params }: { params: { ticker: string } }
) {
  const ticker = resolveTickerAlias(params.ticker ?? "");
  if (!ticker || !/^[A-Z0-9.\-]{1,20}$/.test(ticker)) {
    return NextResponse.json({ error: "Invalid ticker" }, { status: 400 });
  }

  const days = Math.min(parseInt(req.nextUrl.searchParams.get("days") ?? "180", 10), 730);
  const sb = createServerClient();

  const since = new Date();
  since.setDate(since.getDate() - days);
  const sinceStr = since.toISOString().slice(0, 10);

  const { data, error } = await sb
    .from("prices_daily")
    .select("date, open, high, low, close, adj_close, volume")
    .eq("symbol", ticker)
    .gte("date", sinceStr)
    .order("date", { ascending: true });

  if (error) {
    console.error("prices query error:", error);
    return NextResponse.json({
      symbol: ticker,
      bars: [],
      source: "EOD",
      delayed: true,
    });
  }

  let bars = (data ?? []).map((r) => {
    const close = Number(r.close);
    const scaled = scaleOhlc(
      {
        open: Number(r.open ?? r.close),
        high: Number(r.high ?? r.close),
        low: Number(r.low ?? r.close),
        close,
      },
      r.adj_close == null ? close : Number(r.adj_close)
    );
    return {
      time: r.date,
      open: scaled.open,
      high: scaled.high,
      low: scaled.low,
      close: scaled.close,
      volume: r.volume,
    };
  });

  let source = "prices_daily";
  if (bars.length < 20) {
    const yahoo = await fetchYahooDaily(ticker, "2y");
    if (yahoo.length > bars.length) {
      bars = yahoo.map((b) => ({
        time: b.date,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume,
      }));
      source = "yahoo_eod";
    }
  }

  return NextResponse.json({
    symbol: ticker,
    bars,
    source,
    delayed: true,
  });
}