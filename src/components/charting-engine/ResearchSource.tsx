"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { Workspace } from "./Workspace";
import type { EngineRow } from "./types";
import { useDeskData } from "./useDeskData";
import {
  ANALYSIS_FALLBACK,
  RAW_CLOSES_NOTE,
  buildAnalysisRows,
  buildBiasRows,
  readAnalysisDesk,
  readBiasDesk,
  researchDeskStatus,
  type AnalysisSort,
  type AnalysisName,
  type BiasName,
} from "./researchAdapters";
import { filterNamesByLinked, useLinkedSymbolsParam } from "./linkedSymbols";

type ModuleId = "analysis" | "bias";
type BiasWorkspaceRow = EngineRow & { research: BiasName };
type AnalysisWorkspaceRow = EngineRow & { research: AnalysisName };

const tone = (value: string) => {
  if (value === "LONG" || value === "BUY") return "border-[var(--accent-bull)] text-[var(--accent-bull)]";
  if (value === "SHORT" || value === "SELL") return "border-[var(--accent-bear)] text-[var(--accent-bear)]";
  return "border-[var(--accent-warning)] text-[var(--accent-warning)]";
};

const metric = (value: number | null, digits = 2) => value == null ? "—" : value.toFixed(digits);

function Badge({ children }: { children: string }) {
  return (
    <span className={`inline-flex rounded border px-1.5 py-0.5 text-[10px] font-bold tracking-wide ${tone(children)}`}>
      {children}
    </span>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="min-w-0 rounded border border-[var(--border)] bg-[var(--card-bg)] p-3">
      <h3 className="mb-2 text-[10px] font-terminal tracking-widest text-[var(--text-muted)]">{title}</h3>
      {children}
    </section>
  );
}

function ResearchStatus({
  headline,
  stale,
  signalsSuppressed,
}: {
  headline: string | null;
  stale: boolean;
  signalsSuppressed: boolean;
}) {
  const status = researchDeskStatus({ headline, stale, signalsSuppressed });
  return (
    <div role="status" className="flex min-w-0 flex-wrap gap-x-2 gap-y-1 text-[10px] font-terminal text-[var(--text-muted)]">
      <span className={status.suppressed ? "font-bold text-[var(--accent-warning)]" : undefined}>
        {status.status}
      </span>
      {!status.suppressed && status.headline && <span className="min-w-0 truncate" title={status.headline}>Snapshot: {status.headline}</span>}
      <span>{RAW_CLOSES_NOTE}</span>
    </div>
  );
}

function BiasDetail({ name }: { name: BiasName }) {
  return (
    <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
      <Panel title="TRADE IDEAS">
        {name.ideas.length ? (
          <ul className="space-y-2 text-xs font-terminal">
            {name.ideas.map((idea) => (
              <li key={idea.id}>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge>{idea.side}</Badge>
                  <span className="font-bold text-[var(--text-primary)]">{idea.label}</span>
                  <span className="text-[var(--text-muted)]">
                    {idea.kind || "setup"}{idea.rr == null ? "" : ` · ${idea.rr.toFixed(1)}R`}
                  </span>
                </div>
                <div className="mt-1 text-[var(--text-secondary)]">
                  entry {metric(idea.entry)} · target {metric(idea.target)} · stop {metric(idea.stop)}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs font-terminal text-[var(--text-muted)]">No qualified ideas for this name.</p>
        )}
      </Panel>

      <Panel title="SCENARIOS">
        <div className="mb-2 text-xs font-terminal text-[var(--text-secondary)]">
          Expected range {metric(name.rangeLo)}–{metric(name.rangeHi)}
        </div>
        {name.scenarios.length ? (
          <ul className="space-y-1 text-xs font-terminal text-[var(--text-secondary)]">
            {name.scenarios.map((scenario) => (
              <li key={`${scenario.dir}-${scenario.text}`}>
                <span className={scenario.dir === "up" ? "text-[var(--accent-bull)]" : "text-[var(--accent-bear)]"}>
                  {scenario.dir === "up" ? "↑" : "↓"}
                </span>{" "}
                {scenario.text}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs font-terminal text-[var(--text-muted)]">No scenarios published.</p>
        )}
      </Panel>

      <Panel title="BIAS SNAPSHOT CONTEXT">
        <div className="grid grid-cols-2 gap-2 text-xs font-terminal">
          {[
            ["CONFIDENCE", name.confidence ?? "—"],
            ["RSI", metric(name.rsi, 1)],
            ["ATR", metric(name.atr)],
            ["SMA 20 / 50", `${metric(name.sma20)} / ${metric(name.sma50)}`],
          ].map(([label, value]) => (
            <div key={label} className="rounded border border-[var(--border)] p-2">
              <div className="text-[9px] text-[var(--text-muted)]">{label}</div>
              <div className="mt-0.5 font-bold text-[var(--text-primary)]">{value}</div>
            </div>
          ))}
        </div>
        {name.rationale && (
          <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">{name.rationale}</p>
        )}
      </Panel>
    </div>
  );
}

function signalLabel(code: number | null) {
  return code === 2 ? "BUY" : code === 1 ? "SELL" : code === 3 ? "HOLD" : null;
}

function SignalValue({ code }: { code: number | null }) {
  const label = signalLabel(code);
  return label
    ? <span className={`font-bold ${tone(label).split(" ")[1]}`}>{label}</span>
    : <span className="text-[var(--text-muted)]">—</span>;
}

function AnalysisDetail({ name }: { name: AnalysisName }) {
  const signals = [
    ["REGRESSION", name.lrCode, name.lrDesc],
    ["MA LONG", name.mavgLongCode, name.mavgLongDesc],
    ["MA MID", name.mavgMidCode, name.mavgMidDesc],
    ["P/V TREE", name.dtCode, name.dtDesc],
    ["MACD", name.macdCode, name.macdDesc],
    ["RSI", name.rsiCode, name.rsiDesc],
  ] as const;

  return (
    <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
      <Panel title="VOTE BREAKDOWN">
        <div className="mb-3 flex items-center justify-between">
          <span className="text-xs font-terminal text-[var(--text-secondary)]">Six-signal majority</span>
          {name.vote ? <Badge>{name.vote}</Badge> : <span className="text-[var(--text-muted)]">—</span>}
        </div>
        <div className="grid grid-cols-3 gap-2 text-center font-terminal">
          {[
            ["BUY", name.buyCount, "text-[var(--accent-bull)]"],
            ["SELL", name.sellCount, "text-[var(--accent-bear)]"],
            ["HOLD", name.holdCount, "text-[var(--accent-warning)]"],
          ].map(([label, value, color]) => (
            <div key={label as string} className="rounded border border-[var(--border)] p-2">
              <div className="text-[9px] text-[var(--text-muted)]">{label}</div>
              <div className={`text-lg font-bold ${color}`}>{value ?? "—"}</div>
            </div>
          ))}
        </div>
      </Panel>

      <Panel title="INDICATORS">
        <p className="mb-2 text-[10px] leading-relaxed text-[var(--text-muted)]">
          Price MACD &amp; moving averages below. Chart pane adds ATR% volatility with SMA(20) and MACD on that series.
        </p>
        <div className="space-y-1 font-terminal text-xs">
          {signals.map(([label, code, description]) => (
            <div key={label} className="grid grid-cols-[5.5rem_3rem_1fr] items-center gap-2 border-b border-[var(--border)] py-1 last:border-0">
              <span className="text-[10px] text-[var(--text-muted)]">{label}</span>
              <SignalValue code={code} />
              <span className="truncate text-[var(--text-secondary)]" title={description ?? undefined}>
                {description ?? "—"}
              </span>
            </div>
          ))}
        </div>
      </Panel>

      <Panel title="SNAPSHOT PRICE & VALUATION">
        <div className="grid grid-cols-2 gap-2 text-xs font-terminal">
          {[
            ["SNAPSHOT CLOSE", metric(name.last)],
            ["RSI / MACD", `${metric(name.rsi, 1)} / ${metric(name.macd, 3)}`],
            ["SMA 50 / 200", `${metric(name.sma50)} / ${metric(name.sma200)}`],
            ["EMA 20 / 50", `${metric(name.ema20)} / ${metric(name.ema50)}`],
            ["COMPOSITE", metric(name.compositeScore, 0)],
            ["F-SCORE / P-E", `${metric(name.fScore, 0)} / ${metric(name.pe, 1)}`],
          ].map(([label, value]) => (
            <div key={label} className="rounded border border-[var(--border)] p-2">
              <div className="text-[9px] text-[var(--text-muted)]">{label}</div>
              <div className="mt-0.5 font-bold text-[var(--text-primary)]">{value}</div>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}

function BiasSource() {
  const linkedSymbols = useLinkedSymbolsParam();
  const { data, loading, error, retry } = useDeskData<unknown>("/api/bias");
  const [side, setSide] = useState<"LONG" | "ALL">("LONG");
  const desk = useMemo(() => {
    const parsed = readBiasDesk(data);
    if (!parsed || !linkedSymbols.length) return parsed;
    return { ...parsed, names: filterNamesByLinked(parsed.names, linkedSymbols) };
  }, [data, linkedSymbols]);
  const rows = useMemo<BiasWorkspaceRow[]>(() => {
    if (!desk) return [];
    return buildBiasRows(desk, side).map((row) => ({
      ...row,
      primary: <Badge>{row.primary}</Badge>,
    }));
  }, [desk, side]);
  const malformed = data !== null && desk === null;

  const filters = (
    <div className="space-y-2">
      <div className="flex gap-1" aria-label="Daily bias filter">
        {(["LONG", "ALL"] as const).map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setSide(value)}
            aria-pressed={side === value}
            className={`min-h-11 rounded border px-3 py-1 text-xs font-terminal sm:min-h-0 sm:px-2 sm:text-[10px] ${
              side === value
                ? "border-[var(--accent-info)] bg-[var(--badge-bg)] text-[var(--accent-info)]"
                : "border-[var(--border)] text-[var(--text-muted)]"
            }`}
          >
            {value === "LONG" ? "LONGS" : "ALL"}
          </button>
        ))}
      </div>
      {desk && (
        <ResearchStatus
          headline={desk.headline}
          stale={desk.stale}
          signalsSuppressed={desk.signalsSuppressed}
        />
      )}
    </div>
  );

  return (
    <Workspace<BiasWorkspaceRow>
      rows={rows}
      linkedSymbols={linkedSymbols}
      loading={loading}
      error={error || malformed}
      retry={retry}
      listTitle="Daily bias snapshot"
      asOf={desk?.pricesAsOf ?? desk?.summary?.asOfDate ?? null}
      stale={desk ? desk.stale || desk.signalsSuppressed : true}
      filters={filters}
      empty={side === "LONG" ? "No long bias names in this snapshot." : "No daily bias snapshot available."}
      detail={(row: BiasWorkspaceRow) => <BiasDetail name={row.research} />}
    />
  );
}

function AnalysisSource() {
  const linkedSymbols = useLinkedSymbolsParam();
  const { data, loading, error, retry } = useDeskData<unknown>("/api/analysis");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<AnalysisSort>("composite");
  const desk = useMemo(() => {
    const parsed = readAnalysisDesk(data);
    if (!parsed || !linkedSymbols.length) return parsed;
    return { ...parsed, names: filterNamesByLinked(parsed.names, linkedSymbols) };
  }, [data, linkedSymbols]);
  const rows = useMemo<AnalysisWorkspaceRow[]>(() => {
    if (!desk) return [];
    return buildAnalysisRows(desk, search, sort).map((row) => ({
      ...row,
      primary: <Badge>{row.primary}</Badge>,
    }));
  }, [desk, search, sort]);
  const malformed = data !== null && desk === null;

  const filters = (
    <div className="space-y-2">
      <div className="flex flex-col gap-2 sm:flex-row">
        <label className="block">
          <span className="sr-only">Search stock analysis</span>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search ticker or company"
            className="min-h-11 w-full min-w-0 rounded border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2 text-base font-terminal text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)] focus:border-[var(--accent-info)] sm:min-h-0 sm:w-52 sm:px-2 sm:py-1 sm:text-xs"
          />
        </label>
        <label className="block">
          <span className="sr-only">Sort stock analysis</span>
          <select
            value={sort}
            onChange={(event) => setSort(event.target.value as AnalysisSort)}
            className="min-h-11 w-full rounded border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2 text-base font-terminal text-[var(--text-primary)] outline-none focus:border-[var(--accent-info)] sm:min-h-0 sm:w-auto sm:px-2 sm:py-1 sm:text-xs"
          >
            <option value="composite">Composite: high to low</option>
            <option value="vote">Vote: buy to sell</option>
            <option value="ticker">Ticker: A to Z</option>
          </select>
        </label>
      </div>
      {desk && (
        <ResearchStatus
          headline={desk.headline}
          stale={desk.stale}
          signalsSuppressed={desk.signalsSuppressed}
        />
      )}
    </div>
  );

  return (
    <Workspace<AnalysisWorkspaceRow>
      rows={rows}
      linkedSymbols={linkedSymbols}
      loading={loading}
      error={error || malformed}
      retry={retry}
      listTitle="Stock analysis snapshot"
      asOf={desk?.pricesAsOf ?? desk?.summary?.asOfDate ?? null}
      stale={desk ? desk.stale || desk.signalsSuppressed : true}
      filters={filters}
      empty={<>
        {search ? "No analysis names match this search." : "No stock analysis snapshot available."} {ANALYSIS_FALLBACK}{" "}
        <Link
          href={`/chart?module=screener-tc2000${/^[a-z][a-z0-9.-]{0,9}$/i.test(search.trim()) ? `&symbols=${search.trim().toUpperCase()}` : ""}`}
          className="text-[var(--accent-info)] underline underline-offset-2"
        >Open Watchlist</Link>
      </>}
      detail={(row: AnalysisWorkspaceRow) => <AnalysisDetail name={row.research} />}
    />
  );
}

export function ResearchSource({ moduleId }: { moduleId: ModuleId }) {
  return moduleId === "bias" ? <BiasSource /> : <AnalysisSource />;
}
