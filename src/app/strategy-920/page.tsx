"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ChartPane } from "@/components/desk/ChartPane";
import { DeskSplitLayout, type DeskLayoutMode } from "@/components/desk/DeskSplitLayout";
import { ModuleHeader } from "@/components/ui/ModuleHeader";
import { MultiSortBar } from "@/components/table/MultiSortBar";
import { SortableTh } from "@/components/table/SortableTh";
import { useMultiSort } from "@/hooks/useMultiSort";
import type { Strategy920ApiRow } from "@/app/api/strategy-920/route";

type Payload = {
  sessionDate: string | null;
  headline: string | null;
  names: number;
  rows: Strategy920ApiRow[];
  universeSize?: number;
  disclaimer?: string;
  dataSource?: string;
};

const fmt = (v: number | null | undefined, d = 2) => (v == null ? "—" : v.toFixed(d));

type SortKey = "symbol" | "side" | "phase" | "score" | "advancePct" | "distToEma20Pct";

const SORT_LABELS: Record<SortKey, string> = {
  symbol: "Ticker",
  side: "Side",
  phase: "Phase",
  score: "Score",
  advancePct: "Trend %",
  distToEma20Pct: "20 dist %",
};

function phaseColor(phase: string) {
  if (phase === "at_20") return "var(--accent-bull)";
  if (phase === "bounce") return "var(--accent-info)";
  if (phase === "approach") return "var(--accent-warning)";
  return "var(--accent-bear)";
}

export default function Strategy920Page() {
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [side, setSide] = useState<"all" | "long" | "short">("all");
  const [sel, setSel] = useState<string | null>(null);
  const [layoutMode, setLayoutMode] = useState<DeskLayoutMode>("split");
  const [autoRefresh, setAutoRefresh] = useState(true);

  const load = useCallback(() => {
    const params = new URLSearchParams();
    if (side !== "all") params.set("side", side);
    setLoading(true);
    fetch(`/api/strategy-920?${params}`)
      .then(async (r) => r.json())
      .then((x: Payload) => {
        setData(x);
        const first = x.rows?.[0]?.symbol;
        setSel((prev) => (prev && x.rows?.some((r) => r.symbol === prev) ? prev : first ?? null));
      })
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, [side]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!autoRefresh) return;
    const id = setInterval(load, 120_000);
    return () => clearInterval(id);
  }, [autoRefresh, load]);

  const rows = data?.rows ?? [];
  const accessors = useMemo(
    (): Record<SortKey, (r: Strategy920ApiRow) => string | number | null | undefined> => ({
      symbol: (r) => r.symbol,
      side: (r) => r.side,
      phase: (r) => r.phase,
      score: (r) => r.score,
      advancePct: (r) => r.advancePct,
      distToEma20Pct: (r) => r.distToEma20Pct,
    }),
    []
  );
  const { sorted, levels, onHeaderClick, clearSort } = useMultiSort<Strategy920ApiRow, SortKey>(
    rows,
    accessors,
    [{ key: "score", dir: "desc" }],
    SORT_LABELS
  );
  const row = sorted.find((r) => r.symbol === sel) ?? sorted[0] ?? null;

  return (
    <div className="max-w-[1600px] mx-auto px-4 py-6 space-y-4">
      <ModuleHeader
        module="INTRADAY"
        title="9/20 EMA scanner"
        description="Room-style ABCD continuation: steady trend, pullback to the 20 EMA, partial at the 9, extension toward session high/low."
        source="Yahoo 2m · liquid names + ema200_universe"
        accent="var(--accent-info)"
      />
      <p className="text-sm text-[var(--text-muted)] max-w-3xl">
        Room-style ABCD continuation on <strong>2-minute</strong> bars (9 &amp; 20 EMA + session VWAP). Best after ~30 minutes
        of trend (often post-10:00 ET). Works better on long setups than shorts.{" "}
        <label className="inline-flex items-center gap-2 ml-2">
          <input type="checkbox" checked={autoRefresh} onChange={(e) => setAutoRefresh(e.target.checked)} />
          Auto-refresh 2m
        </label>
      </p>
      {data?.disclaimer && <p className="text-xs text-[var(--text-muted)]">{data.disclaimer}</p>}

      <div className="flex flex-wrap gap-2 items-center">
        <FilterChip active={side === "all"} onClick={() => setSide("all")} label="All sides" />
        <FilterChip active={side === "long"} onClick={() => setSide("long")} label="Long" />
        <FilterChip active={side === "short"} onClick={() => setSide("short")} label="Short" />
        <button type="button" onClick={load} className="text-xs px-3 py-1 border border-[var(--border)] rounded">
          {loading ? "Scanning…" : "Scan now"}
        </button>
        <span className="text-xs text-[var(--text-muted)] ml-auto">
          {data?.headline ?? "—"} · universe {data?.universeSize ?? "—"}
        </span>
      </div>

      <DeskSplitLayout mode={layoutMode} onModeChange={setLayoutMode} list={
        <div className="border border-[var(--border)] rounded bg-[var(--surface)] overflow-auto max-h-[70vh]">
          <MultiSortBar levels={levels} labels={SORT_LABELS} onClear={clearSort} />
          <table className="w-full text-xs font-terminal">
            <thead className="sticky top-0 bg-[var(--surface-elevated)]">
              <tr>
                <SortableTh columnKey="symbol" label="Ticker" levels={levels} onSort={onHeaderClick} />
                <SortableTh columnKey="side" label="Side" levels={levels} onSort={onHeaderClick} />
                <SortableTh columnKey="phase" label="Phase" levels={levels} onSort={onHeaderClick} />
                <SortableTh columnKey="score" label="Score" levels={levels} onSort={onHeaderClick} />
                <SortableTh columnKey="advancePct" label="Trend %" levels={levels} onSort={onHeaderClick} />
                <th className="text-left px-3 py-2">20 / 9</th>
                <th className="text-left px-3 py-2">VWAP</th>
              </tr>
            </thead>
            <tbody>
              {sorted.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-3 py-10 text-center text-[var(--text-muted)]">
                    {loading ? "Scanning liquid names…" : "No setups. During RTH, look for steady trends pulling back to the 20 EMA."}
                  </td>
                </tr>
              )}
              {sorted.map((r) => (
                <tr
                  key={r.symbol}
                  onClick={() => setSel(r.symbol)}
                  className={`cursor-pointer border-t border-[var(--border)] ${sel === r.symbol ? "bg-[var(--surface-elevated)]" : "hover:bg-[var(--surface-hover)]"}`}
                >
                  <td className="px-3 py-2">
                    <Link href={`/ticker/${r.symbol}`} className="text-[var(--accent-info)]" onClick={(e) => e.stopPropagation()}>
                      {r.symbol}
                    </Link>
                    <span className="block text-[10px] text-[var(--text-muted)] truncate max-w-[120px]">{r.companyName}</span>
                  </td>
                  <td className="px-3 py-2" style={{ color: r.side === "long" ? "var(--accent-bull)" : "var(--accent-bear)" }}>
                    {r.side.toUpperCase()}
                  </td>
                  <td className="px-3 py-2" style={{ color: phaseColor(r.phase) }}>
                    {r.phase.replace("_", " ")}
                  </td>
                  <td className="px-3 py-2">{fmt(r.score, 0)}</td>
                  <td className="px-3 py-2">{fmt(r.advancePct)}</td>
                  <td className="px-3 py-2">
                    {fmt(r.ema20)} / {fmt(r.ema9)}
                  </td>
                  <td className="px-3 py-2">{r.vwapNear20 ? "✓ confluence" : fmt(r.vwap)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      } chart={
        row ? (
          <div className="space-y-2">
            <div className="text-xs font-terminal text-[var(--text-muted)]">
              {row.symbol} · {row.side} · {row.phase} · stop {fmt(row.stop)} · partial @ 9 {fmt(row.partialTarget)} · ext{" "}
              {fmt(row.extensionTarget)}
              {row.flags?.length ? ` · ${row.flags.join(", ")}` : ""}
            </div>
            <ChartPane symbol={row.symbol} interval="5m" embedded referencePrice={row.close} />
            <p className="text-[10px] text-[var(--text-muted)]">
              Chart is 5m (desk default); scanner scores 2m bars. Enable EMA overlays in the study bar if your chart preset hides them.
            </p>
          </div>
        ) : (
          <div className="flex items-center justify-center h-64 text-[var(--text-muted)] text-sm">Select a setup</div>
        )
      } />
    </div>
  );
}

function FilterChip({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`text-xs px-3 py-1 rounded border ${active ? "border-[var(--accent-info)] text-[var(--accent-info)]" : "border-[var(--border)] text-[var(--text-muted)]"}`}
    >
      {label}
    </button>
  );
}
