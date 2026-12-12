"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { chartModuleHref, modules, type ModuleId } from "./modules";

type Props = {
  activeId: ModuleId;
  symbols: string | null;
  onOpenMenu?: () => void;
};

export function MobileModuleNav({ activeId, symbols, onOpenMenu }: Props) {
  const activeRef = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    activeRef.current?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
  }, [activeId]);

  return (
    <nav className="lg:hidden space-y-2" aria-label="Chart modules">
      <div className="flex items-center justify-between gap-2 px-0.5">
        <span className="text-[10px] font-terminal uppercase tracking-[.15em] text-[var(--text-secondary)]">
          Scan · research · ORB · Loop
        </span>
        {onOpenMenu && (
          <button
            type="button"
            onClick={onOpenMenu}
            className="shrink-0 text-[11px] font-terminal text-[var(--accent-info)] py-1 px-2"
          >
            All modules
          </button>
        )}
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1 [scrollbar-width:thin]">
        {modules.map((item) => {
          const current = item.id === activeId;
          return (
            <Link
              key={item.id}
              ref={current ? activeRef : undefined}
              href={chartModuleHref(item.id, symbols)}
              aria-current={current ? "page" : undefined}
              title={item.label}
              className={`shrink-0 rounded-full border px-3 py-2 text-xs font-terminal whitespace-nowrap transition-colors min-h-10 flex items-center ${
                current
                  ? "border-[var(--accent-info)] bg-[color-mix(in_srgb,var(--accent-info)_14%,transparent)] text-[var(--accent-info)] font-semibold"
                  : "border-[var(--border)] bg-[var(--surface-alt)] text-[var(--text-secondary)]"
              }`}
            >
              {item.shortLabel}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}