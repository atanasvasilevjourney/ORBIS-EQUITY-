"use client";

import { useMemo, useState, type ReactNode } from "react";
import { Workspace } from "./Workspace";
import type { EngineRow } from "./types";
import { useDeskData } from "./useDeskData";
import {
  parseLoopPayload,
  sortLoopSignals,
  type LoopOrderModel,
  type LoopPositionModel,
  type LoopSignalModel,
  type LoopSignalSort,
} from "./sourceModels";
import { filterRowsByLinked, useLinkedSymbolsParam } from "./linkedSymbols";

type ModuleId = "loop-positions" | "loop-orders" | "loop-signals";
type Sleeve = "donchian" | "xs";

type LoopEngineRow = EngineRow & (
  | { rowKind: "position"; source: LoopPositionModel }
  | { rowKind: "order"; source: LoopOrderModel }
  | { rowKind: "signal"; source: LoopSignalModel }
);

const px = (value: number | null) => (value == null ? "—" : value.toFixed(2));
const usd = (value: number | null) =>
  value == null
    ? "—"
    : value.toLocaleString(undefined, {
        style: "currency",
        currency: "USD",
        maximumFractionDigits: 0,
      });
const pct = (value: number | null) =>
  value == null ? "—" : `${(value * 100).toFixed(1)}%`;
const integer = (value: number | null) =>
  value == null ? "—" : Math.round(value).toLocaleString();
const compact = (value: string | null, max = 28) => {
  if (!value) return "—";
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
};

function ToneBadge({
  children,
  tone,
}: {
  children: ReactNode;
  tone: "bull" | "bear" | "info";
}) {
  const color =
    tone === "bull"
      ? "var(--accent-bull)"
      : tone === "bear"
        ? "var(--accent-bear)"
        : "var(--accent-info)";
  return (
    <span
      className="rounded bg-[var(--badge-bg)] px-1.5 py-0.5 text-[10px] font-bold"
      style={{ color }}
    >
      {children}
    </span>
  );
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

function PositionDetail({ row }: { row: LoopPositionModel }) {
  const priceFresh = row.priceStatus === "fresh";
  const pnlTone =
    !priceFresh
      ? "var(--text-muted)"
      : (row.unrealizedPnlUsd ?? 0) >= 0
      ? "var(--accent-bull)"
      : "var(--accent-bear)";
  return (
    <div className="space-y-3 font-terminal text-xs">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
        <Stat label="SLEEVE" value={row.sleeve === "xs" ? "XS" : "DONCHIAN"} />
        <Stat label="SHARES" value={integer(row.shares)} />
        <Stat label="ENTRY" value={px(row.entry)} tone="var(--accent-warning)" />
        <Stat
          label="LAST"
          value={priceFresh ? px(row.last) : row.priceStatus.toUpperCase()}
          tone={priceFresh ? undefined : "var(--accent-warning)"}
        />
        <Stat label="STOP" value={px(row.stop)} tone="var(--accent-bear)" />
        <Stat
          label="P&L"
          value={priceFresh ? usd(row.unrealizedPnlUsd) : "—"}
          tone={pnlTone}
        />
        <Stat
          label={row.sleeve === "xs" ? "RS" : "NOTIONAL"}
          value={row.sleeve === "xs" ? integer(row.rsPct) : usd(row.riskUsd)}
        />
        <Stat label="DAYS" value={integer(row.daysHeld)} />
      </div>
      <div className="grid gap-2 rounded border border-[var(--border)] px-3 py-2 text-[10px] text-[var(--text-secondary)] sm:grid-cols-[1fr_auto]">
        <p className="min-w-0">
          <span className="text-[var(--text-muted)]">REASON </span>
          {row.reason ?? "No position reason"}
        </p>
        <p>
          {row.sector ?? "No sector"} · opened {row.openedAt ?? "—"} · px{" "}
          {row.priceAsOfDate ?? "unknown"}
        </p>
      </div>
      {row.priceStatus !== "fresh" ? (
        <p className="rounded border border-[var(--accent-warning)] px-3 py-2 text-[10px] text-[var(--accent-warning)]">
          {row.priceStatus.toUpperCase()}: {row.priceReason ?? "Price freshness is unknown."}
        </p>
      ) : null}
    </div>
  );
}

function OrderDetail({ row }: { row: LoopOrderModel }) {
  const actionTone =
    row.action === "BUY" ? "var(--accent-bull)" : "var(--accent-bear)";
  return (
    <div className="space-y-3 font-terminal text-xs">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="ACTION" value={row.action} tone={actionTone} />
        <Stat label="TYPE" value={row.type} />
        <Stat label="SHARES" value={integer(row.shares)} />
        <Stat label="LIMIT" value={row.limitPrice == null ? "MKT" : px(row.limitPrice)} />
        <Stat label="FILL" value={px(row.fillPrice)} />
        <Stat label="NOTIONAL" value={usd(row.riskUsd)} tone="var(--accent-warning)" />
      </div>
      <div className="rounded border border-[var(--border)] px-3 py-2 text-[var(--text-secondary)]">
        <span className="text-[10px] text-[var(--text-muted)]">ORDER REASON </span>
        {row.reason ?? "No order reason"}
        <span className="ml-3 text-[10px] text-[var(--text-muted)]">
          {row.createdAt ?? row.sessionDate ?? "—"}
        </span>
      </div>
    </div>
  );
}

function SignalDetail({ row }: { row: LoopSignalModel }) {
  const entry = row.kind === "entry";
  return (
    <div className="space-y-3 font-terminal text-xs">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat
          label="SIGNAL"
          value={entry ? "ENTRY" : "EXIT"}
          tone={entry ? "var(--accent-bull)" : "var(--accent-bear)"}
        />
        <Stat label="SCORE" value={row.score == null ? "—" : row.score.toFixed(2)} />
        <Stat label="AS OF" value={row.asOf ?? "—"} />
        <Stat label="KNOWN ON" value={row.knownOn ?? "—"} />
      </div>
      <div className="rounded border border-[var(--border)] px-3 py-2 text-[var(--text-secondary)]">
        <span className="text-[10px] text-[var(--text-muted)]">SIGNAL REASON </span>
        {row.reason ?? "No published reason"}
      </div>
    </div>
  );
}

function LoopDetail({ row }: { row: LoopEngineRow }) {
  if (row.rowKind === "position") return <PositionDetail row={row.source} />;
  if (row.rowKind === "order") return <OrderDetail row={row.source} />;
  return <SignalDetail row={row.source} />;
}

function SleeveFilter({
  sleeve,
  onChange,
}: {
  sleeve: Sleeve;
  onChange: (sleeve: Sleeve) => void;
}) {
  return (
    <div className="inline-flex rounded border border-[var(--border)] p-0.5 font-terminal text-[10px]">
      {(["donchian", "xs"] as const).map((value) => (
        <button
          key={value}
          type="button"
          aria-pressed={sleeve === value}
          className={`rounded px-2 py-1 ${
            sleeve === value
              ? "bg-[var(--badge-bg)] text-[var(--accent-info)]"
              : "text-[var(--text-muted)]"
          }`}
          onClick={() => onChange(value)}
        >
          {value === "donchian" ? "DONCHIAN" : "XS"}
        </button>
      ))}
    </div>
  );
}

function SignalSort({
  sort,
  onChange,
}: {
  sort: LoopSignalSort;
  onChange: (sort: LoopSignalSort) => void;
}) {
  return (
    <label className="flex items-center gap-2 font-terminal text-[10px] text-[var(--text-muted)]">
      SORT
      <select
        className="rounded border border-[var(--border)] bg-[var(--surface-alt)] px-2 py-1 text-[var(--text-secondary)]"
        value={sort}
        onChange={(event) => onChange(event.target.value as LoopSignalSort)}
      >
        <option value="score">SCORE</option>
        <option value="symbol">SYMBOL</option>
        <option value="signal">SIGNAL</option>
      </select>
    </label>
  );
}

function Summary({
  asOfDate,
  equity,
  deployedPct,
  names,
  stale,
  staleReason,
}: {
  asOfDate: string | null;
  equity: number | null;
  deployedPct: number | null;
  names: number | null;
  stale: boolean | null;
  staleReason: string | null;
}) {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 font-terminal text-[10px] text-[var(--text-muted)]">
      <span>EQUITY {usd(equity)}</span>
      <span>DEPLOYED {pct(deployedPct)}</span>
      <span>NAMES {integer(names)}</span>
      <span>AS OF {asOfDate ?? "—"}</span>
      {stale ? (
        <span className="text-[var(--accent-warning)]">
          STALE · {staleReason ?? "snapshot is stale"}
        </span>
      ) : null}
    </div>
  );
}

export function LoopSource({ moduleId }: { moduleId: ModuleId }) {
  const linkedSymbols = useLinkedSymbolsParam();
  const { data, loading, error, retry } = useDeskData<unknown>("/api/loop");
  const [sleeve, setSleeve] = useState<Sleeve>("donchian");
  const [signalSort, setSignalSort] = useState<LoopSignalSort>("score");
  const desk = useMemo(() => parseLoopPayload(data), [data]);
  const activePositionSummary = desk.summaries[sleeve];
  const donchianSummary = desk.summaries.donchian;

  const rows = useMemo<LoopEngineRow[]>(() => {
    if (moduleId === "loop-positions") {
      return desk.positions[sleeve].map((position) => ({
        id: position.id,
        symbol: position.symbol,
        companyName: position.companyName,
        levels: position.levels,
        referencePrice: position.referencePrice,
        sessionDate: position.sessionDate,
        primary: (
          position.priceStatus === "fresh" ? (
            <span
              className="font-bold tabular-nums"
              style={{
                color:
                  (position.unrealizedPnlUsd ?? 0) >= 0
                    ? "var(--accent-bull)"
                    : "var(--accent-bear)",
              }}
            >
              {usd(position.unrealizedPnlUsd)}
            </span>
          ) : (
            <ToneBadge tone={position.priceStatus === "stale" ? "bear" : "info"}>
              {position.priceStatus.toUpperCase()}
            </ToneBadge>
          )
        ),
        secondary: (
          <span className="block max-w-[13rem] truncate">
            {position.priceStatus === "fresh"
              ? `${px(position.last)} · ${integer(position.daysHeld)}d · ${compact(position.sector, 12)}`
              : compact(position.priceReason, 27)}
          </span>
        ),
        rowKind: "position",
        source: position,
      }));
    }

    if (moduleId === "loop-orders") {
      return desk.orders.map((order) => ({
        id: order.id,
        symbol: order.symbol,
        levels: order.levels,
        referencePrice: order.referencePrice,
        sessionDate: order.sessionDate,
        primary: (
          <ToneBadge tone={order.action === "BUY" ? "bull" : "bear"}>
            {order.action}
          </ToneBadge>
        ),
        secondary: (
          <span className="block max-w-[13rem] truncate">
            {integer(order.shares)} sh · {compact(order.type, 14)}
          </span>
        ),
        rowKind: "order",
        source: order,
      }));
    }

    return sortLoopSignals(desk.signals, signalSort).map((signal) => ({
      id: signal.id,
      symbol: signal.symbol,
      referencePrice: null,
      sessionDate: signal.asOf,
      primary: (
        <ToneBadge tone={signal.kind === "entry" ? "bull" : "bear"}>
          {signal.kind === "entry"
            ? signal.score == null
              ? "ENTRY"
              : signal.score.toFixed(2)
            : "EXIT"}
        </ToneBadge>
      ),
      secondary: (
        <span className="block max-w-[13rem] truncate">
          {signal.kind.toUpperCase()} · {compact(signal.reason, 18)}
        </span>
      ),
      rowKind: "signal",
      source: signal,
    }));
  }, [desk, moduleId, signalSort, sleeve]);
  const displayRows = useMemo(
    () => filterRowsByLinked(rows, linkedSymbols),
    [rows, linkedSymbols],
  );

  const title =
    moduleId === "loop-positions"
      ? "Loop · Positions"
      : moduleId === "loop-orders"
        ? "Loop · Orders"
        : "Loop · Signals";
  const empty =
    moduleId === "loop-positions"
      ? activePositionSummary
        ? `No open ${sleeve === "xs" ? "XS" : "Donchian"} positions.`
        : `No ${sleeve === "xs" ? "XS" : "Donchian"} snapshot is available.`
      : moduleId === "loop-orders"
        ? donchianSummary
          ? "No orders in the latest Loop run."
          : "No Loop run is available."
        : desk.hasSignalSnapshot
          ? desk.signalSuppressionReason ??
            "No published Loop entry or exit signals."
          : "No Loop signal snapshot is available.";
  const filters =
    moduleId === "loop-positions" ? (
      <div className="flex flex-wrap items-center gap-3">
        <SleeveFilter sleeve={sleeve} onChange={setSleeve} />
        {activePositionSummary ? (
          <Summary {...activePositionSummary} />
        ) : null}
      </div>
    ) : moduleId === "loop-signals" ? (
      <div className="flex flex-wrap items-center gap-3">
        <SignalSort sort={signalSort} onChange={setSignalSort} />
        <span className="font-terminal text-[10px] text-[var(--text-muted)]">
          SIGNALS {rows.length} · AS OF {desk.signalsAsOfDate ?? "—"}
        </span>
        {desk.signalSuppressionReason ? (
          <span className="font-terminal text-[10px] text-[var(--accent-warning)]">
            {desk.signalSuppressionReason}
          </span>
        ) : null}
      </div>
    ) : (
      donchianSummary ? <Summary {...donchianSummary} /> : null
    );
  const asOf =
    moduleId === "loop-positions"
      ? activePositionSummary?.asOfDate ?? null
      : moduleId === "loop-signals"
        ? desk.signalsAsOfDate
        : donchianSummary?.asOfDate ?? null;
  const sectionError =
    moduleId === "loop-positions"
      ? sleeve === "xs"
        ? desk.sectionErrors.xsPositions
        : desk.sectionErrors.positions
      : moduleId === "loop-orders"
        ? desk.sectionErrors.orders
        : desk.sectionErrors.signals;
  const workspaceStale =
    moduleId === "loop-positions"
      ? activePositionSummary?.stale !== false
      : moduleId === "loop-signals"
        ? desk.signalSuppressionReason !== null
        : desk.stale;

  return (
    <Workspace
      rows={displayRows}
      linkedSymbols={linkedSymbols}
      loading={loading}
      error={error || (data !== null && sectionError)}
      retry={retry}
      listTitle={title}
      asOf={asOf}
      stale={workspaceStale}
      filters={filters}
      empty={empty}
      detail={(row) => <LoopDetail row={row} />}
    />
  );
}
