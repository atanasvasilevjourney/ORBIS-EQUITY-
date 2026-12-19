"use client";

import type { VolatilityStudy } from "@/lib/chartVolatility";

export function VolatilityStudyHeader({ study }: { study: VolatilityStudy }) {
  const lastIdx = study.atrPct.length - 1;
  const atr = study.atrPct[lastIdx];
  const sma = study.atrPctSma20[lastIdx];
  const macd = study.macdLine[lastIdx];
  const sig = study.macdSignal[lastIdx];
  const fmtPct = (v: number | null | undefined) =>
    v != null && Number.isFinite(v) ? `${v.toFixed(2)}%` : "—";

  return (
    <div
      role="region"
      aria-label="Volatility study"
      className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-0.5 border-t border-[var(--border)] bg-[var(--surface-alt)] px-2 py-1 font-terminal text-[9px] leading-4 text-[var(--text-secondary)] sm:gap-x-3 sm:px-3 sm:text-[10px]"
    >
      <span className="text-[var(--text-muted)] tracking-widest">VOL</span>
      <span>
        <span className="text-[var(--accent-info)]">ATR(14)</span> {fmtPct(atr)}
      </span>
      <span>
        <span className="text-[var(--accent-warning)]">SMA(20)</span> {fmtPct(sma)}
      </span>
      <span className="truncate">
        <span className="text-[var(--accent-bull)]">MACD</span>{" "}
        {macd != null && Number.isFinite(macd) ? macd.toFixed(3) : "—"} /{" "}
        {sig != null && Number.isFinite(sig) ? sig.toFixed(3) : "—"}
      </span>
    </div>
  );
}