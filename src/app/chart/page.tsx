"use client";

import Link from "next/link";
import { Fragment, useEffect, useRef } from "react";
import { useSearchParams } from "next/navigation";
import { MobileModuleNav } from "@/components/charting-engine/MobileModuleNav";
import { chartModuleHref, getModule, modules, type ModuleId } from "@/components/charting-engine/modules";
import { ScreenerSource } from "@/components/charting-engine/ScreenerSource";
import { ResearchSource } from "@/components/charting-engine/ResearchSource";
import { OrbSource } from "@/components/charting-engine/OrbSource";
import { LeaderSource } from "@/components/charting-engine/LeaderSource";
import { LoopSource } from "@/components/charting-engine/LoopSource";

function Source({ id }: { id: ModuleId }) {
  switch (id) {
    case "screener-tos":
    case "screener-tc2000":
      return <ScreenerSource isTos={id === "screener-tos"} />;
    case "leader-scan":
      return <LeaderSource />;
    case "analysis":
    case "bias":
      return <ResearchSource moduleId={id} />;
    case "orb":
      return <OrbSource />;
    default:
      return <LoopSource moduleId={id} />;
  }
}

export default function ChartPage() {
  const params = useSearchParams();
  const active = getModule(params.get("module"));
  const basket = params.get("symbols") ?? params.get("symbol");
  const drawer = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    drawer.current?.close();
  }, [active.id]);
  const links = modules.map(({ id, group, label, icon }, i) => (
    <Fragment key={id}>
      {modules[i - 1]?.group !== group && (
        <h2 className="px-3 pb-1 pt-5 text-[10px] font-terminal uppercase tracking-[.15em] text-[var(--text-secondary)]">{group}</h2>
      )}
      <Link
        href={chartModuleHref(id, basket)}
        aria-current={active.id === id ? "page" : undefined}
        onClick={() => { if (active.id === id) drawer.current?.close(); }}
        className={`flex items-center gap-3 rounded-lg px-3 py-3 text-sm transition-colors ${
          active.id === id
            ? "bg-[color-mix(in_srgb,var(--accent-info)_12%,transparent)] text-[var(--accent-info)] font-semibold"
            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-alt)]"
        }`}
      >
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d={icon} />
        </svg>
        {label}
      </Link>
    </Fragment>
  ));
  return (
    <div className="chart-terminal grid min-h-0 flex-1 items-stretch gap-3 pt-2 lg:h-[calc(100dvh-6.75rem)] lg:max-h-[calc(100dvh-6.75rem)] lg:grid-cols-[188px_minmax(0,1fr)] lg:gap-4">
      <aside className="hidden h-full min-h-0 overflow-y-auto border-r border-[var(--border)] pr-3 lg:block">
        <div className="pl-3 font-display font-semibold text-lg">Charting Engine</div>
        {links}
      </aside>
      <section className="flex h-full min-h-0 min-w-0 flex-col gap-2">
        <div className="flex shrink-0 items-center justify-between gap-2">
          <h1 className="font-display text-xl font-semibold tracking-tight sm:text-2xl">{active.label}</h1>
          <span className="hidden lg:inline text-xs text-[var(--text-secondary)]">Research &amp; paper trading only</span>
        </div>
        <MobileModuleNav
          activeId={active.id}
          symbols={basket}
          onOpenMenu={() => drawer.current?.showModal()}
        />
        <dialog ref={drawer} aria-label="Chart modules" className="m-0 h-dvh max-h-dvh w-72 overflow-y-auto bg-[var(--panel-bg)] p-4 text-[var(--text-primary)] backdrop:bg-black/60">
          <div className="flex justify-between items-center pl-3 font-display font-semibold">
            Charting Engine
            <button type="button" className="px-3 py-2" aria-label="Close modules" onClick={() => drawer.current?.close()}>✕</button>
          </div>
          {links}
        </dialog>
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <Source key={active.id} id={active.id} />
        </div>
      </section>
    </div>
  );
}
