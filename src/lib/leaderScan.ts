import type { ChartLevel } from "@/components/chart/TradingChart";
import { isSnapshotStale } from "@/lib/freshness";

export const LEADER_HOLD_SESSIONS = 10;

export type LeaderStatus = "HELD" | "QUEUED";

export type LeaderRowModel = {
  id: string;
  symbol: string;
  companyName?: string;
  status: LeaderStatus;
  sector: string | null;
  etf: string | null;
  entryDate: string | null;
  entry: number | null;
  last: number | null;
  retPct: number | null;
  ret20Pct: number | null;
  extPct: number | null;
  sessionN: number | null;
  rank: number | null;
  referencePrice: number | null;
  sessionDate: string | null;
  levels: ChartLevel[];
};

export type LeaderDeskModel = {
  asOf: string | null;
  headline: string | null;
  namesHeld: number | null;
  namesQueued: number | null;
  stale: boolean;
  malformed: boolean;
  rows: LeaderRowModel[];
};

const EMPTY: LeaderDeskModel = {
  asOf: null,
  headline: null,
  namesHeld: null,
  namesQueued: null,
  stale: true,
  malformed: false,
  rows: [],
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function num(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return value;
}

function symbol(value: unknown): string | null {
  const raw = text(value)?.toUpperCase();
  if (!raw || !/^[A-Z][A-Z0-9.-]{0,9}$/.test(raw)) return null;
  return raw;
}

export function parseLeaderPayload(payload: unknown): LeaderDeskModel {
  if (!isRecord(payload) || !Array.isArray(payload.book)) {
    return { ...EMPTY, malformed: payload != null };
  }
  const summary = isRecord(payload.summary) ? payload.summary : null;
  const asOf = text(summary?.asOfDate);
  const stale = payload.stale === true || isSnapshotStale(asOf);
  const rows = payload.book.flatMap((raw): LeaderRowModel[] => {
    if (!isRecord(raw)) return [];
    const ticker = symbol(raw.symbol);
    const status = raw.status === "HELD" || raw.status === "QUEUED" ? raw.status : null;
    if (!ticker || !status) return [];
    const entry = num(raw.entry);
    const last = num(raw.last);
    return [{
      id: ticker,
      symbol: ticker,
      companyName: text(raw.companyName) ?? undefined,
      status,
      sector: text(raw.sector),
      etf: text(raw.etf),
      entryDate: text(raw.entryDate),
      entry,
      last,
      retPct: num(raw.retPct),
      ret20Pct: num(raw.ret20Pct),
      extPct: num(raw.extPct),
      sessionN: num(raw.sessionN),
      rank: num(raw.rank),
      referencePrice: last ?? entry,
      sessionDate: asOf,
      levels: !stale && status === "HELD" && entry != null
        ? [{ price: entry, title: "Entry", color: "var(--accent-info)", dashed: true }]
        : [],
    }];
  });
  rows.sort((a, b) => {
    if (a.status !== b.status) return a.status === "HELD" ? -1 : 1;
    return (a.rank ?? 99) - (b.rank ?? 99) || a.symbol.localeCompare(b.symbol);
  });
  return {
    asOf,
    headline: text(summary?.headline),
    namesHeld: num(summary?.namesHeld),
    namesQueued: num(summary?.namesQueued),
    stale,
    malformed: false,
    rows,
  };
}
