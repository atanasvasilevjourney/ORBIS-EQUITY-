"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ThemeToggle } from "@/components/cards/ThemeToggle";
import { chartTickerHref } from "@/components/charting-engine/modules";

const NAV_PRIMARY = [
  { href: "/", label: "COCKPIT", title: "Market cockpit" },
  { href: "/diagnostics", label: "TREND", title: "Trend diagnostic on macro" },
  { href: "/portfolio", label: "PORTFOLIO", title: "Simple long-term book and Pro quant studio" },
  { href: "/chart", label: "CHART", title: "Charting Engine · scan, research and paper positions" },
  { href: "/loop", label: "LOOP", title: "Production paper book" },
  { href: "/rotate", label: "ROTATE", title: "Research sleeve" },
  { href: "/quantropy", label: "QUANT", title: "In-sample analytics" },
  { href: "/fundamentals", label: "FUNDAMENTALS", title: "Each input ranked on its own" },
  { href: "/compounders", label: "COMPOUND", title: "Find Great Stocks quality & valuation" },
];

const NAV_MORE = [
  { href: "/ema200", label: "EMA200", title: "Watchlist only" },
  { href: "/skew", label: "SKEW", title: "Research sleeve" },
  { href: "/triangle", label: "TRI", title: "Research sleeve" },
  { href: "/trend-band", label: "BAND", title: "Research — pb_ema band heuristic (not the 200 EMA watchlist)" },
  { href: "/strategy-920", label: "920", title: "9/20 EMA intraday pullback scanner" },
  { href: "/cash", label: "CASH", title: "Research sleeve" },
  { href: "/class", label: "CLASS", title: "Trend diagnostic class book" },
  { href: "/factors", label: "FACTORS", title: "Factor investing desk" },
  { href: "/fundamentals/screener", label: "FA SCR", title: "Factor screener" },
  { href: "/health", label: "HEALTH", title: "Health Care factor view" },
  { href: "/earnings-news", label: "EARNINGS", title: "Earnings and news" },
  { href: "/status", label: "STATUS", title: "Pipeline status" },
];

export function Nav() {
  const pathname = usePathname();
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => {
    setMoreOpen(false);
    setMobileOpen(false);
  }, [pathname]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const ticker = search.trim().toUpperCase();
    if (ticker) {
      router.push(chartTickerHref(ticker, "screener-tos"));
      setSearch("");
    }
  };

  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/");

  return (
    <nav
      className="sticky top-0 z-50 border-b border-[var(--border)] bg-[var(--panel-bg)] backdrop-blur-xl"
      style={{ boxShadow: "var(--shadow-panel)" }}
    >
      <div className="mx-auto max-w-[1600px] px-3 sm:px-5 flex items-center justify-between gap-4 py-2.5">
        <div className="flex items-center gap-4 min-w-0">
          <Link href="/" className="shrink-0 group">
            <span
              className="font-display text-lg font-semibold tracking-tight"
              style={{
                background: "var(--gradient-brand)",
                WebkitBackgroundClip: "text",
                WebkitTextFillColor: "transparent",
                backgroundClip: "text",
              }}
            >
              ISKREL
            </span>
            <span className="hidden sm:inline font-terminal text-[10px] text-[var(--text-muted)] ml-1.5 tracking-widest">
              EQUITY
            </span>
          </Link>
          <div className="hidden xl:flex items-center gap-0.5 min-w-0">
            <div className="flex items-center gap-0.5 overflow-x-auto max-w-[46rem]">
              {NAV_PRIMARY.map((l) => (
                <Link
                  key={l.href}
                  href={l.href}
                  title={l.title}
                  className="nav-link-pill"
                  data-active={isActive(l.href)}
                >
                  {l.label}
                </Link>
              ))}
            </div>
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => setMoreOpen((v) => !v)}
                className="nav-link-pill"
                data-active={NAV_MORE.some((m) => isActive(m.href))}
              >
                MORE ▾
              </button>
              {moreOpen && (
                <div
                  className="absolute left-0 top-full z-50 pt-1"
                  onMouseLeave={() => setMoreOpen(false)}
                >
                  <div className="py-2 px-1 min-w-[11rem] glass-panel grid gap-0.5">
                    {NAV_MORE.map((l) => (
                      <Link
                        key={l.href}
                        href={l.href}
                        title={l.title}
                        className="nav-link-pill block text-left"
                        data-active={isActive(l.href)}
                      >
                        {l.label}
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event("orbis:open-palette"))}
            className="hidden sm:flex items-center gap-2 px-2.5 py-1.5 text-[10px] font-terminal rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:border-[var(--accent-info)] transition-colors"
          >
            <span>⌘K</span>
          </button>
          <form onSubmit={handleSearch} className="hidden sm:flex">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Ticker"
              className="nav-search-input w-20 sm:w-28 rounded-l-full"
            />
            <button
              type="submit"
              className="px-3 py-1.5 text-xs font-terminal rounded-r-full border border-l-0 border-[var(--border)] bg-[var(--surface-alt)] text-[var(--text-muted)] hover:text-[var(--accent-info)]"
            >
              →
            </button>
          </form>
          <ThemeToggle />
          <button
            type="button"
            onClick={() => setMobileOpen(!mobileOpen)}
            className="xl:hidden text-[var(--text-secondary)] hover:text-[var(--text-primary)] p-1.5 rounded-full border border-[var(--border)]"
            aria-label="Menu"
          >
            <svg width="18" height="18" viewBox="0 0 20 20" fill="currentColor">
              {mobileOpen ? (
                <path d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" />
              ) : (
                <path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" />
              )}
            </svg>
          </button>
        </div>
      </div>
      {mobileOpen && (
        <div className="xl:hidden border-t border-[var(--border)] px-3 py-3 space-y-1 bg-[var(--surface-alt)]">
          <form onSubmit={handleSearch} className="flex mb-3">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ticker..."
              className="nav-search-input flex-1 rounded-l-full"
            />
            <button type="submit" className="px-4 py-2 text-xs font-terminal rounded-r-full border border-l-0 border-[var(--border)] bg-[var(--surface-alt)]">
              GO
            </button>
          </form>
          {[...NAV_PRIMARY, ...NAV_MORE].map((l) => (
            <Link
              key={l.href}
              href={l.href}
              title={l.title}
              className="nav-link-pill block"
              data-active={isActive(l.href)}
            >
              {l.label}
            </Link>
          ))}
        </div>
      )}
    </nav>
  );
}
