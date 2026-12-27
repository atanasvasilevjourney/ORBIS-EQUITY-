"use client";

type Bar = { year?: string; value?: number | null };

export function MiniBarHistory({ bars, fmt = "pct" }: { bars: Bar[] | null | undefined; fmt?: "pct" | "cap" }) {
  if (!bars?.length) {
    return <span className="text-[var(--text-muted)] text-[10px]">—</span>;
  }
  const vals = bars.map((b) => b.value).filter((v): v is number => v != null && Number.isFinite(v));
  if (!vals.length) return <span className="text-[var(--text-muted)] text-[10px]">N/A</span>;
  const max = Math.max(...vals.map(Math.abs), 1e-9);
  return (
    <div className="flex items-end gap-px h-6 min-w-[72px]" title={bars.map((b) => `${b.year}:${b.value}`).join(" ")}>
      {bars.map((b, i) => {
        const v = b.value;
        const h = v == null ? 2 : Math.max(2, Math.round((Math.abs(v) / max) * 22));
        const color = v != null && v < 0 ? "var(--accent-bear)" : "var(--accent-bull)";
        return (
          <span
            key={`${b.year}-${i}`}
            className="w-1.5 rounded-sm"
            style={{ height: h, background: v == null ? "var(--border)" : color, opacity: v == null ? 0.4 : 0.9 }}
          />
        );
      })}
    </div>
  );
}