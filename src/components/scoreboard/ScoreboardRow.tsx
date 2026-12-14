"use client";

import Link from "next/link";
import { BiasChip } from "./BiasChip";
import { orbisScoreColor } from "@/lib/orbisScore";

export type ScreenerRow = {
  symbol: string;
  companyName: string;
  sector: string;
  country: string;
  state: 1 | 0 | -1 | null;
  rank: number | null;
  zMom: number | null;
  fEwmac: number | null;
  z52: number | null;
  breakout: boolean | null;
  volumeConfirmed: boolean | null;
  kamaRegime?: number | null;
  adx?: number | null;
  entryTiming?: string | null;
  convergence: number | null;
  stateChangedAt: string | null;
  dayPct?: number | null;
  relVolume?: number | null;
  pctFromHigh?: number | null;
  price: number | null;
  priceAsOf?: string | null;
  quoteStale?: boolean;
  marketCap: number | null;
  peRatio: number | null;
  orbisScore?: number | null;
  hasTrendRadar?: boolean;
};

function formatPrice(price: number | null): string {
  if (price == null) return "—";
  return price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatSigned(value: number | null | undefined, digits: number, suffix = ""): string {
  if (value == null || Number.isNaN(value)) return "—";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(digits)}${suffix}`;
}

function isRecentFlip(changedAt: string | null): boolean {
  if (!changedAt) return false;
  const diff = Date.now() - new Date(changedAt).getTime();
  return diff < 3 * 24 * 60 * 60 * 1000;
}

export function ScoreboardRow({
  row,
  selected,
  onSelect,
}: {
  row: ScreenerRow;
  selected?: boolean;
  onSelect?: (symbol: string) => void;
}) {
  const noRadar = row.hasTrendRadar === false;
  const dayPct = row.dayPct;
  const relVol = row.relVolume ?? row.fEwmac;
  const offHigh = row.pctFromHigh ?? (row.z52 == null ? null : row.z52 * 100);
  const sectorLabel = row.sector || "—";
  const flip = isRecentFlip(row.stateChangedAt);
  const dayColor = dayPct == null ? "" : dayPct > 0 ? "var(--accent-bull)" : dayPct < 0 ? "var(--accent-bear)" : "";

  return (
    <tr
      onClick={() => onSelect?.(row.symbol)}
      className={`border-b border-[var(--border)] hover:bg-[var(--surface-alt)] transition-colors cursor-pointer ${
        noRadar ? "opacity-60" : ""
      } ${selected ? "bg-[rgba(56,189,248,0.08)] ring-1 ring-inset ring-[var(--accent-info)]/30" : ""}`}
    >
      <td className="px-3 py-2.5">
        {onSelect ? (
          <button type="button" aria-label={`Select ${row.symbol}`} aria-pressed={selected} className="font-semibold">{row.symbol}</button>
        ) : (
          <Link href={`/ticker/${row.symbol}`} className="font-semibold hover:text-[var(--accent-info)]">{row.symbol}</Link>
        )}
        <span className="text-[var(--text-muted)] ml-2 text-xs hidden lg:inline">{row.companyName}</span>
      </td>
      <td className="px-3 py-2.5">
        {noRadar ? (
          <div className="flex flex-col gap-1">
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--badge-bg)] text-[var(--text-muted)] font-terminal w-fit">
              No radar yet
            </span>
            <Link href={`/chart?module=screener-tos&symbols=${encodeURIComponent(row.symbol)}`} className="text-[10px] text-[var(--accent-info)] hover:underline">
              Chart →
            </Link>
          </div>
        ) : row.state == null || row.rank == null ? "—" : (
          <BiasChip state={row.state} rank={row.rank} entryTiming={row.entryTiming} />
        )}
      </td>
      <td className="px-3 py-2.5 text-right font-terminal text-xs font-bold" style={{ color: orbisScoreColor(row.orbisScore) }}>
        {row.orbisScore ?? "—"}
      </td>
      <td className="px-3 py-2.5 text-right font-terminal text-xs" style={{ color: dayColor }}>
        {formatSigned(dayPct, 1, "%")}
      </td>
      <td className="px-3 py-2.5 text-right font-terminal text-xs" style={{ color: relVol == null ? "" : relVol >= 5 ? "var(--accent-bull)" : relVol >= 2 ? "var(--accent-warning)" : "" }}>
        {!noRadar && relVol != null ? relVol.toFixed(2) : "—"}
      </td>
      <td className="px-3 py-2.5 text-right font-terminal text-xs" style={{ color: offHigh != null && offHigh >= -1 ? "var(--accent-bull)" : "" }}>
        {noRadar ? "—" : formatSigned(offHigh, 1, "%")}
      </td>
      <td className="px-3 py-2.5 text-[var(--text-secondary)] text-xs truncate max-w-[9rem]" title={row.sector}>{sectorLabel}</td>
      <td className="px-3 py-2.5 text-right font-terminal text-xs">
        {formatPrice(row.price)}
        {row.quoteStale && <span className="block text-[10px] text-[var(--accent-warning)]">Stale</span>}
      </td>
      <td className="px-3 py-2.5">
        <div className="flex gap-1">
          {flip && (
            <span className="text-[10px] px-1 py-0.5 rounded bg-[var(--accent-info)] text-[var(--surface)] font-terminal font-bold">
              NEW
            </span>
          )}
          {row.breakout && (
            <span className="text-[10px] px-1 py-0.5 rounded bg-[var(--badge-bg)] text-[var(--accent-warning)] font-terminal">
              NEAR HIGH
            </span>
          )}
          {row.volumeConfirmed && (
            <span className="text-[10px] px-1 py-0.5 rounded bg-[var(--badge-bg)] text-[var(--accent-bull)] font-terminal">
              5×
            </span>
          )}
        </div>
      </td>
    </tr>
  );
}
