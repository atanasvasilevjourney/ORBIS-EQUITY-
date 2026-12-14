"use client";

import { useMemo, type ReactNode } from "react";
import { Workspace } from "./Workspace";
import type { EngineRow } from "./types";
import { useDeskData } from "./useDeskData";
import {
  parseOrbPayload,
  type OrbOrderModel,
  type OrbRowModel,
} from "./sourceModels";
import { filterRowsByLinked, useLinkedSymbolsParam } from "./linkedSymbols";

type OrbEngineRow = EngineRow & OrbRowModel;

const px = (value: number | null) => (value == null ? "—" : value.toFixed(2));
const integer = (value: number | null) =>
  value == null ? "—" : Math.round(value).toLocaleString();
const gap = (value: number | null) =>
  value == null ? "—" : `${value >= 0 ? "+" : ""}${value.toFixed(1)}%`;
const signed = (value: number | null, suffix = "") =>
  value == null ? "—" : `${value >= 0 ? "+" : ""}${value.toFixed(2)}${suffix}`;

function statusColor(status: string) {
  if (status === "BREAKOUT" || status === "ACTIVE") return "var(--accent-bull)";
  if (status === "NO_BREAK") return "var(--accent-warning)";
  if (status === "WATCH") return "var(--accent-info)";
  return "var(--text-muted)";
}

function Stat({ label, value, tone }: { label: string; value: ReactNode; tone?: string }) {
  return (
    <div className="min-w-0 rounded border border-[var(--border)] bg-[var(--surface-alt)] px-2.5 py-2">
      <div className="text-[9px] tracking-widest text-[var(--text-muted)]">{label}</div>
      <div className="mt-1 truncate font-bold tabular-nums" style={{ color: tone }}>
        {value}
      </div>
    </div>
  );
}

function OrdersDock({
  orders,
  symbol,
  sessionDate,
}: {
  orders: OrbOrderModel[];
  symbol: string;
  sessionDate: string | null;
}) {
  const sorted = [...orders].sort(
    (a, b) => Number(b.symbol === symbol) - Number(a.symbol === symbol)
  );

  return (
    <section className="rounded border border-[var(--border)] bg-[var(--card-bg)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2">
        <h3 className="text-[10px] tracking-widest text-[var(--text-muted)]">
          PAPER ORDERS · {sessionDate ?? "NO SESSION"}
        </h3>
        <span className="text-[10px] text-[var(--text-muted)]">
          {orders.length} session order{orders.length === 1 ? "" : "s"}
        </span>
      </div>
      {sorted.length ? (
        <div className="divide-y divide-[var(--border)]">
          {sorted.map((order) => {
            const selected = order.symbol === symbol;
            return (
              <div
                key={order.id}
                className={`grid grid-cols-[auto_1fr_auto] items-start gap-3 px-3 py-2 text-xs ${
                  selected ? "bg-[var(--badge-bg)]" : ""
                }`}
              >
                <span
                  className="rounded px-1.5 py-0.5 text-[10px] font-bold"
                  style={{
                    color:
                      order.action === "BUY"
                        ? "var(--accent-bull)"
                        : "var(--accent-bear)",
                  }}
                >
                  {order.action}
                </span>
                <div className="min-w-0">
                  <div className="font-bold">
                    {order.symbol} · {integer(order.shares)} sh · {order.type}
                  </div>
                  <div
                    className="truncate text-[10px] text-[var(--text-muted)]"
                    title={order.reason ?? undefined}
                  >
                    {order.reason ?? "No order reason"}
                  </div>
                </div>
                <div className="text-right text-[10px] tabular-nums text-[var(--text-secondary)]">
                  <div>LMT {px(order.limitPrice)}</div>
                  <div>
                    STP {px(order.stopPrice)} · TP {px(order.takeProfit)}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="px-3 py-4 text-xs text-[var(--text-muted)]">
          No breakout fills this session.
        </p>
      )}
    </section>
  );
}

function OrbDetail({
  row,
  orders,
}: {
  row: OrbEngineRow;
  orders: OrbOrderModel[];
}) {
  return (
    <div className="space-y-3 font-terminal text-xs">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="OPEN" value={px(row.open)} />
        <Stat label="OR LOW" value={px(row.orLow)} tone="var(--accent-info)" />
        <Stat label="OR HIGH" value={px(row.orHigh)} tone="var(--accent-info)" />
        <Stat label="ENTRY" value={px(row.entry)} tone="var(--accent-warning)" />
        <Stat label="STOP" value={px(row.stop)} tone="var(--accent-bear)" />
        <Stat label="TARGET" value={px(row.takeProfit)} tone="var(--accent-bull)" />
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded border border-[var(--border)] px-3 py-2 text-[10px] text-[var(--text-secondary)]">
        <span>
          STATUS{" "}
          <strong style={{ color: statusColor(row.status) }}>{row.status}</strong>
        </span>
        <span>SIZE {integer(row.shares)} sh</span>
        <span>GAP {gap(row.gapPct)}</span>
        <span>R {signed(row.rMultiple)}</span>
        <span>SESSION {row.sessionDate ?? "—"}</span>
      </div>
      <OrdersDock orders={orders} symbol={row.symbol} sessionDate={row.sessionDate} />
    </div>
  );
}

function OrbHeader({
  sessionDate,
  names,
  breakouts,
  headline,
}: {
  sessionDate: string | null;
  names: number | null;
  breakouts: number | null;
  headline: string | null;
}) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2 font-terminal text-[10px]">
      <span className="rounded border border-[var(--border)] px-2 py-1">
        SESSION {sessionDate ?? "—"}
      </span>
      <span className="rounded border border-[var(--border)] px-2 py-1">
        GAPPERS {integer(names)}
      </span>
      <span className="rounded border border-[var(--border)] px-2 py-1 text-[var(--accent-bull)]">
        BREAKOUTS {integer(breakouts)}
      </span>
      {headline ? (
        <span className="max-w-full truncate text-[var(--text-secondary)]" title={headline}>
          {headline}
        </span>
      ) : null}
    </div>
  );
}

export function OrbSource() {
  const linkedSymbols = useLinkedSymbolsParam();
  const { data, loading, error, retry } = useDeskData<unknown>("/api/orb");
  const desk = useMemo(() => parseOrbPayload(data), [data]);
  const rows = useMemo<OrbEngineRow[]>(
    () =>
      filterRowsByLinked(desk.rows, linkedSymbols).map((row) => ({
        ...row,
        primary: (
          <span
            className="font-bold tabular-nums"
            style={{
              color:
                (row.gapPct ?? 0) >= 0
                  ? "var(--accent-bull)"
                  : "var(--accent-bear)",
            }}
          >
            {gap(row.gapPct)}
          </span>
        ),
        secondary: (
          <span className="block max-w-[13rem] truncate">
            {px(row.referencePrice)} · {row.status}
          </span>
        ),
      })),
    [desk.rows, linkedSymbols]
  );

  return (
    <Workspace
      rows={rows}
      linkedSymbols={linkedSymbols}
      loading={loading}
      error={error || (data !== null && desk.malformed)}
      retry={retry}
      listTitle="Opening range · 5m"
      asOf={desk.sessionDate ?? desk.asOfDate}
      stale={desk.stale}
      filters={
        <OrbHeader
          sessionDate={desk.sessionDate}
          names={desk.names}
          breakouts={desk.breakouts}
          headline={desk.headline}
        />
      }
      empty={
        desk.hasSummary
          ? "No ≥4% gappers this session."
          : "No ORB session is available."
      }
      detail={(row) => <OrbDetail row={row} orders={desk.orders} />}
    />
  );
}
