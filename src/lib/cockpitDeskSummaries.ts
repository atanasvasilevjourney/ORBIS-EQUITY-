/** Latest desk run summaries for cockpit (server-side, Phase 1). */

import type { SupabaseClient } from "@supabase/supabase-js";
import { buildEarningsNewsSummary, earningsSummaryWindowDays } from "@/lib/earningsNewsSummary";
import { skewMetricsFromNames, type SkewNameMetric } from "@/lib/skewDeskSummary";

async function latestRow<T>(
  sb: SupabaseClient,
  table: string,
  columns: string,
  orderCol = "computed_at"
): Promise<T | null> {
  const { data, error } = await sb
    .from(table)
    .select(columns)
    .order(orderCol, { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) return null;
  return data as T | null;
}

export type CockpitDeskSummaries = {
  earningsBeats: number;
  earningsMisses: number;
  earningsUpcoming: number;
  newsCount: number;
  skewNames: number;
  skewAtm: number | null;
  skewWeekend: string | null;
  orbGappers: number;
  orbBreakouts: number;
  analysisBuys: number;
  analysisSells: number;
  quantNames: number;
  quantSharpe: number | null;
  biasLongs: number;
  biasShorts: number;
  cashTema: number;
  cashCarver: number;
  triangleSetups: number;
  triangleBreakouts: number;
};

const HOMEPAGE_EARNINGS_DAYS = 30;

export async function fetchCockpitDeskSummaries(sb: SupabaseClient): Promise<CockpitDeskSummaries> {
  const { pastDate } = earningsSummaryWindowDays(HOMEPAGE_EARNINGS_DAYS);
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();

  const [skewDesk, orb, analysis, quant, bias, cash, earningsRes, newsRes, triangleRun, triangleBreakoutsRes] =
    await Promise.all([
    loadSkewDesk(sb),
    latestRow<{ names: number | null; breakouts: number | null }>(sb, "orb_runs", "names, breakouts"),
    latestRow<{ buys: number | null; sells: number | null }>(sb, "analysis_runs", "buys, sells"),
    latestRow<{ names: number | null; allocations: Record<string, unknown> | null }>(
      sb,
      "quantropy_runs",
      "names, allocations"
    ),
    latestRow<{ longs: number | null; shorts: number | null }>(sb, "bias_runs", "longs, shorts"),
    latestRow<{ tema_slots: number | null; carver_slots: number | null }>(
      sb,
      "perp_runs",
      "tema_slots, carver_slots"
    ),
    sb
      .from("earnings_calendar")
      .select("ticker, event_date, confirmed, surprise_pct")
      .gte("event_date", pastDate)
      .order("event_date", { ascending: false })
      .limit(500),
    sb
      .from("news_items")
      .select("id")
      .gte("published_at", weekAgo)
      .order("published_at", { ascending: false })
      .limit(50),
    latestRow<{ names: number | null }>(sb, "triangle_scan_runs", "names", "asof_date"),
    (async () => {
      const { count, error } = await sb
        .from("triangle_setups")
        .select("symbol", { count: "exact", head: true })
        .or("status.eq.breakout_up,status.eq.breakout_down");
      if (error) return 0;
      return count ?? 0;
    })(),
  ]);

  const earningsRows = earningsRes.data ?? [];
  const earningsMapped = earningsRows.map((e) => ({
    confirmed: e.confirmed,
    surprisePct: e.surprise_pct,
  }));
  const news = newsRes.data ?? [];
  const earningsSummary = buildEarningsNewsSummary(earningsMapped, news.length);

  const alloc = quant?.allocations;
  const equalSharpe =
    alloc && typeof alloc === "object" && !Array.isArray(alloc)
      ? (alloc as { equal?: { sharpe?: number } }).equal?.sharpe ?? null
      : null;

  return {
    earningsBeats: earningsSummary.beats,
    earningsMisses: earningsSummary.misses,
    earningsUpcoming: earningsSummary.upcoming,
    newsCount: earningsSummary.totalNews,
    skewNames: skewDesk.names,
    skewAtm: skewDesk.avgAtmIv,
    skewWeekend: skewDesk.weekendRichest,
    orbGappers: orb?.names ?? 0,
    orbBreakouts: orb?.breakouts ?? 0,
    analysisBuys: analysis?.buys ?? 0,
    analysisSells: analysis?.sells ?? 0,
    quantNames: quant?.names ?? 0,
    quantSharpe: equalSharpe,
    biasLongs: bias?.longs ?? 0,
    biasShorts: bias?.shorts ?? 0,
    cashTema: cash?.tema_slots ?? 0,
    cashCarver: cash?.carver_slots ?? 0,
    triangleSetups: triangleRun?.names ?? 0,
    triangleBreakouts: triangleBreakoutsRes ?? 0,
  };
}

async function loadSkewDesk(sb: SupabaseClient): Promise<{
  names: number;
  avgAtmIv: number | null;
  weekendRichest: string | null;
}> {
  const run = await latestRow<{ run_id: string; names: number | null }>(sb, "skew_runs", "run_id, names");
  if (!run?.run_id) {
    return { names: 0, avgAtmIv: null, weekendRichest: null };
  }
  const { data, error } = await sb
    .from("skew_names")
    .select("symbol, atm_iv, weekend_ratio")
    .eq("run_id", run.run_id);
  if (error) {
    return { names: run.names ?? 0, avgAtmIv: null, weekendRichest: null };
  }
  const metrics = skewMetricsFromNames((data ?? []) as SkewNameMetric[]);
  return {
    names: run.names ?? 0,
    avgAtmIv: metrics.avgAtmIv,
    weekendRichest: metrics.weekendRichest,
  };
}