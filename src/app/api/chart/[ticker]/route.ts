import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase/server";
import { scaleOhlc } from "@/lib/adjustOhlc";
import { projectSwing } from "@/lib/chartEma";
import { computeVolatilityStudy } from "@/lib/chartVolatility";
import { rateLimitAllowed } from "@/lib/rateLimit";
import { vwapOverlaysForIntraday } from "@/lib/vwap";
import { cachedYahooJson } from "@/lib/yahooCache";
import { fetchYahooDaily } from "@/lib/yahooDaily";
import { resolveTickerAlias } from "@/lib/tickerAlias";

export const revalidate = 300;

type Candle = { time: string | number; open: number; high: number; low: number; close: number; volume?: number };

function sma(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = [];
  let acc = 0;
  for (let i = 0; i < values.length; i++) {
    acc += values[i];
    if (i >= period) acc -= values[i - period];
    out.push(i >= period - 1 ? acc / period : null);
  }
  return out;
}

function clampBar(o: number, h: number, l: number, c: number, vol?: number, time?: string | number): Candle | null {
  if (![o, h, l, c].every(n => Number.isFinite(n) && n > 0)) return null;
  if (h < l || (vol != null && (!Number.isFinite(vol) || vol < 0))) return null;
  const high = Math.max(h, o, c);
  const low = Math.min(l, o, c);
  if (low > high) return null;
  return { time: time as string | number, open: o, high, low, close: c, volume: vol };
}

async function yahoo5m(ticker: string): Promise<Candle[]> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?interval=5m&range=5d&includePrePost=false`;
  try {
    const body = await cachedYahooJson(`5m:${ticker}`, 120_000, async () => {
      const res = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0 IskrelEquity-Terminal" },
        next: { revalidate: 120 },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return null;
      return res.json();
    });
    if (!body) return [];
    const result = body?.chart?.result?.[0];
    const ts: number[] = result?.timestamp ?? [];
    const q = result?.indicators?.quote?.[0] ?? {};
    const out: Candle[] = [];
    let lastTs = -1;
    for (let i = 0; i < ts.length; i++) {
      if (!Number.isInteger(ts[i]) || ts[i] <= lastTs) continue;
      const bar = clampBar(
        Number(q.open?.[i]),
        Number(q.high?.[i]),
        Number(q.low?.[i]),
        Number(q.close?.[i]),
        q.volume?.[i] != null ? Number(q.volume[i]) : undefined,
        ts[i]
      );
      if (!bar) continue;
      lastTs = ts[i];
      out.push(bar);
    }
    return out;
  } catch {
    return [];
  }
}

export async function GET(
  req: NextRequest,
  { params }: { params: { ticker: string } }
) {
  const ticker = resolveTickerAlias(params.ticker || "");
  if (!/^[A-Z0-9.\-]{1,20}$/.test(ticker)) {
    return NextResponse.json({ error: "Invalid ticker" }, { status: 400 });
  }
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  if (!rateLimitAllowed(`chart:${ip}`, 30, 60_000)) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }
  const requested = req.nextUrl.searchParams.get("interval") === "5m" ? "5m" : "1d";
  const raw = req.nextUrl.searchParams.get("basis") === "raw";

  try {
    if (requested === "5m") {
      const candles = await yahoo5m(ticker);
      if (candles.length >= 20) {
        const { session, anchored, anchorLabel } = vwapOverlaysForIntraday(candles);
        return NextResponse.json({
          ticker,
          interval: "5m",
          source: "yahoo",
          candles,
          vwapSession: session,
          vwapAnchored: anchored,
          vwapAnchorLabel: anchorLabel,
        });
      }
    }

    const sb = createServerClient();
    const { data, error } = await sb
      .from("prices_daily")
      .select("date, open, high, low, close, adj_close, volume")
      .eq("symbol", ticker)
      .order("date", { ascending: false })
      .limit(2000);
    if (error) {
      console.error("chart query", error);
      return NextResponse.json({
        ticker,
        interval: "1d",
        source: "prices_daily",
        candles: [],
        sma20: [],
        fallbackFrom5m: requested === "5m",
      });
    }
    let candles: Candle[] = (data ?? [])
      .map((r) => {
        const close = Number(r.close);
        const scaled = scaleOhlc(
          {
            open: Number(r.open ?? r.close),
            high: Number(r.high ?? r.close),
            low: Number(r.low ?? r.close),
            close,
          },
          raw || r.adj_close == null ? close : Number(r.adj_close)
        );
        return clampBar(
          scaled.open,
          scaled.high,
          scaled.low,
          scaled.close,
          r.volume != null ? Number(r.volume) : undefined,
          String(r.date).slice(0, 10)
        );
      })
      .filter((c): c is Candle => c != null)
      .reverse();
    let source = "prices_daily";
    // Analysis and bias are computed on raw prices_daily bars. Never splice
    // adjusted history into those series or silently change their price basis.
    if (!raw && candles.length < 1200) {
      const yahoo = await fetchYahooDaily(ticker, "10y");
      const fromYahoo = yahoo
        .map((b) => clampBar(b.open, b.high, b.low, b.close, b.volume, b.date))
        .filter((c): c is Candle => c != null);
      if (fromYahoo.length > candles.length &&
          (!candles.length || fromYahoo[fromYahoo.length - 1].time >= candles[candles.length - 1].time)) {
        candles = fromYahoo;
        source = "yahoo_eod";
      }
    }
    const projected = projectSwing(candles, 400);
    const view = projected.candles;
    const closes = view.map((c) => c.close);
    const volatility = computeVolatilityStudy(view);
    return NextResponse.json({
      ticker,
      interval: "1d",
      source,
      basis: raw ? "raw" : "adjusted",
      delayed: source === "yahoo_eod",
      candles: view,
      sma20: sma(closes, 20),
      swing: projected.swing,
      volatility,
      fallbackFrom5m: requested === "5m",
    });
  } catch (err) {
    console.error("Chart API error:", err);
    return NextResponse.json({
      ticker,
      interval: requested,
      source: "none",
      candles: [],
      sma20: [],
    });
  }
}
