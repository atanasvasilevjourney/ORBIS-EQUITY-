"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChartPane } from "@/components/desk/ChartPane";
import { DeskSplitLayout, type DeskLayoutMode } from "@/components/desk/DeskSplitLayout";
import { useFocusUniverse } from "@/hooks/useFocusUniverse";
import { useWatchlistKeyboard } from "@/hooks/useWatchlistKeyboard";
import { FOCUS_SYMBOL_LIMIT } from "@/lib/focusUniverse";
import { isEodStale, lastExpectedEodDate } from "@/lib/freshness";
import { assetBySymbol } from "@/lib/portfolio/universe";
import { getModule } from "./modules";
import type { EngineRow } from "./types";

type Props<R extends EngineRow> = {
  rows: R[];
  /** When `?symbols=` is set, pre-select the first matching row. */
  linkedSymbols?: string[];
  loading: boolean;
  error: boolean;
  retry: () => void;
  listTitle: string;
  asOf?: string | null;
  stale?: boolean;
  filters?: ReactNode;
  empty: ReactNode;
  detail?: (row: R) => ReactNode;
  table?: (id: string, select: (id: string) => void, full: boolean) => ReactNode;
};

function Actions({ symbol, compact }: { symbol: string; compact?: boolean }) {
  const { symbols, addSymbol } = useFocusUniverse();
  const [failed, setFailed] = useState(false);
  const saved = symbols.includes(symbol);
  const full = symbols.length >= FOCUS_SYMBOL_LIMIT;
  const canSave = /^[A-Z][A-Z0-9.-]{0,9}$/.test(symbol);
  return (
    <div
      className={`relative z-[95] flex items-center flex-wrap gap-x-4 px-3 text-xs text-[var(--text-secondary)] border-t border-[var(--border)] ${compact ? "py-2 shrink-0 bg-[var(--surface-alt)]" : "py-1"}`}
    >
      <button type="button" disabled={saved || full || !canSave}
        onClick={() => {
          try { addSymbol(symbol); } catch { setFailed(true); }
        }}
        className="text-[var(--accent-info)] font-semibold min-h-10 hover:underline disabled:no-underline">
        {saved ? "On watchlist" : full ? "Watchlist full" : !canSave ? "Unsupported symbol" : failed ? "Unable to save" : "Add to watchlist"}
      </button>
      {assetBySymbol(symbol)
        ? <Link href={`/portfolio?symbol=${encodeURIComponent(symbol)}`} className="hover:underline py-3">Portfolio Studio</Link>
        : <span>{symbol} outside Portfolio Studio</span>}
      <Link href="/loop" className="hover:underline py-3">Loop terminal</Link>
    </div>
  );
}

function SymbolList({ rows, selected, select }: { rows: EngineRow[]; selected: string; select: (id: string) => void }) {
  return rows.map((row, index) => (
    <button key={row.id} type="button" onClick={() => select(row.id)} aria-pressed={selected === row.id}
      aria-label={`Select ${row.symbol}, row ${index + 1}`}
      className="block w-full text-left px-3 py-2.5 border-b border-[var(--border)] hover:bg-[var(--badge-bg)] aria-pressed:bg-[color-mix(in_srgb,var(--accent-info)_10%,transparent)] aria-pressed:shadow-[inset_3px_0_var(--accent-info)]">
      <span className="flex items-center justify-between gap-2 text-sm font-terminal">
        <strong>{row.symbol}</strong>{row.primary}
      </span>
      <span className="block truncate mt-1 text-xs text-[var(--text-secondary)]">{row.secondary ?? row.companyName}</span>
    </button>
  ));
}

export function Workspace<R extends EngineRow>({
  rows, linkedSymbols = [], loading, error, retry, listTitle, asOf, stale, filters, empty, detail, table,
}: Props<R>) {
  const { id } = getModule(useSearchParams().get("module"));
  const tos = id === "screener-tos";
  const key = `iskrel:chart:${id}`;
  const layoutKey = `iskrel:chart-layout:${id}`;
  const intervalKey = `iskrel:chart-interval:${id}`;
  const [chosen, setChosen] = useState<string | null>(null);
  const [interval, setIntervalState] = useState<"1d" | "5m">(id === "orb" ? "5m" : "1d");
  const [mode, setMode] = useState<DeskLayoutMode>("split");
  const [compact, setCompact] = useState(false);
  const layout = useRef<HTMLDivElement>(null);
  useEffect(() => {
    try { setChosen(sessionStorage.getItem(key)); } catch { /* storage is optional */ }
    try {
      const savedTf = sessionStorage.getItem(intervalKey);
      if (savedTf === "1d" || savedTf === "5m") setIntervalState(savedTf);
      else setIntervalState(id === "orb" ? "5m" : "1d");
    } catch {
      setIntervalState(id === "orb" ? "5m" : "1d");
    }
    const mq = matchMedia("(max-width: 1023px)");
    const sync = () => {
      const mobile = mq.matches;
      setCompact(mobile);
      if (mobile) {
        setMode("list");
        return;
      }
      try {
        const saved = sessionStorage.getItem(layoutKey) as DeskLayoutMode | null;
        setMode(saved === "list" || saved === "split" || saved === "chart" ? saved : "split");
      } catch {
        setMode("split");
      }
    };
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, [key, id, layoutKey, intervalKey]);

  const setInterval = (tf: "1d" | "5m") => {
    setIntervalState(tf);
    try { sessionStorage.setItem(intervalKey, tf); } catch { /* storage is optional */ }
  };
  const onModeChange = (next: DeskLayoutMode) => {
    const resolved = compact && next === "split" ? "list" : next;
    setMode(resolved);
    if (!compact) {
      try { sessionStorage.setItem(layoutKey, resolved); } catch { /* storage is optional */ }
    }
  };

  useEffect(() => {
    if (!linkedSymbols.length || !rows.length) return;
    const preferred = linkedSymbols.find((sym) => rows.some((row) => row.id === sym));
    if (preferred) setChosen(preferred);
  }, [linkedSymbols, rows]);

  useEffect(() => {
    if (compact && mode === "chart") layout.current?.scrollIntoView({ block: "start" });
  }, [compact, mode]);

  const selected = rows.find(row => row.id === chosen) ?? rows[0];
  useEffect(() => {
    if (mode === "chart" || !chosen) return;
    layout.current?.querySelector('button[aria-label^="Select "][aria-pressed="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [selected?.id, chosen, mode]);
  const select = (rowId: string) => {
    setChosen(rowId);
    try { sessionStorage.setItem(key, rowId); } catch { /* storage is optional */ }
    if (compact) onModeChange("chart");
  };
  useWatchlistKeyboard({
    symbols: rows.map(row => row.id), selected: selected?.id ?? null, onSelect: select,
    onInterval: setInterval, enabled: !compact && !loading && !error,
  });

  const outdated = stale || isEodStale(asOf);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      {filters}
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 font-terminal text-[11px] text-[var(--text-secondary)]">
        {!loading && !error && <>
          <span>
            {rows.length} results{selected && ` · selected ${selected.symbol}`}
            {linkedSymbols.length > 0 && ` · linked ${linkedSymbols.join(",")}`}
          </span>
          <span className={outdated ? "text-[var(--accent-warning)]" : ""}>
            {asOf ? `${outdated ? "Stale · " : ""}Snapshot ${asOf}` : "Snapshot date unavailable"}
            {!outdated && asOf && asOf < lastExpectedEodDate() && " · prior session"}
            {outdated && !!selected?.levels?.length && " · levels hidden"}
          </span>
        </>}
        {selected?.quote?.priceAsOf && <span>Quote {selected.quote.priceAsOf}</span>}
        {selected?.quote?.quoteStale && <span className="text-[var(--accent-warning)]">Stale quote</span>}
        {selected && (id === "analysis" || id === "bias") && (
          <span className={selected.sessionDate === asOf ? "" : "text-[var(--accent-warning)]"}>
            {selected.sessionDate ? `Matched close ${selected.sessionDate}` : "Price unverified · signals hidden"}
          </span>
        )}
        {!loading && <button type="button" onClick={retry} className="ml-auto text-[var(--accent-info)] py-1">{error ? "Retry" : "Refresh"}</button>}
      </div>
      {loading || error || !selected ? (
        <div role="status" className="glass-panel text-center text-sm text-[var(--text-secondary)] px-5 py-16">
          {loading ? "Loading symbols…" : error ? "Unable to load this module. Retry to fetch the latest data." : empty}
        </div>
      ) : (
        <>
          <div ref={layout} className="flex min-h-0 flex-1 flex-col scroll-mt-16">
          <DeskSplitLayout
            mode={mode} compact={compact} onModeChange={onModeChange}
            listTitle={listTitle}
            chartTitle={interval === "5m" ? "CHART · INTRADAY" : "CHART · DAILY"}
            variant={tos ? "tos" : "default"} workspaceMinHeight={510} fillParent
            toolbarExtra={compact && <span className="ml-auto text-xs text-[var(--text-secondary)]">{selected.symbol} · Paper only</span>}
            list={table?.(selected.id, select, mode === "list" && !compact) ??
              <SymbolList rows={rows} selected={selected.id} select={select} />}
            chart={
              <div className="flex h-full min-h-0 flex-1 flex-col">
                <div className="flex min-h-0 flex-1 flex-col">
                  <ChartPane
                    key={mode === "chart" && compact ? "immersive" : "embedded"}
                    symbol={selected.symbol} companyName={selected.companyName} fill
                    interval={interval} onIntervalChange={setInterval} showQuoteStrip={tos}
                    levels={outdated ? [] : selected.levels} quoteRow={selected.quote}
                    rawDaily={id === "bias" || id === "analysis"}
                    referencePrice={id === "loop-orders" ? undefined : selected.referencePrice ?? selected.quote?.price}
                    sessionDate={
                      id === "orb" || id === "bias" || id === "analysis" || id === "leader-scan"
                        ? selected.sessionDate
                        : undefined
                    }
                    showVolatilityStudy={
                      id === "analysis" || id === "bias" || id === "screener-tc2000" || id === "screener-tos"
                    }
                  />
                </div>
                <Actions symbol={selected.symbol} compact={compact && mode === "chart"} key={selected.symbol} />
              </div>
            }
          />
          </div>
          {mode === "split" && detail && (
            <details className="shrink-0 rounded-lg border border-[var(--border)] bg-[var(--card-bg)]">
              <summary className="cursor-pointer px-3 py-1.5 text-[10px] font-terminal tracking-widest text-[var(--text-muted)]">
                SETUP DETAIL
              </summary>
              <div className="max-h-[min(9rem,22vh)] overflow-auto border-t border-[var(--border)] p-3">
                {detail(selected)}
              </div>
            </details>
          )}
        </>
      )}
    </div>
  );
}
