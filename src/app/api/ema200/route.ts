import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/paginate";
import { isMissingRelation } from "@/lib/supabase/errors";
import {
  daysSinceRibbonTouch,
  ribbonDistAtr,
  ribbonDistPct,
  ribbonDistUsd,
} from "@/lib/ema200Distance";
import { finiteNumber } from "@/lib/adjustOhlc";
import { ema200SupplementSet } from "@/lib/ema200Config";
import { selectScanUniverse } from "@/lib/ema200ScanSelect";
import { computeEma200FeaturesForSymbols, computeEma200FeaturesLive } from "@/lib/ema200LiveScan";
import { fetchRecentEma200Features } from "@/lib/ema200FeaturesLoad";
import { parseSymbolsQueryParam } from "@/lib/symbolsQuery";
import { resolveUniverseDesk } from "@/lib/resolveIndexDesk";
import { structureLabel } from "@/lib/ema200EdgeRules";
import {
  EMA200_DEFAULTS,
  classifyEma200State,
  tradingViewUrl,
  weeklyContextFromRow,
  type Ema200FeatureRow,
  type Ema200WatchState,
} from "@/lib/ema200Watchlist";

export const revalidate = 900;
/** Live scan from prices_daily can take ~30–60s on cold start. */
export const maxDuration = 60;

type FeatureDbRow = {
  symbol: string;
  bar_date: string;
  close: number | null;
  ema200: number | null;
  ema200_high: number | null;
  dist_atr: number | null;
  ribbon_dist_atr: number | null;
  days_above: number | null;
  above60: number | null;
  confirm_reversal: boolean | null;
  crossover_retest: boolean | null;
  confirm_quality: boolean | null;
  ema_structure_state: string | null;
  weekly_above: boolean | null;
  ema200_slope: number | null;
  rvol: number | null;
  regime: string | null;
};

type UniverseRow = {
  symbol: string;
  company_name: string | null;
  sector: string | null;
  country: string | null;
};

type FundRow = {
  symbol: string;
  price: number | null;
  market_cap: number | null;
  average_volume: number | null;
};

function coerceFeature(r: FeatureDbRow): FeatureDbRow {
  return {
    ...r,
    bar_date: String(r.bar_date).slice(0, 10),
    close: finiteNumber(r.close),
    ema200: finiteNumber(r.ema200),
    ema200_high: finiteNumber(r.ema200_high),
    dist_atr: finiteNumber(r.dist_atr),
    ribbon_dist_atr: finiteNumber(r.ribbon_dist_atr),
    days_above: finiteNumber(r.days_above),
    above60: finiteNumber(r.above60),
    ema200_slope: finiteNumber(r.ema200_slope),
    rvol: finiteNumber(r.rvol),
  };
}

function groupHistoryBySymbol(rows: FeatureDbRow[]): Map<string, FeatureDbRow[]> {
  const m = new Map<string, FeatureDbRow[]>();
  for (const r of rows) {
    const list = m.get(r.symbol) ?? [];
    list.push(r);
    m.set(r.symbol, list);
  }
  return m;
}

function priorBar(history: FeatureDbRow[], asOfDate: string): FeatureDbRow | null {
  const sorted = [...history].sort((a, b) => a.bar_date.localeCompare(b.bar_date));
  const idx = sorted.findIndex((b) => b.bar_date === asOfDate);
  if (idx <= 0) return null;
  return sorted[idx - 1];
}

function mapRow(
  r: FeatureDbRow,
  opts: Partial<typeof EMA200_DEFAULTS>,
  ctx: {
    asOfDate: string;
    history: FeatureDbRow[];
    uMap: Map<string, UniverseRow>;
    fMap: Map<string, FundRow>;
    indexMap: Map<string, string | null>;
    deskScan: boolean;
  }
) {
  const feat: Ema200FeatureRow = {
    symbol: r.symbol,
    bar_date: r.bar_date,
    close: r.close,
    ema200: r.ema200,
    ema200_high: r.ema200_high,
    dist_atr: r.dist_atr,
    ribbon_dist_atr: r.ribbon_dist_atr,
    days_above: r.days_above,
    above60: r.above60,
    confirm_reversal: r.confirm_reversal,
    crossover_retest: r.crossover_retest,
    confirm_quality: r.confirm_quality,
    ema_structure_state: r.ema_structure_state,
    weekly_above: r.weekly_above,
    ema200_slope: r.ema200_slope,
    rvol: r.rvol,
    regime: r.regime,
  };
  const state = classifyEma200State(feat, opts);
  const onList = state != null;
  if (!onList && !ctx.deskScan) return null;

  const prev = priorBar(ctx.history, ctx.asOfDate);
  const prevFeat: Ema200FeatureRow | null = prev
    ? {
        symbol: prev.symbol,
        close: prev.close,
        ema200: prev.ema200,
        ema200_high: prev.ema200_high,
        dist_atr: prev.dist_atr,
        ribbon_dist_atr: prev.ribbon_dist_atr,
        days_above: prev.days_above,
        above60: prev.above60,
        ema200_slope: prev.ema200_slope,
      }
    : null;
  const distAtr = ribbonDistAtr(feat);
  const prevDistAtr = prevFeat ? ribbonDistAtr(prevFeat) : null;
  const distDeltaAtr =
    distAtr != null && prevDistAtr != null ? distAtr - prevDistAtr : null;

  const u = ctx.uMap.get(r.symbol);
  const f = ctx.fMap.get(r.symbol);
  const tag = ctx.indexMap.get(r.symbol);
  const weeklyContext = weeklyContextFromRow(feat);

  return {
    symbol: r.symbol,
    companyName: u?.company_name ?? "",
    sector: u?.sector ?? "",
    country: u?.country ?? "US",
    indexTag: tag ?? null,
    barDate: r.bar_date,
    lane: onList ? "watchlist" : "desk",
    state: (state ?? "DESK") as Ema200WatchState | "DESK",
    setup: state ?? (ctx.deskScan ? "SCAN" : null),
    weeklyContext,
    close: r.close,
    ema200: r.ema200,
    ema200High: r.ema200_high,
    distAtr,
    ribbonDistAtr: r.ribbon_dist_atr,
    closeDistAtr: r.dist_atr,
    distUsd: ribbonDistUsd(r.close, r.ema200, r.ema200_high),
    distPct: ribbonDistPct(r.close, r.ema200, r.ema200_high),
    distDeltaAtr,
    prevDistAtr,
    daysSinceRibbonTouch: daysSinceRibbonTouch(
      ctx.history.map((h) => ({
        bar_date: h.bar_date,
        ribbon_dist_atr: h.ribbon_dist_atr,
        dist_atr: h.dist_atr,
      })),
      ctx.asOfDate
    ),
    daysAbove: r.days_above,
    above60: r.above60,
    ema200Slope: r.ema200_slope,
    rvol: r.rvol,
    regime: r.regime,
    emaStructure: r.ema_structure_state,
    emaStructureLabel: structureLabel(r.ema_structure_state),
    marketCap: f?.market_cap ?? null,
    price: f?.price ?? r.close,
    tradingViewUrl: tradingViewUrl(r.symbol),
  };
}

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const limit = Math.min(parseInt(sp.get("limit") ?? "500", 10), 500);
    const sb = createServerClient();
    const watchlistInput = parseSymbolsQueryParam(sp.get("symbols"));
    const resolved = await resolveUniverseDesk(sb, sp.get("universe"), watchlistInput);
    const deskSymbols =
      resolved.desk === "watchlist" && resolved.symbols.length > 0 ? resolved.symbols : [];
    const indexDeskFilter =
      resolved.desk !== "watchlist" && resolved.symbols.length > 0
        ? new Set(resolved.symbols)
        : null;
    const deskScan = sp.get("desk") === "1" || deskSymbols.length > 0;
    const showAllNear = sp.get("near") === "1" || deskScan;

    let features: FeatureDbRow[] = [];
    let dataSource: "ema200_features" | "prices_daily_live" = "ema200_features";
    try {
      features = await fetchRecentEma200Features(sb);
    } catch (err) {
      if (!isMissingRelation(err)) throw err;
    }

    if (!features.length) {
      try {
        features = deskSymbols.length
          ? await computeEma200FeaturesForSymbols(sb, deskSymbols)
          : await computeEma200FeaturesLive(sb);
        dataSource = "prices_daily_live";
      } catch (liveErr) {
        console.error("EMA200 live scan failed:", liveErr);
      }
    } else if (deskSymbols.length) {
      try {
        const extra = await computeEma200FeaturesForSymbols(sb, deskSymbols);
        if (extra.length) {
          const liveSyms = new Set(extra.map((r) => r.symbol));
          features = [...features.filter((f) => !liveSyms.has(f.symbol)), ...extra];
          dataSource = "prices_daily_live";
        }
      } catch (liveErr) {
        console.error("EMA200 desk symbol scan failed:", liveErr);
      }
    }

    if (!features.length) {
      return NextResponse.json({
        mode: "watchlist_only",
        asOfDate: null,
        disclaimer:
          "No EMA200 feature rows yet. Apply supabase migrations 021 + 026 + 038, run pipeline.ema200_scanner.jobs.nightly, or ensure prices_daily has at least 200 adjusted sessions per symbol.",
        rows: [],
        watch: [],
        confirmed: [],
      });
    }

    features = features.map(coerceFeature);
    const scan = selectScanUniverse(features);
    if (!scan.asOfDate) {
      return NextResponse.json({
        mode: "watchlist_only",
        asOfDate: null,
        disclaimer: "EMA200 features had no usable bar dates.",
        rows: [],
        watch: [],
        confirmed: [],
      });
    }
    const latestDate = scan.asOfDate;
    type ScannerUniverseRow = { symbol: string; index_tag: string | null; asset_class: string | null };
    let scannerUniverse: ScannerUniverseRow[] = [];
    try {
      scannerUniverse = await fetchAll<ScannerUniverseRow>(
        sb,
        "ema200_universe",
        "symbol, index_tag, asset_class",
        (q) => q.eq("active", true).eq("asset_class", "equity")
      );
    } catch (err) {
      if (!isMissingRelation(err)) throw err;
    }
    const supplements = ema200SupplementSet();
    const allowedSymbols = new Set(scannerUniverse.map((u) => u.symbol));
    for (const s of Array.from(supplements)) allowedSymbols.add(s);
    const indexMap = new Map(scannerUniverse.map((u) => [u.symbol, u.index_tag]));
    for (const s of Array.from(supplements)) indexMap.set(s, "supplement");

    if (deskSymbols.length) {
      for (const s of deskSymbols) {
        allowedSymbols.add(s);
        indexMap.set(s, "desk");
      }
    }

    const latestRows = scan.latest.filter((r) => {
      if (deskSymbols.length) return deskSymbols.includes(r.symbol);
      if (indexDeskFilter) return indexDeskFilter.has(r.symbol);
      return allowedSymbols.size === 0 || allowedSymbols.has(r.symbol) || supplements.has(r.symbol);
    });

    const opts = showAllNear
      ? { ...EMA200_DEFAULTS, requireUptrend: false, requireCloseAboveEma: false, above60Min: 0 }
      : EMA200_DEFAULTS;

    const [universe, fundamentals] = await Promise.all([
      fetchAll<UniverseRow>(
        sb,
        "universe_members",
        "symbol, company_name, sector, country",
        (q) => q.eq("is_active", true)
      ),
      fetchAll<FundRow>(
        sb,
        "fundamentals_snapshot",
        "symbol, price, market_cap, average_volume"
      ),
    ]);
    const uMap = new Map(universe.map((u) => [u.symbol, u]));
    const fMap = new Map(fundamentals.map((f) => [f.symbol, f]));

    const historyBySymbol = groupHistoryBySymbol(features);
    const ctxBase = { asOfDate: latestDate, uMap, fMap, indexMap, deskScan };

    const mapped = latestRows
      .map((r) =>
        mapRow(r, opts, {
          ...ctxBase,
          history: historyBySymbol.get(r.symbol) ?? [r],
        })
      )
      .filter(Boolean) as NonNullable<ReturnType<typeof mapRow>>[];

    const listRows = mapped.filter((r) => r.state === "WATCH" || r.state === "CONFIRMED");
    const watch = listRows
      .filter((r) => r.state === "WATCH")
      .sort((a, b) => (a.distAtr ?? 99) - (b.distAtr ?? 99))
      .slice(0, limit);
    const confirmed = listRows
      .filter((r) => r.state === "CONFIRMED")
      .sort((a, b) => (a.distAtr ?? 99) - (b.distAtr ?? 99))
      .slice(0, limit);
    const deskRows = deskScan
      ? mapped
          .filter((r) => r.lane === "desk")
          .sort((a, b) => (a.distAtr ?? 99) - (b.distAtr ?? 99))
      : [];

    const rows = deskScan
      ? [...watch, ...confirmed, ...deskRows].slice(0, limit)
      : [...watch, ...confirmed].slice(0, limit);

    return NextResponse.json({
      mode: deskScan ? "desk_scan" : "watchlist_only",
      asOfDate: latestDate,
      universe: deskSymbols.length ? "desk_nasdaq" : resolved.universeKey,
      universeCount: deskSymbols.length || allowedSymbols.size || null,
      deskSymbols: deskSymbols.length ? deskSymbols : undefined,
      shortlistAtr: EMA200_DEFAULTS.shortlistAtr,
      disclaimer:
        dataSource === "prices_daily_live"
          ? "Live scan from prices_daily. Apply migration 038 + nightly job for cached confirm/weekly fields. Single 200 EMA watchlist: WATCH (≤1.5 ATR ribbon, trend context) and CONFIRMED (experimental reversal candle)."
          : "S&P 500 + Nasdaq-100. Single 200 EMA watchlist — WATCH = at ribbon with trend context; CONFIRMED (experimental) = reversal candle at EMA. weeklyContext = last completed week vs weekly EMA200 (badge only).",
      dataSource,
      filter: showAllNear ? "near_ema_relaxed" : "unified_watchlist",
      rows,
      watch,
      confirmed,
      desk: deskRows,
    });
  } catch (err) {
    console.error("EMA200 watchlist API error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}