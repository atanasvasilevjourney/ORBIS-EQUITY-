"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ModuleHeader } from "@/components/ui/ModuleHeader";
import { FilterChip } from "@/components/ui/FilterChip";
import { EmptyState } from "@/components/ui/EmptyState";
import { MiniBarHistory } from "@/components/compounders/MiniBarHistory";
import {
  DEFAULT_RANK_BY,
  LAYOUT_COLUMNS,
  LAYOUT_TABS,
  type ColumnDef,
  type CompoundersLayout,
} from "@/lib/compounders/layouts";

type Row = Record<string, unknown>;

const UNIVERSES = [
  { id: "all_us", label: "All US" },
  { id: "sp500", label: "S&P 500" },
  { id: "ndx100", label: "Nasdaq-100" },
  { id: "smid_10b", label: "Small & Mid (<$10B)" },
  { id: "smid_2b", label: "Small Cap (<$2B)" },
] as const;

function fmtCell(v: unknown, col: ColumnDef, row: Row): React.ReactNode {
  if (col.fmt === "bars") {
    const bars = v as { year?: string; value?: number | null }[] | undefined;
    return <MiniBarHistory bars={bars} />;
  }
  if (!row.has_sufficient_history && col.key !== "symbol" && !col.key.includes("market")) {
    const histKeys = new Set([
      "roic_latest",
      "roic_avg_10y",
      "roic_volatility_10y",
      "roic_stability_ratio",
      "roic_stability_score",
      "fcf_margin_median_10y",
      "revenue_cagr_10y",
      "earnings_cagr_10y",
      "fcf_cagr_10y",
      "return_on_risk_3y",
      "return_on_risk_5y",
      "return_on_risk_10y",
    ]);
    if (histKeys.has(col.key)) {
      return <span className="text-[var(--text-muted)] text-xs">Insufficient history</span>;
    }
  }
  if (row.is_financial_sector && (col.key.startsWith("dcf_") || col.key.startsWith("reverse_dcf"))) {
    return <span className="text-[var(--text-muted)] text-xs">N/A (Financial)</span>;
  }
  if (v == null || v === "") return "—";
  if (col.fmt === "verdict") {
    const s = String(v);
    const color =
      s === "UNDERVALUED"
        ? "var(--accent-bull)"
        : s === "OVERVALUED"
          ? "var(--accent-bear)"
          : "var(--text-secondary)";
    return (
      <span className="font-terminal text-[10px]" style={{ color }}>
        {s}
      </span>
    );
  }
  if (typeof v !== "number") return String(v);
  if (col.fmt === "pct") return (v * 100).toFixed(1) + "%";
  if (col.fmt === "score") return String(v);
  if (col.fmt === "cap") {
    if (v >= 1e12) return (v / 1e12).toFixed(2) + "T";
    if (v >= 1e9) return (v / 1e9).toFixed(1) + "B";
    if (v >= 1e6) return (v / 1e6).toFixed(1) + "M";
    return v.toLocaleString();
  }
  return v.toFixed(2);
}

export default function CompoundersPage() {
  const [layout, setLayout] = useState<CompoundersLayout>("roic");
  const [universe, setUniverse] = useState("all_us");
  const [multibagger, setMultibagger] = useState(false);
  const [search, setSearch] = useState("");
  const [rankBy, setRankBy] = useState(DEFAULT_RANK_BY.roic);
  const [rows, setRows] = useState<Row[]>([]);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const columns = LAYOUT_COLUMNS[layout];

  const load = useCallback(() => {
    setLoading(true);
    const params = new URLSearchParams({
      layout,
      universe,
      rank_by: rankBy,
      limit: "200",
    });
    if (multibagger) params.set("preset", "multibagger");
    if (search.trim()) params.set("search", search.trim());

    fetch(`/api/compounders?${params}`)
      .then((r) => r.json())
      .then((d) => {
        setRows(d.rows ?? []);
        setPending(!!d.pending);
        setMessage(d.message ?? null);
        if (d.rankBy) setRankBy(d.rankBy);
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [layout, universe, multibagger, search, rankBy]);

  useEffect(() => {
    setRankBy(DEFAULT_RANK_BY[layout]);
  }, [layout]);

  useEffect(() => {
    load();
  }, [load]);

  const rankOptions = useMemo(
    () => columns.filter((c) => c.rankable).map((c) => ({ key: c.key, label: c.label })),
    [columns]
  );

  return (
    <div className="mx-auto max-w-[1600px] px-3 sm:px-5 py-6 space-y-4">
      <ModuleHeader
        module="COMPOUNDERS"
        title="Quality & Valuation"
        description="Find Great Stocks framework — 10x–100x hunt via Multi-Bagger preset and small/mid-cap universes."
        source="quality_valuation_metrics"
      />

      <div className="flex flex-wrap gap-2">
        {LAYOUT_TABS.map((t) => (
          <FilterChip key={t.id} label={t.label} active={layout === t.id} onClick={() => setLayout(t.id)} />
        ))}
      </div>

      <div className="flex flex-wrap gap-2 items-center">
        {UNIVERSES.map((u) => (
          <FilterChip key={u.id} label={u.label} active={universe === u.id} onClick={() => setUniverse(u.id)} />
        ))}
        <FilterChip
          label="Multi-Bagger Hunt"
          active={multibagger}
          onClick={() => setMultibagger((v) => !v)}
        />
        <input
          className="nav-search-input rounded-full ml-auto w-36"
          placeholder="Search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && load()}
        />
        <label className="text-[10px] font-terminal text-[var(--text-muted)] flex items-center gap-1">
          Rank by
          <select
            className="bg-[var(--surface-alt)] border border-[var(--border)] rounded px-2 py-1 text-[11px]"
            value={rankBy}
            onChange={(e) => setRankBy(e.target.value)}
          >
            {rankOptions.map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {pending && (
        <EmptyState
          title="Backfill pending"
          detail={
            message ??
            "Apply migration 044_quality_valuation.sql, then run SEC annual + price history backfill and python -m pipeline.compute.quality_valuation."
          }
        />
      )}

      {!pending && loading && <p className="text-sm text-[var(--text-muted)]">Loading…</p>}

      {!pending && !loading && rows.length === 0 && (
        <EmptyState title="No rows" detail="Try a wider universe or disable Multi-Bagger preset." />
      )}

      {!pending && rows.length > 0 && (
        <div className="overflow-x-auto glass-panel rounded-xl border border-[var(--border)]">
          <table className="w-full text-xs font-terminal">
            <thead>
              <tr className="text-[var(--text-muted)] border-b border-[var(--border)]">
                {columns.map((c) => (
                  <th key={c.key} className="text-left py-2 px-2 whitespace-nowrap">
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={String(row.symbol)} className="border-b border-[var(--border)]/50 hover:bg-[var(--surface-alt)]">
                  {columns.map((c) => (
                    <td key={c.key} className="py-1.5 px-2 whitespace-nowrap">
                      {c.key === "symbol" ? (
                        <Link href={`/compounders/${row.symbol}`} className="text-[var(--accent-info)] hover:underline">
                          {String(row.symbol)}
                        </Link>
                      ) : (
                        fmtCell(row[c.key], c, row)
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}