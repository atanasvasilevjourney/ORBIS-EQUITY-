"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";

export type DeskLayoutMode = "split" | "chart" | "list";

type Props = {
  mode: DeskLayoutMode;
  onModeChange: (mode: DeskLayoutMode) => void;
  listTitle?: string;
  chartTitle?: string;
  list: React.ReactNode;
  chart: React.ReactNode;
  compact?: boolean;
  toolbarExtra?: React.ReactNode;
  /** Height of the split workspace (list + chart scroll inside). */
  workspaceMinHeight?: number;
  /** Stretch to the parent instead of a dvh clamp (charting engine terminal). */
  fillParent?: boolean;
  /** thinkorswim-style layout button labels */
  variant?: "default" | "tos";
};

function ModeButton({
  active,
  label,
  title,
  onClick,
}: {
  active: boolean;
  label: string;
  title: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      title={title}
      onClick={onClick}
      className={`px-3 py-2 text-[11px] font-terminal rounded-md border transition-colors ${
        active
          ? "border-[var(--accent-info)] text-[var(--accent-info)] bg-[var(--badge-bg)]"
          : "border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
      }`}
    >
      {label}
    </button>
  );
}

export function DeskSplitLayout({
  mode,
  onModeChange,
  listTitle = "WATCHLIST",
  chartTitle = "CHART",
  list,
  chart,
  compact = false,
  toolbarExtra,
  workspaceMinHeight = 560,
  fillParent = false,
  variant = "default",
}: Props) {
  const splitLabel = variant === "tos" ? "FLEX" : "SPLIT";
  const listLabel = variant === "tos" ? "LIST" : "LIST";
  const chartLabel = variant === "tos" ? "CHARTS" : "CHART";
  const splitTitle = variant === "tos" ? "MarketWatch + Charts" : "List and chart";
  useEffect(() => {
    if (mode !== "chart") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onModeChange("split");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode, onModeChange]);

  const toolbar = (
    <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-[var(--border)] bg-[var(--panel-header)]">
      <span className="hidden sm:block text-[10px] font-terminal text-[var(--text-secondary)] tracking-widest mr-2">LAYOUT</span>
      {!compact && <ModeButton
        active={mode === "split"}
        label={splitLabel}
        title={splitTitle}
        onClick={() => onModeChange("split")}
      />}
      <ModeButton
        active={mode === "list"}
        label={listLabel}
        title="Show list"
        onClick={() => onModeChange("list")}
      />
      <ModeButton
        active={mode === "chart"}
        label={compact ? "FULL" : chartLabel}
        title={compact ? "Full-screen chart (LIST to exit)" : "Full-screen chart (Esc to exit)"}
        onClick={() => onModeChange("chart")}
      />
      {toolbarExtra}
      {mode === "chart" && !compact && (
        <span className="text-[10px] text-[var(--text-muted)] ml-auto">
          Esc · {variant === "tos" ? "FLEX" : "SPLIT"} to restore
        </span>
      )}
    </div>
  );

  if (mode === "chart") {
    const mobileImmersive = compact;
    const overlay = (
      <div
        className={
          mobileImmersive
            ? "fixed inset-0 z-[90] flex h-dvh w-screen flex-col bg-[var(--surface)]"
            : "fixed inset-0 z-[80] flex h-dvh w-screen flex-col bg-[var(--surface)]"
        }
      >
        {toolbar}
        <div
          className={`flex min-h-0 flex-1 flex-col ${
            mobileImmersive ? "p-1 pb-[max(0.25rem,env(safe-area-inset-bottom))]" : "p-0"
          }`}
        >
          <div className="flex min-h-0 flex-1 flex-col">{chart}</div>
        </div>
        {mobileImmersive && (
          <p className="pointer-events-none shrink-0 px-3 py-1 text-center text-[10px] font-terminal text-[var(--text-muted)]">
            Pinch to zoom · drag to pan · LIST to return
          </p>
        )}
      </div>
    );
    return typeof document === "undefined" ? overlay : createPortal(overlay, document.body);
  }

  if (mode === "list") {
    return (
      <div className="rounded-xl overflow-hidden border border-[var(--border)] bg-[var(--card-bg)] flex flex-col" style={{ maxHeight: "75dvh" }}>
        {toolbar}
        <div className="px-3 py-1 text-[10px] font-terminal text-[var(--text-muted)] tracking-widest border-b border-[var(--border)]">
          {listTitle}
        </div>
        <div className="flex-1 min-h-0 overflow-auto">{list}</div>
      </div>
    );
  }

  return (
    <div
      className={`rounded-xl overflow-hidden border border-[var(--border)] bg-[var(--card-bg)] flex flex-col min-h-0 ${
        fillParent ? "h-full min-h-0 flex-1" : ""
      }`}
      style={
        fillParent
          ? undefined
          : { height: `clamp(${workspaceMinHeight}px, calc(100dvh - 12rem), calc(100dvh - 8.5rem))` }
      }
    >
      {toolbar}
      <div
        className="flex-1 min-h-0 grid grid-cols-[minmax(286px,32%)_minmax(0,1fr)]"
      >
        <div className="flex flex-col min-h-0 min-w-0 border-r border-[var(--border)]">
          <div className="px-3 py-1 text-[10px] font-terminal text-[var(--text-muted)] tracking-widest border-b border-[var(--border)] bg-[var(--surface-alt)] shrink-0">
            {listTitle}
          </div>
          <div className="flex-1 min-h-0 overflow-auto">{list}</div>
        </div>
        <div className="flex flex-col min-h-0 min-w-0">
          <div className="px-3 py-1 text-[10px] font-terminal text-[var(--text-muted)] tracking-widest border-b border-[var(--border)] bg-[var(--surface-alt)] shrink-0 flex items-center justify-between gap-2">
            <span>{chartTitle}</span>
            <button
              type="button"
              title="Full-screen chart"
              onClick={() => onModeChange("chart")}
              className="px-2 py-0.5 text-[10px] font-terminal rounded border border-[var(--border)] text-[var(--text-muted)] hover:border-[var(--accent-info)] hover:text-[var(--accent-info)]"
            >
              ⛶ FULL
            </button>
          </div>
          <div className="flex-1 min-h-0">{chart}</div>
        </div>
      </div>
    </div>
  );
}
