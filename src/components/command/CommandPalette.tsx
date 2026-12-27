"use client";

import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { chartTickerHref, modules } from "@/components/charting-engine/modules";
import { useRouter } from "next/navigation";
import { addFocusSymbol, deskEma200Href, getFocusSymbols } from "@/lib/focusUniverse";

type PaletteItem = {
  id: string;
  label: string;
  hint: string;
  href?: string;
  run?: () => void;
  group: string;
};

const STATIC_ITEMS: PaletteItem[] = [
  { id: "home", label: "Home Cockpit", hint: "HOME", href: "/", group: "Navigate" },
  { id: "diagnostics", label: "Trend diagnostic on macro", hint: "TREND", href: "/diagnostics", group: "Navigate" },
  { id: "portfolio", label: "Portfolio Studio", hint: "BOOK", href: "/portfolio", group: "Navigate" },
  { id: "watchlist-edit", label: "Edit my watchlist", hint: "DESK", href: "/?desk=edit", group: "Navigate" },
  ...modules.map(({ id, label }) => ({
    id: `chart-${id}`, label: `Charting Engine · ${label}`, hint: "CHART", href: `/chart?module=${id}`, group: "Navigate",
  })),
  { id: "ema200", label: "EMA200", hint: "EMA", href: "/ema200", group: "Navigate" },
  { id: "triangle", label: "Triangle Breakout", hint: "TRI", href: "/triangle", group: "Navigate" },
  { id: "fundamentals", label: "Fundamentals", hint: "FA", href: "/fundamentals", group: "Navigate" },
  { id: "compounders", label: "Compounders", hint: "QVM", href: "/compounders", group: "Navigate" },
  { id: "factors", label: "Factor Investing", hint: "FACT", href: "/factors", group: "Navigate" },
  { id: "fund-screener", label: "Fundamental Screener", hint: "FSCR", href: "/fundamentals/screener", group: "Navigate" },
  { id: "health", label: "Health Sector", hint: "HC", href: "/health", group: "Navigate" },
  { id: "earnings", label: "Earnings & News", hint: "ERN", href: "/earnings-news", group: "Navigate" },
  { id: "loop-terminal", label: "Loop · paper terminal", hint: "LOOP", href: "/loop", group: "Navigate" },
  { id: "skew", label: "SKEW map", hint: "SKEW", href: "/skew", group: "Navigate" },
  { id: "cash", label: "Cash book", hint: "CASH", href: "/cash", group: "Navigate" },
  { id: "class", label: "Class rotation", hint: "CLASS", href: "/class", group: "Navigate" },
  { id: "rotate", label: "Rotation desk", hint: "ROT", href: "/rotate", group: "Navigate" },
  { id: "quantropy", label: "Quantropy", hint: "QNT", href: "/quantropy", group: "Navigate" },
  { id: "status", label: "System status", hint: "SYS", href: "/status", group: "Navigate" },
  { id: "trend-band", label: "Trend band pullback", hint: "TB", href: "/trend-band", group: "Navigate" },
  { id: "strategy-920", label: "9/20 EMA scanner", hint: "920", href: "/strategy-920", group: "Navigate" },
];

type SearchHit = { symbol: string; name: string };

function recentTickers(): string[] {
  try {
    const raw = localStorage.getItem("orbis-equity-recent-tickers");
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 8) : [];
  } catch {
    return [];
  }
}

export function recordRecentTicker(ticker: string) {
  try {
    const t = ticker.toUpperCase();
    const prev = recentTickers().filter((x) => x !== t);
    localStorage.setItem(
      "orbis-equity-recent-tickers",
      JSON.stringify([t, ...prev].slice(0, 8))
    );
  } catch {
    /* ignore */
  }
}

export function CommandPalette() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const [recents, setRecents] = useState<string[]>([]);
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
      if (e.key === "Escape") setOpen(false);
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("orbis:open-palette", onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("orbis:open-palette", onOpen);
    };
  }, []);

  useEffect(() => {
    if (open) {
      setQuery("");
      setCursor(0);
      setRecents(recentTickers());
      setSearchHits([]);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  useEffect(() => {
    const trimmed = query.trim();
    const looksSearchable = trimmed.length >= 1 && /[a-zA-Z]/.test(trimmed);
    if (!looksSearchable) {
      setSearchHits([]);
      return;
    }
    const t = setTimeout(() => {
      fetch(`/api/symbols/search?q=${encodeURIComponent(trimmed)}&limit=8`)
        .then((r) => r.json())
        .then((body) => setSearchHits(body.hits ?? []))
        .catch(() => setSearchHits([]));
    }, 280);
    return () => clearTimeout(t);
  }, [query]);

  const items = useMemo(() => {
    const q = query.trim().toUpperCase();
    const tickerItems: PaletteItem[] = recents.map((t) => ({
      id: `t-${t}`,
      label: t,
      hint: "TICKER",
      href: chartTickerHref(t, "screener-tos"),
      group: "Recent",
    }));

    if (!q) return [...STATIC_ITEMS, ...tickerItems];

    const moduleHits = STATIC_ITEMS.filter(
      (i) =>
        i.label.toUpperCase().includes(q) ||
        i.hint.includes(q) ||
        (i.href ?? "").toUpperCase().includes(q)
    );
    const recentHits = tickerItems.filter((i) => i.label.includes(q));
    const looksLikeTicker = /^[A-Z0-9.\-]{1,12}$/.test(q);

    const symbolActions: PaletteItem[] = [];
    const symbolsToOffer = new Set<string>();
    for (const h of searchHits) {
      if (h.symbol) symbolsToOffer.add(h.symbol.toUpperCase());
    }
    if (looksLikeTicker) {
      const exactHit = searchHits.some((h) => h.symbol?.toUpperCase() === q);
      const recentHit = recentHits.some((i) => i.label === q);
      if (exactHit || recentHit) symbolsToOffer.add(q);
    }

    for (const sym of Array.from(symbolsToOffer)) {
      const onList = getFocusSymbols().includes(sym);
      symbolActions.push({
        id: `chart-${sym}`,
        label: `Charting Engine · ${sym}`,
        hint: "CHART",
        href: chartTickerHref(sym, "screener-tos"),
        group: "Symbol",
      });
      if (!onList) {
        symbolActions.push({
          id: `add-${sym}`,
          label: `Add ${sym} to my list`,
          hint: "DESK",
          run: () => addFocusSymbol(sym),
          group: "Symbol",
        });
      }
      const deskHref = deskEma200Href(
        onList ? getFocusSymbols() : [...getFocusSymbols(), sym].slice(0, 50)
      );
      symbolActions.push({
        id: `ema-${sym}`,
        label: `EMA200 desk scan · ${sym}`,
        hint: "EMA",
        href: deskHref,
        group: "Symbol",
      });
    }

    const direct: PaletteItem[] =
      looksLikeTicker && symbolActions.length === 0
        ? [
            {
              id: `go-${q}`,
              label: `Open ${q}`,
              hint: "GO",
              href: chartTickerHref(q, "screener-tos"),
              group: "Ticker",
            },
          ]
        : [];

    const merged = [...moduleHits, ...symbolActions, ...direct, ...recentHits];
    const seen = new Set<string>();
    return merged.filter((i) => {
      if (seen.has(i.id)) return false;
      seen.add(i.id);
      return true;
    });
  }, [query, recents, searchHits]);

  const go = useCallback(
    (item: PaletteItem) => {
      if (item.run) {
        item.run();
        setOpen(false);
        return;
      }
      if (item.href) {
        if (item.group === "Ticker" || item.group === "Recent" || item.group === "Symbol") {
          const t = item.href.split("/").pop()?.split("?")[0];
          if (t) recordRecentTicker(t);
        }
        setOpen(false);
        router.push(item.href);
      }
    },
    [router]
  );

  useEffect(() => {
    setCursor(0);
  }, [query, searchHits]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-start justify-center pt-[12vh] px-4"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
    >
      <button
        type="button"
        className="absolute inset-0 bg-black/60"
        aria-label="Close palette"
        onClick={() => setOpen(false)}
      />
      <div
        className="relative w-full max-w-lg rounded-lg border border-[var(--panel-border)] bg-[var(--panel-bg)] shadow-2xl overflow-hidden"
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setCursor((c) => Math.min(c + 1, items.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setCursor((c) => Math.max(c - 1, 0));
          } else if (e.key === "Enter" && items[cursor]) {
            e.preventDefault();
            go(items[cursor]);
          }
        }}
      >
        <div className="flex items-center gap-2 px-3 py-3 border-b border-[var(--panel-border)]">
          <span className="text-[10px] font-terminal text-[var(--text-muted)]">⌘K</span>
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to module or ticker…"
            className="flex-1 bg-transparent text-sm font-terminal outline-none text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
          />
        </div>
        <ul className="max-h-80 overflow-y-auto py-1">
          {items.length === 0 && (
            <li className="px-4 py-6 text-center text-xs text-[var(--text-muted)] font-terminal">
              No matches
            </li>
          )}
          {items.map((item, idx) => (
            <li key={item.id}>
              <button
                type="button"
                onMouseEnter={() => setCursor(idx)}
                onClick={() => go(item)}
                className={`w-full flex items-center justify-between px-4 py-2.5 text-left text-sm font-terminal ${
                  idx === cursor
                    ? "bg-[var(--surface-alt)] text-[var(--accent-info)]"
                    : "text-[var(--text-primary)]"
                }`}
              >
                <span>
                  <span className="text-[9px] text-[var(--text-muted)] mr-2">{item.group}</span>
                  {item.label}
                </span>
                <span className="text-[10px] text-[var(--text-muted)] tracking-wider">
                  {item.hint}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
