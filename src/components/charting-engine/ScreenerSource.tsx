"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { parseSymbolsQueryParam } from "@/lib/symbolsQuery";
import { Workspace } from "./Workspace";
import { useDeskData } from "./useDeskData";
import { ScoreboardRow, type ScreenerRow } from "@/components/scoreboard/ScoreboardRow";
import { MultiSortBar } from "@/components/table/MultiSortBar";
import { SortableTh } from "@/components/table/SortableTh";
import { useMultiSort } from "@/hooks/useMultiSort";
import { FilterChip } from "@/components/ui/FilterChip";
import { FocusUniverseModuleBanner } from "@/components/universe/FocusUniverseModuleBanner";
import { useFocusUniverse } from "@/hooks/useFocusUniverse";

type Summary = {
  stale: boolean;
  asOfDate: string | null;
  briefText: string | null;
  posture: number | null;
  postureLabel: string | null;
  breadth: {
    total: number;
    greens: number;
    reds: number;
    pctGreen: number;
    pctRed: number;
    advancersPct?: number;
  };
  avgRank: number;
  bestSector: string | null;
  worstSector: string | null;
};

type FilterState = {
  direction: "all" | "bull" | "bear" | "hot";
  region: "all" | "us" | "uk" | "eu";
  minDay: number;
};

const DIRECTION_FILTERS = [
  { key: "bull" as const, label: "On list" },
  { key: "hot" as const, label: "Hot" },
  { key: "all" as const, label: "All" },
  { key: "bear" as const, label: "Down day" },
];

const REGION_FILTERS = [
  { key: "all" as const, label: "All regions" },
  { key: "us" as const, label: "US" },
  { key: "uk" as const, label: "UK" },
  { key: "eu" as const, label: "EU" },
];

const DAY_FILTERS = [
  { key: 0, label: "Any day" },
  { key: 4, label: "Day ≥4%" },
  { key: 10, label: "Day ≥10%" },
];

type ScreenerSortKey =
  | "symbol"
  | "orbisScore"
  | "dayPct"
  | "relVolume"
  | "pctFromHigh"
  | "rank"
  | "sector"
  | "price"
  | "marketCap";

const SCREENER_SORT_LABELS: Record<ScreenerSortKey, string> = {
  symbol: "Ticker",
  orbisScore: "Iskrel",
  dayPct: "Day %",
  relVolume: "Rel vol",
  pctFromHigh: "Off high",
  rank: "Rank",
  sector: "Sector",
  price: "Last",
  marketCap: "Mkt cap",
};

const SCREENER_ACCESSORS: Record<ScreenerSortKey, (r: ScreenerRow) => string | number | null | undefined> = {
  symbol: (r) => r.symbol,
  orbisScore: (r) => r.orbisScore,
  dayPct: (r) => r.dayPct ?? r.zMom,
  relVolume: (r) => r.relVolume ?? r.fEwmac,
  pctFromHigh: (r) => r.pctFromHigh ?? (r.z52 == null ? null : r.z52 * 100),
  rank: (r) => r.rank,
  sector: (r) => r.sector,
  price: (r) => r.price,
  marketCap: (r) => r.marketCap,
};

function MarketBrief({ data }: { data: Summary }) {
  return (
    <details className="rounded-lg border border-[var(--border)] bg-[var(--panel-bg)] text-xs text-[var(--text-secondary)]">
      <summary className="cursor-pointer p-3">
        Market · Posture <b>{data.posture ?? "—"}</b> {data.postureLabel} · Advancers <b>{data.breadth?.advancersPct != null ? `${data.breadth.advancersPct}%` : "—"}</b>
        <span className="hidden sm:inline"> · On list {data.breadth?.greens ?? "—"} · Best {data.bestSector ?? "—"} · Worst {data.worstSector ?? "—"}</span>
      </summary>
      <div className="px-3 pb-3 space-y-1 leading-relaxed">
        <p className="sm:hidden">On list {data.breadth?.greens ?? "—"} · Best {data.bestSector ?? "—"} · Worst {data.worstSector ?? "—"}</p>
        <p>{data.briefText || "No session brief available."}</p>
      </div>
    </details>
  );
}

export function ScreenerSource({ isTos }: { isTos: boolean }) {
  const focus = useFocusUniverse();
  const linked = useSearchParams().get("symbols");
  const linkedSymbols = linked !== null ? parseSymbolsQueryParam(linked) : [];
  const isWatchlist = linked !== null || focus.isWatchlist;
  const symbolsParam = linked !== null ? linkedSymbols.join(",") : focus.symbolsParam;
  const [filters, setFilters] = useState<FilterState>({ direction: "all", region: "all", minDay: 0 });
  const params = new URLSearchParams({ limit: "1000" });
  if (isWatchlist) {
    params.set("symbols", symbolsParam);
  } else {
    if (focus.universeParam) params.set("universe", focus.universeParam);
    if (filters.direction !== "all") params.set("direction", filters.direction);
    if (filters.region !== "all") params.set("region", filters.region);
    if (filters.minDay) params.set("min_day", String(filters.minDay));
  }
  const scan = useDeskData<ScreenerRow[]>(isWatchlist && !symbolsParam ? null : `/api/screener?${params}`);
  const summary = useDeskData<Summary>("/api/summary");
  const valid = Array.isArray(scan.data) && scan.data.every(row => typeof row?.symbol === "string" &&
    [row.price, row.dayPct, row.relVolume, row.pctFromHigh, row.zMom, row.fEwmac].every(v => v == null || Number.isFinite(v)));
  const { sorted, levels, onHeaderClick, clearSort } = useMultiSort<ScreenerRow, ScreenerSortKey>(
    valid ? scan.data! : [], SCREENER_ACCESSORS, [{ key: "pctFromHigh", dir: "desc" }], SCREENER_SORT_LABELS
  );

  const controls = (
    <>
      {linked !== null ? (
        <p className="text-xs text-[var(--text-secondary)]">
          Linked symbols · {symbolsParam || "No valid tickers"} ·{" "}
          <Link href={`/chart?module=${isTos ? "screener-tos" : "screener-tc2000"}`} className="text-[var(--accent-info)]">Return to my universe</Link>
        </p>
      ) : <FocusUniverseModuleBanner allowIndexDesk />}
      {summary.data && <MarketBrief data={summary.data} />}
      {!isWatchlist && (
        <div className="flex flex-wrap gap-2 items-center">
          {DIRECTION_FILTERS.map(f => (
            <FilterChip key={f.key} label={f.label} active={filters.direction === f.key}
              onClick={() => setFilters({ ...filters, direction: f.key, minDay: f.key === "bear" ? 0 : filters.minDay })} />
          ))}
          <select aria-label="Region" value={filters.region} className="rounded-lg bg-[var(--surface-alt)] px-2 py-2 text-xs"
            onChange={e => setFilters({ ...filters, region: e.target.value as FilterState["region"] })}>
            {REGION_FILTERS.map(f => <option key={f.key} value={f.key}>{f.label}</option>)}
          </select>
          {filters.direction !== "bear" && <select aria-label="Day change" value={filters.minDay} className="rounded-lg bg-[var(--surface-alt)] px-2 py-2 text-xs"
            onChange={e => setFilters({ ...filters, minDay: Number(e.target.value) })}>
            {DAY_FILTERS.map(f => <option key={f.key} value={f.key}>{f.label}</option>)}
          </select>}
        </div>
      )}
    </>
  );
  return (
    <Workspace
      rows={sorted.map(quote => ({ id: quote.symbol, symbol: quote.symbol, companyName: quote.companyName, quote, primary: null }))}
      linkedSymbols={linkedSymbols}
      loading={scan.loading} error={scan.error || (scan.data !== null && !valid)}
      retry={() => { scan.retry(); summary.retry(); }} listTitle={isTos ? "MARKETWATCH" : "WATCHLIST · SCAN"}
      asOf={summary.data?.asOfDate} stale={summary.data?.stale} filters={controls}
      empty={isWatchlist ? "Add a stock to your watchlist to start charting." : "No matches. Try All or adjust the region and day filters."}
      table={(id, select, full) => (
        <>
          {full && <MultiSortBar levels={levels} labels={SCREENER_SORT_LABELS} onClear={clearSort} />}
          <table className="desk-table">
            <thead className="sticky top-0 z-10">
              <tr className="whitespace-nowrap">
                <SortableTh columnKey="symbol" label="TICKER" levels={levels} onSort={onHeaderClick} />
                {full ? <>
                  <th>STATUS</th>
                  <SortableTh columnKey="orbisScore" label="ISKREL" levels={levels} align="right" onSort={onHeaderClick} />
                </> : <SortableTh columnKey="price" label="LAST" levels={levels} align="right" onSort={onHeaderClick} />}
                <SortableTh columnKey="dayPct" label="DAY" levels={levels} align="right" onSort={onHeaderClick} />
                {full && <>
                  <SortableTh columnKey="relVolume" label="Rel vol" levels={levels} align="right" onSort={onHeaderClick} />
                  <SortableTh columnKey="pctFromHigh" label="OFF HIGH" levels={levels} align="right" onSort={onHeaderClick} />
                  <SortableTh columnKey="sector" label="SECTOR" levels={levels} onSort={onHeaderClick} />
                  <SortableTh columnKey="price" label="LAST" levels={levels} align="right" onSort={onHeaderClick} />
                  <th>BADGES</th>
                </>}
              </tr>
            </thead>
            <tbody>
              {sorted.map(r => {
                if (full) return <ScoreboardRow key={r.symbol} row={r} selected={id === r.symbol} onSelect={select} />;
                const day = r.dayPct;
                return (
                  <tr key={r.symbol} onClick={() => select(r.symbol)} aria-selected={id === r.symbol}
                    className="cursor-pointer aria-selected:bg-[color-mix(in_srgb,var(--accent-info)_10%,transparent)] aria-selected:shadow-[inset_3px_0_var(--accent-info)]">
                    <td>
                      <button type="button" aria-pressed={id === r.symbol} aria-label={`Select ${r.symbol}`} className="block text-left font-semibold">{r.symbol}</button>
                      <span className="block max-w-[7rem] truncate text-[10px] text-[var(--text-secondary)]">{r.companyName}</span>
                    </td>
                    <td className="text-right text-xs">{r.price?.toFixed(2) ?? "—"}{r.quoteStale && <span className="block text-[10px] text-[var(--accent-warning)]">Stale</span>}</td>
                    <td className="text-right text-xs" style={{ color: day == null ? undefined : day > 0 ? "var(--accent-bull)" : day < 0 ? "var(--accent-bear)" : undefined }}>
                      {day == null ? "—" : `${day > 0 ? "+" : ""}${day.toFixed(2)}%`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
    />
  );
}
