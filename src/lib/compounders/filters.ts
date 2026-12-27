import type { UniverseMemberRow, MarketCapRow } from "@/lib/universeDesk";
import { filterSymbolsForIndexDesk, type IndexDeskId } from "@/lib/universeDesk";

export type CompoundersUniverse =
  | "all_us"
  | "sp500"
  | "ndx100"
  | "smid_10b"
  | "smid_2b";

export function parseCompoundersLayout(raw: string | null): string {
  const v = (raw ?? "roic").toLowerCase();
  const allowed = new Set(["roic", "fcf", "balance", "dupont", "risk", "growth", "dcf", "reverse_dcf"]);
  return allowed.has(v) ? v : "roic";
}

export function resolveCompoundersSymbols(
  universe: string,
  members: UniverseMemberRow[],
  caps: MarketCapRow[]
): Set<string> | null {
  const capMap = new Map(caps.map((c) => [c.symbol, c.market_cap ?? 0]));
  const active = members.filter((m) => m.is_active !== false && m.symbol);

  if (universe === "all_us") {
    return new Set(
      active.filter((m) => (m.country ?? "US").toUpperCase() === "US").map((m) => m.symbol)
    );
  }
  if (universe === "sp500") {
    return new Set(filterSymbolsForIndexDesk("sp500", members, caps));
  }
  if (universe === "ndx100") {
    return new Set(filterSymbolsForIndexDesk("ndx100", members, caps));
  }
  if (universe === "smid_10b") {
    return new Set(
      active
        .filter((m) => {
          const mc = capMap.get(m.symbol);
          return mc != null && mc > 0 && mc < 10e9;
        })
        .map((m) => m.symbol)
    );
  }
  if (universe === "smid_2b") {
    return new Set(
      active
        .filter((m) => {
          const mc = capMap.get(m.symbol);
          return mc != null && mc > 0 && mc < 2e9;
        })
        .map((m) => m.symbol)
    );
  }
  return null;
}

export type QvmRow = Record<string, unknown>;

/** Multi-bagger hunt: quality + positive FCF + smaller cap + valuation spread. */
export function applyMultibaggerPreset(rows: QvmRow[]): QvmRow[] {
  return rows.filter((r) => {
    const score = r.roic_stability_score as number | null;
    const fcf = r.fcf_latest as number | null;
    const mcap = r.market_cap as number | null;
    const spread = r.reverse_dcf_spread as number | null;
    const verdict = r.reverse_dcf_verdict as string | null;
    if (r.is_financial_sector) return false;
    if (!r.has_sufficient_history) return false;
    if (score == null || score < 55) return false;
    if (fcf == null || fcf <= 0) return false;
    if (mcap == null || mcap <= 0 || mcap > 15e9) return false;
    if (spread != null && spread >= 0.02) return true;
    if (verdict === "UNDERVALUED") return true;
    return (r.dcf_margin_of_safety as number | null) != null && (r.dcf_margin_of_safety as number) > 0.1;
  });
}

export function deskToCompoundersUniverse(desk: IndexDeskId): CompoundersUniverse {
  if (desk === "sp500" || desk === "sp500_top100") return "sp500";
  if (desk === "ndx100") return "ndx100";
  return "all_us";
}