import { NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/paginate";
import { evaluateFreshness } from "@/lib/freshness";

export const revalidate = 900;

type RunRow = {
  run_id: string;
  asof_date: string;
  names_held: number | null;
  names_queued: number | null;
  headline: string | null;
  computed_at: string | null;
};

type BookRow = {
  symbol: string;
  run_id: string | null;
  status: string;
  company_name: string | null;
  sector: string | null;
  etf: string | null;
  entry_date: string | null;
  entry_px: number | null;
  last_px: number | null;
  ret_pct: number | null;
  ret20_pct: number | null;
  ext_pct: number | null;
  session_n: number | null;
  rank: number | null;
};

export async function GET() {
  try {
    const sb = createServerClient();
    const runs = await fetchAll<RunRow>(
      sb,
      "leader_scan_runs",
      "run_id, asof_date, names_held, names_queued, headline, computed_at",
      (q) => q.order("computed_at", { ascending: false })
    );
    const latest = runs[0] ?? null;
    if (!latest) {
      return NextResponse.json({
        summary: null,
        book: [],
        headline: null,
        stale: true,
      });
    }
    const book = await fetchAll<BookRow>(
      sb,
      "leader_scan_book",
      `symbol, run_id, status, company_name, sector, etf, entry_date, entry_px, last_px,
       ret_pct, ret20_pct, ext_pct, session_n, rank`
    );
    const fresh = evaluateFreshness(latest.asof_date);
    return NextResponse.json({
      summary: {
        runId: latest.run_id,
        asOfDate: latest.asof_date,
        namesHeld: latest.names_held,
        namesQueued: latest.names_queued,
        headline: latest.headline,
        computedAt: latest.computed_at,
      },
      book: book
        .filter((row) => row.run_id === latest.run_id)
        .map((row) => ({
          symbol: row.symbol,
          status: row.status,
          companyName: row.company_name,
          sector: row.sector,
          etf: row.etf,
          entryDate: row.entry_date,
          entry: row.entry_px,
          last: row.last_px,
          retPct: row.ret_pct,
          ret20Pct: row.ret20_pct,
          extPct: row.ext_pct,
          sessionN: row.session_n,
          rank: row.rank,
        })),
      headline: latest.headline,
      stale: fresh.stale,
      signalsSuppressed: fresh.signalsSuppressed,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Leader scan unavailable";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
