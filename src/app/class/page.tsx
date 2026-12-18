"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ModuleHeader } from "@/components/ui/ModuleHeader";
import { ModulePanel } from "@/components/ui/ModulePanel";
import { EmptyState } from "@/components/ui/EmptyState";
import { MetricStrip } from "@/components/ui/MetricStrip";
import { fetchJson } from "@/lib/clientFetch";

type Holding = {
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
  shares: number | null;
  entry: number | null;
  notional: number | null;
  unrealizedPnl: number | null;
};

type Trade = {
  symbol: string;
  label: string;
  shares: number | null;
  entry: number | null;
  exit: number | null;
  pnlUsd: number | null;
  returnPct: number | null;
  entryDate: string;
  exitDate: string;
  reason: string;
};

type Payload = {
  disclaimer: string;
  missing: string[];
  source: string;
  summary: {
    start: string | null;
    asOf: string | null;
    equity: number | null;
    pnlUsd: number | null;
    realizedPnlUsd: number | null;
    unrealizedPnlUsd: number | null;
    cagr: number | null;
    sharpe: number | null;
    maxDrawdown: number | null;
    exposure: number | null;
    cashWeight: number | null;
    closedTrades: number;
    winRatePct: number | null;
  };
  holdings: Holding[];
  journal: Trade[];
  monthly: { date: string; equity: number | null }[];
};

const usd = (v: number | null | undefined, d = 0) =>
  v == null ? "—" : v.toLocaleString(undefined, { style: "currency", currency: "USD", maximumFractionDigits: d });
const pct = (v: number | null | undefined, d = 1) => (v == null ? "—" : `${(v * 100).toFixed(d)}%`);
const num = (v: number | null | undefined, d = 1) => (v == null ? "—" : v.toFixed(d));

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

export default function ClassPage() {
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    setError(false);
    try {
      const res = await fetchJson<Payload>("/api/class", undefined, { timeoutMs: 70_000 });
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

  const summary = data?.summary;
  const pnl = summary?.pnlUsd ?? null;

  return (
    <div className="px-4 py-6 space-y-4">
      <ModuleHeader
        module="MODULE 15"
        title="Class rotation"
        description="EWMAC-weighted paper book across equities, bonds, gold, commodities, the dollar, and crypto. BTC is capped at 20%; idle cash earns BIL. Signals at the close, fills next session."
        source="Paper · 10y history"
        accent="var(--accent-info)"
      />

      <p className="text-xs font-terminal text-[var(--text-muted)] border border-[var(--panel-border)] rounded px-3 py-2 bg-[var(--surface-alt)]">
        {data?.disclaimer ?? "Loading the class book…"}{" "}
        <Link href="/diagnostics" className="underline text-[var(--accent-info)]">
          Open the trend diagnostic
        </Link>
        {summary?.start && summary.asOf ? ` · ${summary.start} → ${summary.asOf}` : ""}
        {data?.source ? ` · ${data.source}` : ""}
      </p>

      <MetricStrip
        loading={loading && !data}
        columns={6}
        items={[
          { label: "PAPER EQUITY", value: usd(summary?.equity), color: "var(--text-primary)" },
          { label: "TOTAL P&L", value: usd(pnl), color: pnlColor(pnl) },
          { label: "CAGR", value: summary?.cagr == null ? "—" : pct(summary.cagr), color: pnlColor(summary?.cagr) },
          { label: "SHARPE", value: num(summary?.sharpe, 2) },
          { label: "MAX DD", value: summary?.maxDrawdown == null ? "—" : pct(summary.maxDrawdown), color: "var(--accent-bear)" },
          { label: "CASH", value: summary?.cashWeight == null ? "—" : pct(summary.cashWeight) },
        ]}
      />

      {error ? (
        <EmptyState title="Class book did not load" detail="Yahoo daily history did not come back. Try again in a minute." />
      ) : (
        <>
          <ModulePanel title="PAPER EQUITY" badge={summary?.asOf ?? "—"} accent="var(--accent-info)" source="month-end marks">
            {loading && !data ? (
              <p className="px-3 py-8 text-center text-[var(--text-muted)] font-terminal text-sm">Building the book from daily history…</p>
            ) : (
              <div className="px-3 py-2">
                <EquityPath points={data?.monthly ?? []} />
                <p className="text-[10px] font-terminal text-[var(--text-muted)]">
                  Realized {usd(summary?.realizedPnlUsd)} · open {usd(summary?.unrealizedPnlUsd)} · {summary?.closedTrades ?? 0} closed lots
                  {summary?.winRatePct != null ? ` · ${summary.winRatePct.toFixed(0)}% winners` : ""}
                  {summary?.exposure != null ? ` · average exposure ${pct(summary.exposure, 0)}` : ""}
                </p>
              </div>
            )}
          </ModulePanel>

          <ModulePanel title="TODAY'S BOOK" badge="EQUAL SLOT" accent="var(--accent-bull)" source="target at the last close">
            <div className="overflow-x-auto">
              <table className="w-full text-xs font-terminal">
                <thead>
                  <tr className="text-[10px] tracking-widest text-[var(--text-muted)] border-b border-[var(--panel-border)]">
                    <th className="text-left px-3 py-2 font-normal">CLASS</th>
                    <th className="text-left px-3 py-2 font-normal">POSTURE</th>
                    <th className="text-right px-3 py-2 font-normal">EWMAC</th>
                    <th className="text-right px-3 py-2 font-normal">ACCEL</th>
                    <th className="text-right px-3 py-2 font-normal">TARGET</th>
                    <th className="text-right px-3 py-2 font-normal">HELD</th>
                    <th className="text-right px-3 py-2 font-normal">LAST</th>
                    <th className="text-right px-3 py-2 font-normal">NOTIONAL</th>
                    <th className="text-right px-3 py-2 font-normal">OPEN P&L</th>
                  </tr>
                </thead>
                <tbody>
                  {(data?.holdings ?? []).map((row) => (
                    <tr key={row.key} className="border-b border-[var(--panel-border)]">
                      <td className="px-3 py-2">
                        <div className="text-[var(--text-primary)]">{row.label}</div>
                        <div className="text-[10px] text-[var(--text-muted)]">{row.symbol}</div>
                      </td>
                      <td className="px-3 py-2 uppercase" style={{ color: postureColor(row.posture) }}>{row.posture}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{num(row.ewmac, 1)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{num(row.accel, 1)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{pct(row.weight, 0)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{pct(row.heldWeight, 0)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {row.last == null ? "—" : row.last.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                        <div className="text-[10px]" style={{ color: pnlColor(row.dayPct) }}>{row.dayPct == null ? "" : `${row.dayPct > 0 ? "+" : ""}${row.dayPct.toFixed(2)}%`}</div>
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{usd(row.notional)}</td>
                      <td className="px-3 py-2 text-right tabular-nums" style={{ color: pnlColor(row.unrealizedPnl) }}>{usd(row.unrealizedPnl)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </ModulePanel>

          <ModulePanel title="CLOSED LOTS" badge="FIFO" accent="var(--accent-warning)" source="latest 40">
            {(data?.journal.length ?? 0) === 0 && !loading ? (
              <EmptyState title="No closed lots yet" detail="A class leaves the journal when its slot goes to cash or is cut." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs font-terminal">
                  <thead>
                    <tr className="text-[10px] tracking-widest text-[var(--text-muted)] border-b border-[var(--panel-border)]">
                      <th className="text-left px-3 py-2 font-normal">CLASS</th>
                      <th className="text-right px-3 py-2 font-normal">ENTRY</th>
                      <th className="text-right px-3 py-2 font-normal">EXIT</th>
                      <th className="text-left px-3 py-2 font-normal">DATES</th>
                      <th className="text-left px-3 py-2 font-normal">REASON</th>
                      <th className="text-right px-3 py-2 font-normal">RETURN</th>
                      <th className="text-right px-3 py-2 font-normal">P&L</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data?.journal ?? []).map((trade, i) => (
                      <tr key={`${trade.symbol}-${trade.exitDate}-${i}`} className="border-b border-[var(--panel-border)]">
                        <td className="px-3 py-2">
                          <div className="text-[var(--text-primary)]">{trade.label}</div>
                          <div className="text-[10px] text-[var(--text-muted)]">{trade.symbol}</div>
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{trade.entry == null ? "—" : trade.entry.toLocaleString(undefined, { maximumFractionDigits: 2 })}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{trade.exit == null ? "—" : trade.exit.toLocaleString(undefined, { maximumFractionDigits: 2 })}</td>
                        <td className="px-3 py-2 text-[var(--text-secondary)]">{trade.entryDate} → {trade.exitDate}</td>
                        <td className="px-3 py-2 uppercase text-[var(--text-muted)]">{trade.reason}</td>
                        <td className="px-3 py-2 text-right tabular-nums" style={{ color: pnlColor(trade.returnPct) }}>{trade.returnPct == null ? "—" : `${trade.returnPct.toFixed(1)}%`}</td>
                        <td className="px-3 py-2 text-right tabular-nums" style={{ color: pnlColor(trade.pnlUsd) }}>{usd(trade.pnlUsd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </ModulePanel>
        </>
      )}

      {data?.missing?.length ? (
        <p className="text-[10px] font-terminal text-[var(--text-muted)]">Missing history: {data.missing.join(", ")}.</p>
      ) : null}
    </div>
  );
}
