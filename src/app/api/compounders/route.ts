import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/paginate";
import { isMissingRelation } from "@/lib/supabase/errors";
import {
  applyMultibaggerPreset,
  parseCompoundersLayout,
  resolveCompoundersSymbols,
} from "@/lib/compounders/filters";
import { DEFAULT_RANK_BY, LAYOUT_COLUMNS, type CompoundersLayout } from "@/lib/compounders/layouts";

export const revalidate = 900;

const SELECT_COLS =
  "symbol, company_name, sector, industry, tier, market_cap, years_of_history, has_sufficient_history, is_financial_sector, " +
  "roic_latest, roic_avg_10y, roic_volatility_10y, roic_stability_ratio, roic_stability_score, history_roic_10y, " +
  "fcf_latest, fcf_margin_latest, fcf_margin_median_10y, history_fcf_margin_10y, " +
  "debt_to_equity, interest_coverage, cash_to_debt, fcf_to_debt, " +
  "roe_latest, net_profit_margin, asset_turnover, financial_leverage, dupont_revenue, dupont_net_income, dupont_total_assets, dupont_total_equity, " +
  "return_on_risk_3y, return_on_risk_5y, return_on_risk_10y, " +
  "revenue_cagr_10y, earnings_cagr_10y, fcf_cagr_10y, history_revenue_10y, " +
  "dcf_value, dcf_margin_of_safety, dcf_fcf_basis, dcf_growth_rate_used, " +
  "reverse_dcf_implied_growth, reverse_dcf_revenue_cagr, reverse_dcf_spread, reverse_dcf_verdict, computed_at";

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const layout = parseCompoundersLayout(sp.get("layout")) as CompoundersLayout;
    const universe = sp.get("universe") ?? "all_us";
    const preset = sp.get("preset");
    const search = (sp.get("search") ?? "").trim().toUpperCase();
    const rankBy = sp.get("rank_by") ?? DEFAULT_RANK_BY[layout] ?? "symbol";
    const asc = sp.get("sort") === "asc";
    const page = Math.max(1, parseInt(sp.get("page") ?? "1", 10) || 1);
    const limit = Math.min(500, Math.max(1, parseInt(sp.get("limit") ?? "100", 10) || 100));

    const sb = createServerClient();

    let rows: Record<string, unknown>[];
    try {
      rows = await fetchAll(sb, "quality_valuation_metrics", SELECT_COLS);
    } catch (err) {
      if (isMissingRelation(err)) {
        return NextResponse.json({
          rows: [],
          layout,
          pending: true,
          message: "Run migration 044 and backfill pipelines to populate quality_valuation_metrics.",
          rankByOptions: LAYOUT_COLUMNS[layout].filter((c) => c.rankable).map((c) => c.key),
        });
      }
      throw err;
    }

    if (!rows.length) {
      return NextResponse.json({
        rows: [],
        layout,
        pending: true,
        message: "No computed metrics yet. Run SEC annual backfill, price history, and quality_valuation compute.",
        rankByOptions: LAYOUT_COLUMNS[layout].filter((c) => c.rankable).map((c) => c.key),
      });
    }

    type MemberRow = {
      symbol: string;
      tier: string | null;
      country: string | null;
      exchange: string | null;
      is_active: boolean | null;
    };
    type CapRow = { symbol: string; market_cap: number | null };

    const [members, caps] = await Promise.all([
      fetchAll<MemberRow>(sb, "universe_members", "symbol, tier, country, exchange, is_active"),
      fetchAll<CapRow>(sb, "fundamentals_snapshot", "symbol, market_cap"),
    ]);

    const allowed = resolveCompoundersSymbols(universe, members, caps);
    if (allowed) {
      rows = rows.filter((r) => allowed.has(String(r.symbol)));
    }

    if (preset === "multibagger") {
      rows = applyMultibaggerPreset(rows);
    }

    if (search) {
      rows = rows.filter(
        (r) =>
          String(r.symbol).includes(search) ||
          String(r.company_name ?? "")
            .toUpperCase()
            .includes(search)
      );
    }

    const rankKey = LAYOUT_COLUMNS[layout].some((c) => c.key === rankBy) ? rankBy : DEFAULT_RANK_BY[layout];

    rows.sort((a, b) => {
      const av = a[rankKey];
      const bv = b[rankKey];
      if (av == null && bv == null) return String(a.symbol).localeCompare(String(b.symbol));
      if (av == null) return 1;
      if (bv == null) return -1;
      if (typeof av === "number" && typeof bv === "number") {
        return asc ? av - bv : bv - av;
      }
      return asc
        ? String(av).localeCompare(String(bv))
        : String(bv).localeCompare(String(av));
    });

    const total = rows.length;
    const start = (page - 1) * limit;
    const pageRows = rows.slice(start, start + limit);

    return NextResponse.json({
      rows: pageRows,
      layout,
      universe,
      preset: preset ?? null,
      rankBy: rankKey,
      sort: asc ? "asc" : "desc",
      page,
      limit,
      total,
      pending: false,
      rankByOptions: LAYOUT_COLUMNS[layout].filter((c) => c.rankable).map((c) => c.key),
      columns: LAYOUT_COLUMNS[layout],
    });
  } catch (err) {
    console.error("compounders API error", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}