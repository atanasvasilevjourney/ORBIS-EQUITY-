"use client";

import { useMemo, type ReactNode } from "react";
import { LEADER_HOLD_SESSIONS, parseLeaderPayload, type LeaderRowModel } from "@/lib/leaderScan";
import { filterRowsByLinked, useLinkedSymbolsParam } from "./linkedSymbols";
import type { EngineRow } from "./types";
import { useDeskData } from "./useDeskData";
import { Workspace } from "./Workspace";

type LeaderEngineRow = EngineRow & LeaderRowModel;

const px = (value: number | null) => (value == null ? "—" : value.toFixed(2));
const signed = (value: number | null) =>
  value == null ? "—" : `${value >= 0 ? "+" : ""}${value.toFixed(1)}%`;

function Stat({ label, value, tone }: { label: string; value: ReactNode; tone?: string }) {
  return (
    <div className="min-w-0 rounded border border-[var(--border)] bg-[var(--surface-alt)] px-2.5 py-2">
      <div className="text-[9px] tracking-widest text-[var(--text-muted)]">{label}</div>
      <div className="mt-1 truncate font-bold tabular-nums" style={{ color: tone }}>{value}</div>
    </div>
  );
}

function LeaderDetail({ row }: { row: LeaderEngineRow }) {
  const tone = (row.retPct ?? 0) >= 0 ? "var(--accent-bull)" : "var(--accent-bear)";
  return (
    <section className="rounded border border-[var(--border)] bg-[var(--card-bg)] p-3">
      <h3 className="text-[10px] tracking-widest text-[var(--text-muted)]">
        {row.status === "HELD" ? "OPEN PAPER POSITION" : "NEXT OPEN"}
      </h3>
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="20-DAY" value={signed(row.ret20Pct)} />
        <Stat label="ABOVE 10-DAY" value={signed(row.extPct)} />
        <Stat label="SECTOR FUND" value={row.etf ?? "—"} />
        <Stat
          label={row.status === "HELD" ? "FROM ENTRY" : "FILL"}
          value={row.status === "HELD" ? signed(row.retPct) : "Next open"}
          tone={row.status === "HELD" ? tone : undefined}
        />
      </div>
      <p className="mt-3 text-xs leading-relaxed text-[var(--text-secondary)]">
        {row.companyName ? `${row.companyName}. ` : ""}
        {row.sector ?? "Sector"} through {row.etf ?? "its fund"}. The close has to be above a rising
        10-day average, and no more than 8% above it, while that fund is rising the same way. The
        book holds the five strongest 20-day returns for {LEADER_HOLD_SESSIONS} sessions.
        {row.status === "HELD" && row.sessionN != null
          ? ` This is session ${Math.round(row.sessionN)} of ${LEADER_HOLD_SESSIONS}, filled ${row.entryDate ?? "—"} at ${px(row.entry)}.`
          : " This name is a candidate for the next open. It is not filled yet."}
        {" "}Marks are gross. The tested book charged 10 basis points round trip.
      </p>
    </section>
  );
}

export function LeaderSource() {
  const linkedSymbols = useLinkedSymbolsParam();
  const { data, loading, error, retry } = useDeskData<unknown>("/api/leader-scan");
  const desk = useMemo(() => parseLeaderPayload(data), [data]);
  const rows = useMemo<LeaderEngineRow[]>(
    () =>
      filterRowsByLinked(
        desk.rows.map((row) => ({ ...row, symbol: row.symbol })),
        linkedSymbols
      ).map((row) => ({
        ...row,
        primary: (
          <span
            className="font-bold tabular-nums"
            style={{ color: row.status === "HELD" ? "var(--accent-bull)" : "var(--accent-info)" }}
          >
            {row.status === "HELD" ? `Day ${Math.round(row.sessionN ?? 0)}` : "Next"}
          </span>
        ),
        secondary: (
          <span className="block max-w-[14rem] truncate">
            {row.etf ?? "—"} · 20d {signed(row.ret20Pct)}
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
      listTitle="Leaders · 10 sessions"
      asOf={desk.asOf}
      stale={desk.stale}
      filters={
        <div className="flex min-w-0 flex-wrap items-center gap-2 font-terminal text-[10px]">
          <span className="rounded border border-[var(--border)] px-2 py-1">HELD {desk.namesHeld ?? "—"}</span>
          <span className="rounded border border-[var(--border)] px-2 py-1">NEXT OPEN {desk.namesQueued ?? "—"}</span>
          {desk.headline ? (
            <span className="max-w-full truncate text-[var(--text-secondary)]" title={desk.headline}>
              {desk.headline}
            </span>
          ) : null}
        </div>
      }
      empty={
        desk.asOf
          ? "No names are held or queued. The sector funds are not in a rising 10-day trend, or every leader is more than 8% above its average."
          : "No leader book yet. It is written after the close."
      }
      detail={(row) => <LeaderDetail row={row} />}
    />
  );
}
