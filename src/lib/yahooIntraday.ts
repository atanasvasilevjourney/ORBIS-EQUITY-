import { cachedYahooJson } from "@/lib/yahooCache";

export type YahooIntradayBar = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
};

function clampBar(
  o: number,
  h: number,
  l: number,
  c: number,
  vol: number | undefined,
  time: number
): YahooIntradayBar | null {
  if (![o, h, l, c].every((n) => Number.isFinite(n) && n > 0)) return null;
  if (h < l || (vol != null && (!Number.isFinite(vol) || vol < 0))) return null;
  const high = Math.max(h, o, c);
  const low = Math.min(l, o, c);
  if (low > high) return null;
  return { time, open: o, high, low, close: c, volume: vol };
}

/** Yahoo intraday candles (`2m` or `5m`, up to 5d history). */
export async function fetchYahooIntraday(
  ticker: string,
  interval: "2m" | "5m" = "2m"
): Promise<YahooIntradayBar[]> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?interval=${interval}&range=5d&includePrePost=false`;
  try {
    const body = await cachedYahooJson(`${interval}:${ticker}`, 90_000, async () => {
      const res = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0 IskrelEquity-Terminal" },
        next: { revalidate: 90 },
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) return null;
      return res.json();
    });
    if (!body) return [];
    const result = body?.chart?.result?.[0];
    const ts: number[] = result?.timestamp ?? [];
    const q = result?.indicators?.quote?.[0] ?? {};
    const out: YahooIntradayBar[] = [];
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