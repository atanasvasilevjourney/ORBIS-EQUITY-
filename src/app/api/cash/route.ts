import { NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/paginate";
import { EMPTY_CASH } from "@/lib/liteDeskApi";
import { evaluateFreshness } from "@/lib/freshness";
import { gateSide, staleHeadline } from "@/lib/signalGate";
import { isResearchDeskEligible } from "@/lib/equityUniverseFilter";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type RunRow = {
  run_id: string;
  asof_date: string;
  names: number | null;
  tema_slots: number | null;
  carver_slots: number | null;
  gross_leverage: number | null;
  headline: string | null;
  config: Record<string, unknown> | null;
  computed_at: string | null;
};

type NameRow = {
  symbol: string;
  run_id: string | null;
  company_name: string | null;
  sector: string | null;
  last_px: number | null;
  perp_symbol: string | null;
  venue: string | null;
  venue_listed: boolean | null;
  mark_px: number | null;
  funding_8h: number | null;
  funding_ann: number | null;
  tema_side: string | null;
  tema_grade: string | null;
  tema_score: number | null;
  tema_t8: number | null;
  tema_t21: number | null;
  tema_t55: number | null;
  tema_stop: number | null;
  tema_tp: number | null;
  macd: number | null;
  macd_signal: number | null;
  macd_hist: number | null;
  macd_action: string | null;
  tema_weight_pct: number | null;
  tema_notional: number | null;
  tema_leverage: number | null;
  tema_margin: number | null;
  tema_liq: number | null;
  tema_shares: number | null;
  carver_forecast: number | null;
  carver_ewmac_fast: number | null;
  carver_ewmac_slow: number | null;
  carver_vol: number | null;
  carver_side: string | null;
  carver_notional: number | null;
  carver_leverage: number | null;
  carver_margin: number | null;
  carver_liq: number | null;
  carver_shares: number | null;
  atr: number | null;
  atr_pct: number | null;
  in_tema_book: boolean | null;
  in_carver_book: boolean | null;
  skip_reason: string | null;
  rationale: string | null;
};

function mapName(r: NameRow) {
  const temaShort = r.tema_side === "SELL";
  const carverShort = r.carver_side === "SELL";
  return {
    ticker: r.symbol,
    companyName: r.company_name ?? "",
    sector: r.sector ?? "",
    last: r.last_px,
    perpSymbol: r.perp_symbol,
    venue: r.venue,
    venueListed: Boolean(r.venue_listed),
    mark: r.mark_px,
    funding8h: r.funding_8h,
    fundingAnn: r.funding_ann,
    temaSide: temaShort ? "FLAT" : r.tema_side,
    temaGrade: r.tema_grade,
    temaScore: r.tema_score,
    temaT9: r.tema_t8,
    temaT99: r.tema_t21,
    temaT199: r.tema_t55,
    temaT8: r.tema_t8,
    temaT21: r.tema_t21,
    temaT55: r.tema_t55,
    temaStop: r.tema_stop,
    temaTp: r.tema_tp,
    macd: r.macd,
    macdSignal: r.macd_signal,
    macdHist: r.macd_hist,
    macdAction: r.macd_action,
    temaWeightPct: r.tema_weight_pct,
    temaNotional: temaShort ? 0 : r.tema_notional,
    temaLeverage: r.tema_leverage,
    temaMargin: r.tema_margin,
    temaLiq: r.tema_liq,
    temaShares: r.tema_shares,
    carverForecast: r.carver_forecast,
    carverEwmacFast: r.carver_ewmac_fast,
    carverEwmacSlow: r.carver_ewmac_slow,
    carverVol: r.carver_vol,
    carverSide: carverShort ? "FLAT" : r.carver_side,
    carverNotional: carverShort ? 0 : r.carver_notional,
    carverLeverage: r.carver_leverage,
    carverMargin: r.carver_margin,
    carverLiq: r.carver_liq,
    carverShares: r.carver_shares,
    atr: r.atr,
    atrPct: r.atr_pct,
    inTemaBook: Boolean(r.in_tema_book) && !temaShort,
    inCarverBook: Boolean(r.in_carver_book) && !carverShort,
    skipReason: r.skip_reason,
    rationale: r.rationale,
  };
}

export async function GET() {
  try {
    const sb = createServerClient();
    const runs = await fetchAll<RunRow>(
      sb,
      "perp_runs",
      "run_id, asof_date, names, tema_slots, carver_slots, gross_leverage, headline, config, computed_at",
      (q) => q.order("computed_at", { ascending: false })
    );
    const latest = runs[0] ?? null;
    if (!latest) {
      return NextResponse.json({
        summary: null,
        names: [],
        temaBook: [],
        macdClosed: [],
        carverBook: [],
        headline: null,
        config: null,
        stale: true,
      });
    }
    const universe = await fetchAll<{
      symbol: string;
      tier?: string | null;
      company_name?: string | null;
      sector?: string | null;
      industry?: string | null;
      is_active?: boolean | null;
    }>(sb, "universe_members", "symbol, tier, company_name, sector, industry, is_active", (q) =>
      q.eq("is_active", true)
    );
    const eligible = new Set(universe.filter(isResearchDeskEligible).map((u) => u.symbol));

    const rows = await fetchAll<NameRow>(sb, "perp_names", "*");
    const names = rows
      .filter((r) => r.run_id === latest.run_id && eligible.has(r.symbol))
      .map(mapName);
    const temaBook = names
      .filter((n) => n.inTemaBook)
      .sort((a, b) => (b.temaScore ?? 0) - (a.temaScore ?? 0));
    const macdClosed = names
      .filter((n) => n.macdAction === "CLOSE" && (n.temaSide === "BUY" || n.temaSide === "SELL"))
      .sort((a, b) => (b.temaScore ?? 0) - (a.temaScore ?? 0));
    const carverBook = names
      .filter((n) => n.inCarverBook)
      .sort((a, b) => Math.abs(b.carverForecast ?? 0) - Math.abs(a.carverForecast ?? 0));

    const fresh = evaluateFreshness(latest.asof_date);
    const stale = fresh.stale;
    const suppress = fresh.signalsSuppressed;
    const maskName = (n: ReturnType<typeof mapName>) => ({
      ...n,
      temaSide: gateSide(n.temaSide, suppress) ?? "FLAT",
      carverSide: gateSide(n.carverSide, suppress) ?? "FLAT",
      inTemaBook: suppress ? false : n.inTemaBook,
      inCarverBook: suppress ? false : n.inCarverBook,
    });
    const maskedNames = names.map(maskName);
    const listed = names.filter((n) => n.venueListed).length;
    const cfg = latest.config && typeof latest.config === "object" ? latest.config : {};

    type PaperRunRow = {
      equity: number;
      realized_pnl: number;
      unrealized_pnl: number;
      cash_usd: number;
      deployed_usd: number | null;
    };
    type JournalRow = {
      id: string;
      symbol: string;
      shares: number;
      entry_price: number;
      exit_price: number;
      pnl_usd: number;
      return_pct: number | null;
      exit_reason: string | null;
      exited_at: string;
    };

    let paper: {
      equity: number;
      realizedPnl: number;
      unrealizedPnl: number;
      cashUsd: number;
      deployedUsd: number;
    } | null = null;
    let journal: {
      id: string;
      ticker: string;
      sleeve: string | null;
      shares: number;
      entry: number;
      exit: number;
      pnlUsd: number;
      returnPct: number | null;
      exitReason: string | null;
      exitedAt: string;
    }[] = [];
    const journalSummary = { closedTrades: 0, realizedPnlUsd: 0, winRatePct: null as number | null };

    try {
      const paperRun = await sb
        .from("paper_cash_runs")
        .select("equity, realized_pnl, unrealized_pnl, cash_usd, deployed_usd")
        .order("computed_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (paperRun.data && !paperRun.error) {
        const pr = paperRun.data as PaperRunRow;
        paper = {
          equity: pr.equity,
          realizedPnl: pr.realized_pnl,
          unrealizedPnl: pr.unrealized_pnl,
          cashUsd: pr.cash_usd,
          deployedUsd: pr.deployed_usd ?? 0,
        };
      }
      const journalDb = await fetchAll<JournalRow>(
        sb,
        "trading_journal",
        `id, symbol, shares, entry_price, exit_price, pnl_usd, return_pct,
         exit_reason, exited_at`,
        (q) => q.eq("desk", "cash").order("exited_at", { ascending: false })
      );
      journal = journalDb.map((j) => ({
        id: j.id,
        ticker: j.symbol,
        sleeve: j.exit_reason?.includes("carver")
          ? "carver"
          : j.exit_reason?.includes("tema") || j.exit_reason === "macd_close"
            ? "tema"
            : null,
        shares: j.shares,
        entry: j.entry_price,
        exit: j.exit_price,
        pnlUsd: j.pnl_usd,
        returnPct: j.return_pct,
        exitReason: j.exit_reason,
        exitedAt: j.exited_at,
      }));
      journalSummary.closedTrades = journal.length;
      journalSummary.realizedPnlUsd = journal.reduce((s, t) => s + (t.pnlUsd ?? 0), 0);
      journalSummary.winRatePct =
        journal.length > 0
          ? (journal.filter((t) => (t.pnlUsd ?? 0) > 0).length / journal.length) * 100
          : null;
    } catch {
      // migration 039 not applied yet
    }

    return NextResponse.json({
      summary: {
        names: latest.names,
        temaSlots: latest.tema_slots,
        carverSlots: latest.carver_slots,
        grossLeverage: latest.gross_leverage,
        deployed: typeof cfg.deployed === "number" ? cfg.deployed : null,
        book: typeof cfg.book === "string" ? cfg.book : "cash",
        asOfDate: latest.asof_date,
        runId: latest.run_id,
        lastRunAt: latest.computed_at,
        listed,
        synthetic: names.length - listed,
        regime: typeof cfg.regime === "string" ? cfg.regime : "LIVE",
        drawdown: typeof cfg.drawdown === "number" ? cfg.drawdown : null,
        ddScalar: typeof cfg.ddScalar === "number" ? cfg.ddScalar : null,
        maxDrawdown: typeof cfg.maxDrawdown === "number" ? cfg.maxDrawdown : null,
        activeForecasts: typeof cfg.activeForecasts === "number" ? cfg.activeForecasts : null,
        paperEquity: paper?.equity ?? null,
        totalPnlUsd: paper != null ? paper.equity - 100_000 : null,
        realizedPnlUsd: paper?.realizedPnl ?? null,
        unrealizedPnlUsd: paper?.unrealizedPnl ?? null,
      },
      paper,
      journal,
      journalSummary,
      names: maskedNames.sort((a, b) => a.ticker.localeCompare(b.ticker)),
      temaBook: suppress ? [] : temaBook,
      macdClosed: suppress ? [] : macdClosed,
      carverBook: suppress ? [] : carverBook,
      headline: staleHeadline(latest.headline, suppress),
      config: latest.config,
      stale,
      signalsSuppressed: suppress,
    });
  } catch (err) {
    console.error("Cash desk API error:", err);
    return NextResponse.json({ ...EMPTY_CASH, headline: "Cash TEMA desk unavailable" });
  }
}
