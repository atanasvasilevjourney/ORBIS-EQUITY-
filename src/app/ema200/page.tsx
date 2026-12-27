"use client";

import { useCallback, useEffect, useState } from "react";
import { NASDAQ_VENUE_DISCLAIMER } from "@/lib/focusUniverse";
import { ModuleHeader } from "@/components/ui/ModuleHeader";
import { ModulePanel } from "@/components/ui/ModulePanel";
import { EmptyState } from "@/components/ui/EmptyState";
import { PanelLoadingSkeleton } from "@/components/ui/TableSkeleton";
import { fetchJson } from "@/lib/clientFetch";
import { Ema200WatchTable, type Ema200TableRow } from "@/components/ema200/Ema200WatchTable";
import { FocusUniverseModuleBanner } from "@/components/universe/FocusUniverseModuleBanner";
import { useFocusUniverse } from "@/hooks/useFocusUniverse";

type ApiPayload = {
  mode: string;
  asOfDate: string | null;
  universe: string;
  universeCount: number | null;
  shortlistAtr: number;
  disclaimer: string;
  watch: Ema200TableRow[];
  confirmed: Ema200TableRow[];
  desk?: Ema200TableRow[];
  rows: Ema200TableRow[];
  dataSource?: string;
};

export default function Ema200WatchlistPage() {
  const { isFocusActive, symbolsParam, universeParam, deskLabel, isWatchlist } = useFocusUniverse();
  const [data, setData] = useState<ApiPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [deskOtherOpen, setDeskOtherOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      const params = new URLSearchParams();
      if (isFocusActive && symbolsParam) {
        params.set("symbols", symbolsParam);
        params.set("desk", "1");
      } else if (universeParam) {
        params.set("universe", universeParam);
      }
      const qs = params.toString();
      const res = await fetchJson<ApiPayload>(`/api/ema200${qs ? `?${qs}` : ""}`, undefined, {
        timeoutMs: 75_000,
      });
      if (res.timedOut || !res.ok || !res.data) {
        setError(true);
        return;
      }
      setData(res.data);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [isFocusActive, symbolsParam, universeParam]);

  useEffect(() => {
    load();
  }, [load]);

  const watch = data?.watch ?? [];
  const confirmed = data?.confirmed ?? [];
  const deskOther = data?.desk ?? [];
  const deskScanActive = isFocusActive && Boolean(symbolsParam);

  return (
    <div className="px-4 py-6 space-y-4">
      <FocusUniverseModuleBanner allowIndexDesk />

      <ModuleHeader
        module="EMA200"
        title={isFocusActive ? "MY WATCHLIST · 200 EMA" : "200 EMA WATCHLIST"}
        description={
          isFocusActive
            ? "Your list scanned against one rule set: WATCH at the 200 EMA ribbon with trend context; CONFIRMED adds quality filters (5/20 retest or reversal, volume exhaustion, 52w basing) plus 8/21 EMA structure badges when SPY regime is bull. Weekly 200 EMA is context only."
            : `Index desk ${deskLabel}. One discretionary scan — not a separate pullback or ATR retracement strategy. WATCH ≤${data?.shortlistAtr ?? 1.5} ATR to the double EMA200 ribbon.`
        }
        source="SP500 ∪ NDX-100 + supplements · EOD"
        accent="var(--accent-info)"
      />

      {data?.disclaimer && (
        <p className="text-xs font-terminal text-[var(--text-muted)] border border-[var(--panel-border)] rounded px-3 py-2 bg-[var(--surface-alt)]">
          {data.disclaimer}
        </p>
      )}

      <p className="text-[10px] font-terminal text-[var(--text-muted)]">
        Universe: {isWatchlist ? `watchlist (${symbolsParam.split(",").filter(Boolean).length})` : deskLabel} · as
        of {data?.asOfDate ?? "—"} · watch {watch.length} · confirmed {confirmed.length}
        {data?.dataSource === "prices_daily_live" ? " · live scan" : ""}
      </p>
      <p className="text-[10px] font-terminal text-[var(--text-muted)] border border-[var(--panel-border)] rounded px-3 py-2">
        {NASDAQ_VENUE_DISCLAIMER}
      </p>

      <ModulePanel title="200 EMA · WATCH" badge="≤1.5 ATR" accent="var(--accent-info)" source={`${watch.length} names`}>
        {error ? (
          <EmptyState title="Failed to load watchlist" detail="Check API and Supabase connectivity." />
        ) : loading && !data ? (
          <PanelLoadingSkeleton label="Loading 200 EMA watchlist…" />
        ) : watch.length === 0 ? (
          <EmptyState
            title="No names on watch"
            detail="Nothing met WATCH rules on the latest EOD bar, or ema200_features has not run with migration 038 yet."
          />
        ) : (
          <Ema200WatchTable rows={watch} emptyDetail="" />
        )}
      </ModulePanel>

      <ModulePanel
        title="CONFIRMED (experimental)"
        badge="reversal candle"
        accent="var(--accent-warning)"
        source={`${confirmed.length} names`}
      >
        {loading && !data ? (
          <PanelLoadingSkeleton label="Loading confirmed names…" />
        ) : confirmed.length === 0 ? (
          <EmptyState
            title="No confirmed setups"
            detail="CONFIRMED = WATCH plus bullish engulfing or hammer at the daily 200 EMA. Not validated as an edge — label only."
          />
        ) : (
          <Ema200WatchTable rows={confirmed} emptyDetail="" />
        )}
      </ModulePanel>

      {deskScanActive && deskOther.length > 0 && (
        <ModulePanel
          title="OTHER NAMES ON YOUR LIST"
          badge={`${deskOther.length}`}
          accent="var(--accent-desk)"
          source="Sorted by ribbon ATR"
        >
          <button
            type="button"
            onClick={() => setDeskOtherOpen((o) => !o)}
            className="w-full text-left px-3 py-2 text-[10px] font-terminal text-[var(--text-muted)] border-b border-[var(--panel-border)] hover:bg-[var(--surface-alt)]"
          >
            {deskOtherOpen ? "▼" : "▶"} Other names on your list ({deskOther.length}) — outside WATCH / CONFIRMED
          </button>
          {deskOtherOpen && <Ema200WatchTable rows={deskOther} emptyDetail="" />}
        </ModulePanel>
      )}
    </div>
  );
}