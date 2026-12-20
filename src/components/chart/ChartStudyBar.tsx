"use client";

import { isPriceAction, type ChartStudyPrefs, type StudyIndicatorKey } from "@/lib/chartStudies";

type Props = {
  prefs: ChartStudyPrefs;
  daily: boolean;
  markTool: boolean;
  markCount: number;
  onToggle: (key: StudyIndicatorKey) => void;
  onPriceAction: () => void;
  onMarkTool: () => void;
  onClearMarks: () => void;
};

const STUDIES: {
  key: StudyIndicatorKey;
  label: string;
  title: string;
  dailyOnly?: boolean;
  intradayOnly?: boolean;
}[] = [
  { key: "volume", label: "VOL", title: "Volume pane" },
  { key: "rsi", label: "RSI", title: "RSI(14) pane" },
  { key: "bollinger", label: "BB", title: "Bollinger bands (20, 2)", dailyOnly: true },
  { key: "sma", label: "SMA", title: "SMA 20 on price", dailyOnly: true },
  { key: "ema", label: "EMA", title: "EMA 49/50 and EMA 200 ribbon", dailyOnly: true },
  { key: "vwap", label: "VWAP", title: "Session VWAP and anchored VWAP", intradayOnly: true },
  { key: "atr", label: "ATR", title: "ATR% pane", dailyOnly: true },
  { key: "macd", label: "MACD", title: "MACD pane", dailyOnly: true },
  { key: "pivots", label: "PIVOT", title: "Floor pivots PP / R1 / R2 / S1 / S2 from the last completed daily bar", dailyOnly: true },
  { key: "sr", label: "S/R", title: "Latest unique swing high and low; tagged cluster when they sit on a pivot", dailyOnly: true },
];

function chip(active: boolean) {
  return active
    ? "border-[var(--accent-info)] text-[var(--accent-info)] bg-[var(--badge-bg)]"
    : "border-[var(--border)] text-[var(--text-muted)]";
}

export function ChartStudyBar({
  prefs,
  daily,
  markTool,
  markCount,
  onToggle,
  onPriceAction,
  onMarkTool,
  onClearMarks,
}: Props) {
  const priceOnly = isPriceAction(prefs);
  return (
    <div className="flex flex-wrap items-center gap-1 px-3 py-1.5 border-b border-[var(--border)] bg-[var(--card-bg)] shrink-0">
      <span className="mr-1 text-[10px] font-terminal tracking-widest text-[var(--text-muted)]">VIEW</span>
      <button
        type="button"
        aria-pressed={priceOnly}
        title="Price action only: candles and your drawings. Click again to restore the last indicator set."
        onClick={onPriceAction}
        className={`px-2 py-1 text-[10px] font-terminal rounded border ${
          priceOnly
            ? "border-[var(--accent-warning)] text-[var(--accent-warning)] bg-[var(--badge-bg)]"
            : "border-[var(--border)] text-[var(--text-muted)]"
        }`}
      >
        PA
      </button>
      <span className="mx-1 h-4 w-px bg-[var(--border)]" aria-hidden="true" />
      <span className="mr-1 text-[10px] font-terminal tracking-widest text-[var(--text-muted)]">STUDIES</span>
      {STUDIES.map((study) => {
        const disabled = Boolean((study.dailyOnly && !daily) || (study.intradayOnly && daily));
        return (
          <button
            key={study.key}
            type="button"
            aria-pressed={prefs[study.key]}
            disabled={disabled}
            title={
              disabled
                ? `${study.title} · ${study.intradayOnly ? "5-minute bars" : "daily bars"}`
                : study.title
            }
            onClick={() => onToggle(study.key)}
            className={`px-2 py-1 text-[10px] font-terminal rounded border disabled:opacity-40 ${chip(prefs[study.key] && !disabled)}`}
          >
            {study.label}
          </button>
        );
      })}
      <span className="mx-1 h-4 w-px bg-[var(--border)]" aria-hidden="true" />
      <button
        type="button"
        aria-pressed={markTool}
        title="Click the chart to draw a horizontal decision level for this symbol"
        onClick={onMarkTool}
        className={`px-2 py-1 text-[10px] font-terminal rounded border ${chip(markTool)}`}
      >
        MARK
      </button>
      <button
        type="button"
        title="Remove saved decision levels for this symbol"
        onClick={onClearMarks}
        disabled={markCount === 0}
        className="px-2 py-1 text-[10px] font-terminal rounded border border-[var(--border)] text-[var(--text-muted)] disabled:opacity-40"
      >
        CLEAR{markCount > 0 ? ` ${markCount}` : ""}
      </button>
    </div>
  );
}
