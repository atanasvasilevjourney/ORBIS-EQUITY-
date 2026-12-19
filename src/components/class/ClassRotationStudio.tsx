"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { EmptyState } from "@/components/ui/EmptyState";
import { fetchJson } from "@/lib/clientFetch";
import {
  CLASS_PROFILE_STORAGE_KEY,
  CLASS_RESEARCH_BENCHMARKS,
  CLASS_RISK_PROFILES,
  type ClassRiskProfile,
} from "@/lib/classRotationProfiles";
import { pct, usd } from "@/components/portfolio/format";

export type ClassHoldingRow = {
  key: string;
  label: string;
  symbol: string;
  posture: string;
  ewmac: number | null;
  accel: number | null;
  weight: number | null;
  heldWeight: number | null;
  last: number | null;
  dayPct: number | null;
  notional: number | null;
  unrealizedPnl: number | null;
};

export type ClassTradeRow = {
  symbol: string;
  label: string;
  entry: number | null;
  exit: number | null;
  pnlUsd: number | null;
  returnPct: number | null;
  entryDate: string;
  exitDate: string;
  reason: string;
};

export type ClassBookPayload = {
  summary: {
    start: string | null;
    asOf: string | null;
    equity: number | null;
    pnlUsd: number | null;
    cagr: number | null;
    sharpe: number | null;
    maxDrawdown: number | null;
    exposure: number | null;
    cashWeight: number | null;
    rebalances: number | null;
  };
  holdings: ClassHoldingRow[];
  journal: ClassTradeRow[];
  monthly: { date: string; equity: number | null }[];
};

export type ClassApiPayload = {
  disclaimer: string;
  missing: string[];
  stale: string[];
  source: string;
  profiles: Record<ClassRiskProfile, ClassBookPayload & { meta: (typeof CLASS_RISK_PROFILES)[ClassRiskProfile] }>;
  research: typeof CLASS_RESEARCH_BENCHMARKS;
};

function pnlColor(v: number | null | undefined): string {
  if (v == null || v === 0) return "var(--text-secondary)";
  return v > 0 ? "var(--accent-bull)" : "var(--accent-bear)";
}

function postureColor(label: string): string {
  if (label === "trend") return "var(--accent-bull)";
  if (label === "fading") return "var(--accent-warning)";
  if (label === "cash") return "var(--accent-bear)";
  return "var(--text-muted)";
}

function EquityPath({ points }: { points: { date: string; equity: number | null }[] }) {
  const values = points.map((p) => p.equity).filter((v): v is number => v != null);
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(max - min, 1);
  const w = 640;
  const h = 120;
  const coords = values.map((v, i) => {
    const x = (i / (values.length - 1)) * w;
    const y = h - ((v - min) / span) * (h - 8) - 4;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-28" role="img" aria-label="Paper equity by month">
      <polyline fill="none" stroke="var(--accent-info)" strokeWidth="2" points={coords.join(" ")} />
    </svg>
  );
}

type Props = {
  /** Embedded inside trend diagnostic expansion */
  embedded?: boolean;
};

export function ClassRotationStudio({ embedded = false }: Props) {
  const [profile, setProfile] = useState<ClassRiskProfile>("conservative");
  const [data, setData] = useState<ClassApiPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(CLASS_PROFILE_STORAGE_KEY);
      if (saved === "aggressive" || saved === "conservative") setProfile(saved);
    } catch {
      /* ignore */
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    localStorage.setItem(CLASS_PROFILE_STORAGE_KEY, profile);
  }, [ready, profile]);

  const load = useCallback(async () => {
    setError(false);
    try {
      const res = await fetchJson<ClassApiPayload>("/api/class", undefined, { timeoutMs: 120_000 });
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
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const active = data?.profiles?.[profile];
  const other: ClassRiskProfile = profile === "conservative" ? "aggressive" : "conservative";
  const meta = CLASS_RISK_PROFILES[profile];
  const summary = active?.summary;
  const research = data?.research ?? CLASS_RESEARCH_BENCHMARKS;

  const compareCards = useMemo(
    () =>
      (["aggressive", "conservative"] as const).map((id) => {
        const bench = research[id];
        return {
          id,
          title: CLASS_RISK_PROFILES[id].title,
          researchEnd: bench.equityEnd,
          live: data?.profiles?.[id]?.summary.equity,
          cagr: bench.cagr,
          sharpe: bench.sharpe,
          volatility: bench.volatility,
          maxDd: bench.maxDrawdown,
          rebalances: bench.rebalances,
          costsUsd: bench.costsUsd,
        };
      }),
    [data, research],
  );

  if (!ready) {
    return <p className="text-sm text-[var(--text-secondary)]">Opening class rotation…</p>;
  }

  return (
    <div className={embedded ? "space-y-4" : "pf-shell space-y-4 pt-2"}>
      <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          {!embedded && <p className="pf-kicker">Iskrel · Module 15</p>}
          <h1 className={`font-display font-semibold tracking-tight mt-1 ${embedded ? "text-2xl" : "text-3xl"}`}>
            Class rotation studio
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-[var(--text-secondary)]">{meta.tagline}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-full border border-[var(--panel-border)] bg-[var(--surface-alt)] p-1">
            <button
              type="button"
              className="pf-mode"
              data-active={profile === "conservative"}
              onClick={() => setProfile("conservative")}
            >
              {CLASS_RISK_PROFILES.conservative.toggleLabel}
            </button>
            <button
              type="button"
              className="pf-mode"
              data-active={profile === "aggressive"}
              onClick={() => setProfile("aggressive")}
            >
              {CLASS_RISK_PROFILES.aggressive.toggleLabel}
            </button>
          </div>
          {!embedded && (
            <Link href="/diagnostics" className="pf-pill border border-[var(--panel-border)] hover:text-[var(--text-primary)]">
              Trend diagnostic
            </Link>
          )}
        </div>
      </header>

      <section className="pf-card">
        <h2 className="text-lg font-semibold">Pick your risk posture</h2>
        <p className="text-[12px] text-[var(--text-secondary)] mt-1 max-w-3xl">
          Same six macro classes as the trend diagnostic. <strong>High risk</strong> chases paper upside with concentrated
          slots; <strong>Safe</strong> uses capped sleeves, treasury yield on cash, and next-day execution. Research
          ending equity on a shared research window ({research.window}) — same $100k start; live marks below use today’s rules.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {compareCards.map((card) => (
            <button
              key={card.id}
              type="button"
              onClick={() => setProfile(card.id)}
              className="rounded-xl border px-4 py-3 text-left transition-colors"
              style={{
                borderColor: profile === card.id ? "#3b82f6" : "var(--panel-border)",
                background: profile === card.id ? "rgba(59,130,246,0.1)" : "transparent",
              }}
            >
              <p className="text-sm font-semibold">{card.title}</p>
              <p className="text-2xl font-display mt-2 tabular-nums">{usd(card.researchEnd, 0)}</p>
              <p className="text-[11px] text-[var(--text-muted)] mt-1">
                Research {research.start} → {research.end}
              </p>
              <p className="text-[11px] text-[var(--text-secondary)] mt-2 tabular-nums">
                CAGR {pct(card.cagr)} · Sharpe {card.sharpe.toFixed(2)} · Vol {pct(card.volatility)}
              </p>
              <p className="text-[12px] mt-1" style={{ color: pnlColor(card.maxDd) }}>
                Max DD {pct(card.maxDd, 1)} · {card.rebalances} rebal · costs {usd(card.costsUsd, 0)}
              </p>
              {card.live != null && (
                <p className="text-[11px] text-[var(--text-secondary)] mt-1">Live paper {usd(card.live, 0)}</p>
              )}
            </button>
          ))}
        </div>
        <p className="text-[10px] font-terminal text-[var(--text-muted)] mt-3">
          SPY buy &amp; hold · {research.start} → {research.end} · end {usd(research.spyBuyHold.equityEnd, 0)} · CAGR{" "}
          {pct(research.spyBuyHold.cagr)} · Sharpe {research.spyBuyHold.sharpe.toFixed(2)} · DD{" "}
          {pct(research.spyBuyHold.maxDrawdown, 1)}
        </p>
      </section>

      <p className="text-xs text-[var(--text-muted)] border border-[var(--panel-border)] rounded-lg px-3 py-2 bg-[var(--surface-alt)]">
        {data?.disclaimer ?? "Loading…"}
        <span className="block mt-1 font-terminal text-[10px]">
          {meta.execution} · {meta.sizing} · {meta.caps}
          {summary?.start && summary.asOf ? ` · ${summary.start} → ${summary.asOf}` : ""}
        </span>
      </p>

      {error ? (
        <EmptyState title="Class book did not load" detail="Yahoo daily history did not come back. Try again in a minute." />
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            {(
              [
                ["PAPER EQUITY", summary?.equity == null ? "—" : usd(summary.equity), "var(--text-primary)"],
                ["P&L", summary?.pnlUsd == null ? "—" : usd(summary.pnlUsd), pnlColor(summary?.pnlUsd)],
                ["CAGR", summary?.cagr == null ? "—" : pct(summary.cagr), pnlColor(summary?.cagr)],
                ["SHARPE", summary?.sharpe?.toFixed(2) ?? "—", "var(--text-primary)"],
                ["MAX DD", summary?.maxDrawdown == null ? "—" : pct(summary.maxDrawdown), "var(--accent-bear)"],
                ["CASH", summary?.cashWeight == null ? "—" : pct(summary.cashWeight), "var(--text-secondary)"],
              ] as const
            ).map(([label, value, color]) => (
              <div key={label} className="pf-card !p-3">
                <p className="pf-kicker">{label}</p>
                <p className="text-lg font-semibold tabular-nums mt-1" style={{ color }}>
                  {value}
                </p>
              </div>
            ))}
          </div>

          <section className="pf-card">
            <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2">
              <h2 className="text-lg font-semibold">Equity curve</h2>
              <span className="text-[10px] font-terminal text-[var(--text-muted)]">{summary?.asOf ?? "—"}</span>
            </div>
            {loading && !data ? (
              <p className="py-8 text-center text-[var(--text-muted)] text-sm">Building both books from daily history…</p>
            ) : (
              <EquityPath points={active?.monthly ?? []} />
            )}
          </section>

          <section className="pf-card overflow-x-auto">
            <h2 className="text-lg font-semibold mb-3">Today&apos;s book · {meta.title}</h2>
            <table className="w-full text-xs font-terminal min-w-[720px]">
              <thead>
                <tr className="text-[10px] tracking-widest text-[var(--text-muted)] border-b border-[var(--panel-border)]">
                  <th className="text-left py-2 font-normal">CLASS</th>
                  <th className="text-left py-2 font-normal">POSTURE</th>
                  <th className="text-right py-2 font-normal">TARGET</th>
                  <th className="text-right py-2 font-normal">HELD</th>
                  <th className="text-right py-2 font-normal">EWMAC</th>
                  <th className="text-right py-2 font-normal">NOTIONAL</th>
                </tr>
              </thead>
              <tbody>
                {(active?.holdings ?? []).map((row) => (
                  <tr key={row.key} className="border-b border-[var(--panel-border)]">
                    <td className="py-2">
                      <div>{row.label}</div>
                      <div className="text-[10px] text-[var(--text-muted)]">{row.symbol}</div>
                    </td>
                    <td className="py-2 uppercase" style={{ color: postureColor(row.posture) }}>
                      {row.posture}
                    </td>
                    <td className="py-2 text-right tabular-nums">{row.weight == null ? "—" : pct(row.weight, 0)}</td>
                    <td className="py-2 text-right tabular-nums">{row.heldWeight == null ? "—" : pct(row.heldWeight, 0)}</td>
                    <td className="py-2 text-right tabular-nums">{row.ewmac?.toFixed(1) ?? "—"}</td>
                    <td className="py-2 text-right tabular-nums">{row.notional == null ? "—" : usd(row.notional)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-[10px] text-[var(--text-muted)] mt-3">
              Viewing <strong>{meta.toggleLabel}</strong> rules. Switch to{" "}
              <button type="button" className="underline" onClick={() => setProfile(other)}>
                {CLASS_RISK_PROFILES[other].toggleLabel}
              </button>{" "}
              to compare {CLASS_RISK_PROFILES[other].title.toLowerCase()}.
            </p>
          </section>
        </>
      )}

      {data?.missing?.length ? (
        <p className="text-[10px] font-terminal text-[var(--text-muted)]">Missing history: {data.missing.join(", ")}.</p>
      ) : null}
    </div>
  );
}