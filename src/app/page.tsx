"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ModulePanel } from "@/components/ui/ModulePanel";
import { MetricCard } from "@/components/ui/MetricCard";
import { PostureGauge } from "@/components/ui/PostureGauge";
import { EmptyState } from "@/components/ui/EmptyState";
import { PostureBreakdown, type PosturePillars } from "@/components/ui/PostureBreakdown";
import type { CrossAssetTile } from "@/components/dashboard/CrossAssetStrip";
import { MarketRotationTracker } from "@/components/dashboard/MarketRotationTracker";
import { BriefNews } from "@/components/dashboard/BriefNews";
import { TapeScoreboard, type ScoreboardName } from "@/components/dashboard/TapeScoreboard";
import { ChipLink, StatPill } from "@/components/ui/ChipLink";
import { chartTickerHref } from "@/components/charting-engine/modules";
import type { BriefNewsItem } from "@/lib/briefNews";

type DashData = {
  posture: number | null;
  postureLabel: string | null;
  briefText: string | null;
  posturePillars?: PosturePillars | null;
  breadth: {
    total: number;
    onList?: number;
    onListPct?: number;
    advancersPct?: number;
    downDay?: number;
    downDayPct?: number;
    onListDown?: number;
    onListDownPct?: number;
    greens: number;
    reds: number;
    pctGreen: number;
    pctRed: number;
  } | null;
  avgRank: number;
  bestSector: string | null;
  worstSector: string | null;
  asOfDate: string | null;
  pricesAsOf?: string | null;
  postureAsOf?: string | null;
  postureBriefAsOf?: string | null;
  postureBriefStale?: boolean;
  regionBreadth: Record<string, number>;
  crossAsset: CrossAssetTile[];
  scoreboard: ScoreboardName[];
  rotation: {
    regime: string | null;
    headline: string | null;
    leading: number;
    sectors: { name: string; rs4w: number | null; impulse: number | null; label: string | null; nNames: number }[];
  };
  watchlistMovers: { symbol: string; rank: number; dayPct: number | null; orbisScore: number | null }[];
  fundCount: number;
  highFScore: number;
  highComposite: number;
  avgComposite: number;
  earningsBeats: number;
  earningsMisses: number;
  earningsUpcoming: number;
  newsCount: number;
  skewNames: number;
  skewAtm: number | null;
  skewWeekend: string | null;
  orbGappers: number;
  orbBreakouts: number;
  analysisBuys: number;
  analysisSells: number;
  quantNames: number;
  quantSharpe: number | null;
  biasLongs: number;
  biasShorts: number;
  cashTema: number;
  cashCarver: number;
  triangleSetups: number;
  triangleBreakouts: number;
  rotateRegime: string | null;
  rotateLeading: number;
  signalsSuppressed: boolean;
  degraded: boolean;
  marketBrief: string | null;
  briefSource: "pipeline" | "tape" | "mixed" | null;
  news: BriefNewsItem[];
  newsSource: "desk" | "yahoo" | "mixed" | "none" | null;
  capital: {
    gross: number;
    net: number;
    overlap: string[];
    sleeves: { sleeve: string; gross: number; net: number; asOf: string | null; names: number }[];
  } | null;
};

function usd0(n: number): string {
  const sign = n < 0 ? "-" : "";
  return `${sign}$${Math.abs(Math.round(n)).toLocaleString("en-US")}`;
}

function CapitalStrip({
  capital,
  loading,
}: {
  capital: DashData["capital"];
  loading: boolean;
}) {
  const open = (capital?.sleeves ?? []).filter((s) => s.names > 0);
  return (
    <div className="glass-panel px-5 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="text-[10px] font-terminal tracking-widest text-[var(--text-muted)]">
          PAPER CAPITAL · FOUR SLEEVES
        </div>
        <div className="text-xs font-terminal">
          <span className="text-[var(--text-muted)]">GROSS </span>
          <span className="font-bold">{loading || !capital ? "—" : usd0(capital.gross)}</span>
          <span className="text-[var(--text-muted)]"> · NET </span>
          <span className="font-bold">{loading || !capital ? "—" : usd0(capital.net)}</span>
          <span className="text-[var(--text-muted)]"> · OVERLAP </span>
          <span className="font-bold">{loading || !capital ? "—" : capital.overlap.length}</span>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[10px] font-terminal text-[var(--text-secondary)]">
        {(capital?.sleeves ?? []).map((sleeve) => (
          <span key={sleeve.sleeve}>
            {sleeve.sleeve} {sleeve.names} · {usd0(sleeve.net)} · {sleeve.asOf ?? "no run"}
          </span>
        ))}
      </div>
      {capital && capital.overlap.length > 0 && (
        <div className="mt-1 text-[10px] font-terminal text-[var(--text-muted)]">
          Held in more than one sleeve: {capital.overlap.slice(0, 12).join(", ")}
          {capital.overlap.length > 12 ? ` +${capital.overlap.length - 12}` : ""}
        </div>
      )}
      {!loading && capital && open.length === 0 && (
        <div className="mt-1 text-[10px] font-terminal text-[var(--text-muted)]">
          No open paper notional. Each sleeve still assumes its own $100k if a later run fills it.
        </div>
      )}
    </div>
  );
}

export default function Home() {
  const [d, setD] = useState<DashData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    fetch("/api/dashboard")
      .then((r) => r.json())
      .then((dash) => {
        if (dash?.error) {
          setError(true);
          return;
        }
        const f = dash.fundamentals ?? {};
        const desks = dash.desks ?? {};
        setD({
          posture: dash.posture ?? null,
          postureLabel: dash.postureLabel ?? null,
          briefText: dash.briefText ?? null,
          posturePillars: dash.posturePillars ?? null,
          breadth: dash.breadth ?? null,
          avgRank: dash.avgRank ?? 0,
          bestSector: dash.bestSector ?? null,
          worstSector: dash.worstSector ?? null,
          asOfDate: dash.asOfDate ?? null,
          pricesAsOf: dash.pricesAsOf ?? null,
          postureAsOf: dash.postureAsOf ?? dash.asOfDate ?? null,
          postureBriefAsOf: dash.postureBriefAsOf ?? null,
          postureBriefStale: !!dash.postureBriefStale,
          regionBreadth: dash.regionBreadth ?? {},
          crossAsset: dash.crossAsset ?? [],
          scoreboard: dash.scoreboard ?? [],
          rotation: dash.rotation ?? { regime: null, headline: null, leading: 0, sectors: [] },
          watchlistMovers: dash.watchlistMovers ?? [],
          fundCount: f.count ?? 0,
          highFScore: f.highFScore ?? 0,
          highComposite: f.highComposite ?? 0,
          avgComposite: f.avgComposite ?? 0,
          earningsBeats: desks.earningsBeats ?? 0,
          earningsMisses: desks.earningsMisses ?? 0,
          earningsUpcoming: desks.earningsUpcoming ?? 0,
          newsCount: desks.newsCount ?? 0,
          skewNames: desks.skewNames ?? 0,
          skewAtm: desks.skewAtm ?? null,
          skewWeekend: desks.skewWeekend ?? null,
          orbGappers: desks.orbGappers ?? 0,
          orbBreakouts: desks.orbBreakouts ?? 0,
          analysisBuys: desks.analysisBuys ?? 0,
          analysisSells: desks.analysisSells ?? 0,
          quantNames: desks.quantNames ?? 0,
          quantSharpe: desks.quantSharpe ?? null,
          biasLongs: desks.biasLongs ?? 0,
          biasShorts: desks.biasShorts ?? 0,
          cashTema: desks.cashTema ?? 0,
          cashCarver: desks.cashCarver ?? 0,
          triangleSetups: desks.triangleSetups ?? 0,
          triangleBreakouts: desks.triangleBreakouts ?? 0,
          rotateRegime: dash.rotation?.regime ?? null,
          rotateLeading: dash.rotation?.leading ?? 0,
          signalsSuppressed: !!dash.signalsSuppressed,
          degraded: !!dash.degraded,
          marketBrief: dash.intelligence?.marketBrief || dash.briefText || null,
          briefSource: dash.intelligence?.briefSource ?? null,
          news: dash.intelligence?.news ?? [],
          newsSource: dash.intelligence?.newsSource ?? null,
          capital: dash.capital ?? null,
        });
      })
      .catch(() => setError(true))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!d) return;
    Promise.all([
      fetch("/api/earnings-news?days=30").then((r) => r.json()).catch(() => null),
      fetch("/api/skew").then((r) => r.json()).catch(() => null),
      fetch("/api/orb").then((r) => r.json()).catch(() => null),
      fetch("/api/analysis").then((r) => r.json()).catch(() => null),
      fetch("/api/quantropy").then((r) => r.json()).catch(() => null),
      fetch("/api/bias").then((r) => r.json()).catch(() => null),
      fetch("/api/cash").then((r) => r.json()).catch(() => null),
    ]).then(([earnings, skew, orb, analysis, quant, bias, cash]) => {
      setD((prev) =>
        prev
          ? {
              ...prev,
              earningsBeats: earnings?.summary?.beats ?? prev.earningsBeats,
              earningsMisses: earnings?.summary?.misses ?? prev.earningsMisses,
              earningsUpcoming: earnings?.summary?.upcoming ?? prev.earningsUpcoming,
              newsCount: earnings?.summary?.totalNews ?? prev.newsCount,
              skewNames: skew?.summary?.names ?? prev.skewNames,
              skewAtm: skew?.summary?.avgAtmIv ?? prev.skewAtm,
              skewWeekend: skew?.summary?.weekendRichest ?? prev.skewWeekend,
              orbGappers: orb?.summary?.names ?? prev.orbGappers,
              orbBreakouts: orb?.summary?.breakouts ?? prev.orbBreakouts,
              analysisBuys: analysis?.summary?.buys ?? prev.analysisBuys,
              analysisSells: analysis?.summary?.sells ?? prev.analysisSells,
              quantNames: quant?.summary?.names ?? prev.quantNames,
              quantSharpe: quant?.summary?.equalSharpe ?? prev.quantSharpe,
              biasLongs: bias?.summary?.longs ?? prev.biasLongs,
              biasShorts: bias?.summary?.shorts ?? prev.biasShorts,
              cashTema: cash?.summary?.temaSlots ?? prev.cashTema,
              cashCarver: cash?.summary?.carverSlots ?? prev.cashCarver,
            }
          : prev
      );
    });
  }, [d?.asOfDate]);

  const postureColor =
    (d?.posture ?? 50) >= 55
      ? "var(--accent-bull)"
      : (d?.posture ?? 50) <= 45
        ? "var(--accent-bear)"
        : "var(--accent-info)";

  const regions = Object.entries(d?.regionBreadth ?? {});

  return (
    <div className="py-6 space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3 px-1">
        <div>
          <p className="section-label">Iskrel Equity</p>
          <h1 className="font-display text-xl font-semibold tracking-tight text-[var(--text-primary)]">
            Financial intelligence
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Brief news, then the market brief, then the desk summary
          </p>
        </div>
        <div className="text-right font-terminal text-[10px] text-[var(--text-muted)] tracking-wider">
          <div>AS OF {d?.postureAsOf ?? d?.asOfDate ?? "—"} EOD</div>
          {d?.postureBriefStale && (
            <div className="mt-0.5 font-bold" style={{ color: "var(--accent-warn, #c9a227)" }}>
              POSTURE LIVE · BRIEF {d?.postureBriefAsOf ?? "STALE"}
            </div>
          )}
          {d?.signalsSuppressed && (
            <div className="mt-0.5 font-bold" style={{ color: "var(--accent-bear)" }}>BUY/SELL SIGNALS OFF</div>
          )}
          <div className="mt-0.5">PRESS ⌘K TO JUMP</div>
        </div>
      </div>

      <BriefNews items={d?.news ?? []} source={d?.newsSource ?? null} loading={loading} />

      {error && !d && (
        <EmptyState
          title="Could not load cockpit data"
          detail="The desk and the public tape both failed. Check Supabase credentials and try again."
        />
      )}

      <section className="space-y-4">
        <div className="px-1">
          <p className="section-label">Market brief</p>
          {d?.degraded && (
            <p className="mt-1 text-[11px] text-[var(--text-muted)]">
              Desk offline. Index prices and headlines below are the public tape.
            </p>
          )}
        </div>

      {/* Gauge, brief, and pulse */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        <ModulePanel
          title="EQUITY WEATHER"
          badge="OVERVIEW"
          accent="var(--module-1)"
          source="EOD"
          className="lg:col-span-3"
        >
          {loading ? (
            <div className="h-36 animate-pulse bg-[var(--surface-alt)] rounded" />
          ) : (
            <>
              <PostureGauge value={d?.posture ?? null} label={d?.postureLabel} />
              {d?.postureBriefStale ? (
                <p className="mt-1 text-center text-[10px] font-terminal text-[var(--accent-warn,#c9a227)]">
                  Live from tape · brief as of {d?.postureBriefAsOf ?? "—"}
                </p>
              ) : (
                <p className="mt-1 text-center text-[10px] font-terminal text-[var(--text-muted)]">
                  Breadth as of {d?.postureAsOf ?? d?.asOfDate ?? "—"}
                </p>
              )}
              <PostureBreakdown pillars={d?.posturePillars} />
            </>
          )}
        </ModulePanel>

        <ModulePanel
          title="Market brief"
          badge="SESSION"
          accent="var(--module-3)"
          source={
            d?.briefSource === "mixed"
              ? "PIPELINE · TAPE"
              : d?.briefSource === "tape"
                ? "LIVE TAPE"
                : d?.briefSource === "pipeline"
                  ? "PIPELINE"
                  : "RULE-BASED"
          }
          className="lg:col-span-5"
        >
          {loading ? (
            <div className="space-y-2">
              <div className="h-3 bg-[var(--surface-alt)] rounded animate-pulse" />
              <div className="h-3 bg-[var(--surface-alt)] rounded animate-pulse w-5/6" />
              <div className="h-3 bg-[var(--surface-alt)] rounded animate-pulse w-4/6" />
            </div>
          ) : (
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed font-terminal">
              {d?.marketBrief ||
                "No brief yet. The nightly desk writes the posture line, and the index tape adds the session move when QQQ, IWM, and SPY have a close."}
            </p>
          )}
          <div className="mt-4 grid grid-cols-2 gap-2">
            <div className="text-[10px] font-terminal">
              <span className="text-[var(--text-muted)]">BEST </span>
              <span style={{ color: "var(--accent-bull)" }}>{d?.bestSector ?? "—"}</span>
            </div>
            <div className="text-[10px] font-terminal">
              <span className="text-[var(--text-muted)]">WORST </span>
              <span style={{ color: "var(--accent-bear)" }}>{d?.worstSector ?? "—"}</span>
            </div>
          </div>
        </ModulePanel>

        <ModulePanel
          title="MARKET PULSE"
          badge="TAPE"
          accent="var(--module-2)"
          source="WATCHLIST · EOD"
          className="lg:col-span-4"
        >
          <div className="grid grid-cols-2 gap-2">
            <MetricCard
              label="ADVANCERS"
              value={
                d?.breadth?.advancersPct != null ? `${d.breadth.advancersPct}%` : "—"
              }
              sub={d?.breadth ? `${d.breadth.total} names · drives POSTURE` : undefined}
              color="var(--accent-bull)"
              bar={d?.breadth?.advancersPct}
              barColor="var(--accent-bull)"
            />
            <MetricCard
              label="ON LIST"
              value={
                d?.breadth?.onListPct != null
                  ? `${d.breadth.onListPct}%`
                  : d?.breadth
                    ? `${d.breadth.pctGreen}%`
                    : "—"
              }
              sub={
                d?.breadth
                  ? `${d.breadth.onList ?? d.breadth.greens} watchlist · +4% & 2× vol`
                  : undefined
              }
              color="var(--accent-info)"
              bar={d?.breadth?.onListPct ?? d?.breadth?.pctGreen}
              barColor="var(--accent-info)"
            />
            <MetricCard
              label="DECLINERS"
              value={
                d?.breadth?.downDayPct != null
                  ? `${d.breadth.downDayPct}%`
                  : d?.breadth
                    ? `${d.breadth.pctRed}%`
                    : "—"
              }
              sub={
                d?.breadth
                  ? `${d.breadth.downDay ?? d.breadth.reds} declining · ${d.breadth.onListDown ?? d.breadth.reds} watch down-day`
                  : undefined
              }
              color="var(--accent-bear)"
              bar={d?.breadth?.downDayPct ?? d?.breadth?.pctRed}
              barColor="var(--accent-bear)"
            />
            <MetricCard
              label="POSTURE"
              value={d?.posture ?? "—"}
              sub={d?.postureLabel ?? "composite posture"}
              color={postureColor}
              bar={typeof d?.posture === "number" ? d.posture : undefined}
              barColor={postureColor}
            />
          </div>
          {d?.breadth && d.breadth.advancersPct != null && (
            <div className="mt-3 h-2 rounded-full bg-[var(--gauge-track)] overflow-hidden flex">
              <div
                className="h-full"
                title="Advancers"
                style={{
                  width: `${d.breadth.advancersPct}%`,
                  background: "var(--accent-bull)",
                }}
              />
              <div
                className="h-full"
                style={{
                  width: `${Math.max(
                    0,
                    100 - d.breadth.advancersPct - (d.breadth.downDayPct ?? d.breadth.pctRed)
                  )}%`,
                  background: "var(--surface-alt)",
                }}
              />
              <div
                className="h-full"
                title="Down day"
                style={{
                  width: `${d.breadth.downDayPct ?? d.breadth.pctRed}%`,
                  background: "var(--accent-bear)",
                }}
              />
            </div>
          )}
        </ModulePanel>
      </div>

      {loading ? (
        <div className="desk-widget h-72 animate-pulse" />
      ) : (
        <div className="space-y-4">
          <MarketRotationTracker
            quotes={(d?.crossAsset ?? []).map((tile) => ({
              symbol: tile.symbol,
              label: tile.label,
              last: tile.last,
              dayPct: tile.dayPct,
              asOf: tile.asOf,
              source: tile.source,
            }))}
            sectors={d?.rotation?.sectors ?? []}
            asOf={d?.asOfDate}
            unavailable={error && !d}
          />
          <TapeScoreboard names={d?.scoreboard ?? []} unavailable={error && !d} />
        </div>
      )}

      <CapitalStrip capital={d?.capital ?? null} loading={loading} />

      {(d?.watchlistMovers?.length ?? 0) > 0 && (
        <ModulePanel title="WATCHLIST MOVERS" badge="HOT" accent="var(--module-1)" source="MODULE 1">
          <div className="flex flex-wrap gap-2">
            {d!.watchlistMovers.map((m) => (
              <ChipLink key={m.symbol} href={chartTickerHref(m.symbol, "screener-tos")}>
                <span className="font-bold">{m.symbol}</span>
                <span className="text-[var(--text-muted)]">I {m.orbisScore ?? "—"}</span>
                <span style={{ color: "var(--accent-bull)" }}>
                  {m.dayPct != null ? `+${m.dayPct.toFixed(1)}%` : ""}
                </span>
              </ChipLink>
            ))}
          </div>
        </ModulePanel>
      )}

      {/* Region / sector strip */}
      {(regions.length > 0 || d?.bestSector) && (
        <ModulePanel title="REGION & SECTOR PULSE" badge="MAP" accent="var(--module-4)" source="AGGREGATES">
          <div className="flex flex-wrap gap-2">
            {regions.length > 0
              ? regions.map(([region, val]) => (
                  <StatPill
                    key={region}
                    label={region.toUpperCase()}
                    value={typeof val === "number" ? val.toFixed(0) : val}
                    valueColor={
                      val >= 55
                        ? "var(--accent-bull)"
                        : val <= 45
                          ? "var(--accent-bear)"
                          : "var(--text-primary)"
                    }
                  />
                ))
              : (
                <>
                  <StatPill label="LEAD" value={d?.bestSector ?? "—"} valueColor="var(--accent-bull)" />
                  <StatPill label="LAG" value={d?.worstSector ?? "—"} valueColor="var(--accent-bear)" />
                </>
              )}
          </div>
        </ModulePanel>
      )}
      </section>

      <section className="space-y-3">
        <div className="px-1">
          <p className="section-label">Iskrel Equity modules</p>
          <p className="mt-1 text-[11px] text-[var(--text-muted)]">
            {loading
              ? "Desk counts load with the cockpit."
              : `Posture ${d?.posture ?? "—"} · Rotation ${d?.rotateRegime ?? "—"} · Earnings ${d?.earningsBeats ?? 0} beats / ${d?.earningsMisses ?? 0} misses · ORB ${d?.orbBreakouts ?? 0} breakouts · Bias ${d?.biasLongs ?? 0} long / ${d?.biasShorts ?? 0} short · Triangles ${d?.triangleSetups ?? 0}`}
          </p>
        </div>
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
        {([
          {
            href: "/diagnostics", title: "TREND DIAGNOSTIC", badge: "MACRO",
            subtitle: "Large caps through crypto on one trend scale", accent: "var(--accent-info)", source: "MACRO",
            metrics: [
              { label: "ASSETS", value: "9" },
              { label: "SCALE", value: "±20", color: "var(--accent-info)" },
              { label: "READ", value: "STATE" },
            ],
          },
          {
            href: "/portfolio", title: "PORTFOLIO STUDIO", badge: "STUDIO",
            subtitle: "Simple long-term book · Pro systematic quant", accent: "var(--module-1)", source: "PORTFOLIO",
            metrics: [
              { label: "SIMPLE", value: "HOLD", color: "var(--accent-bull)" },
              { label: "PRO", value: "QUANT", color: "var(--accent-info)" },
              { label: "NAMES", value: "24" },
            ],
          },
          {
            href: "/chart", title: "CHARTING ENGINE", badge: "MODULE 1",
            subtitle: "Watchlist, research and paper trades on one chart", accent: "var(--module-1)", source: "EOD",
            metrics: [
              { label: "POSTURE", value: d?.posture ?? "—", color: postureColor },
              { label: "ON LIST", value: d?.breadth ? d.breadth.greens : "—", color: "var(--accent-bull)" },
              { label: "BEST", value: d?.bestSector ?? "—" },
            ],
          },
          {
            href: "/fundamentals", title: "QUANT FUNDAMENTALS", badge: "MODULE 2",
            subtitle: "Multi-factor scores & F-Score", accent: "var(--module-2)", source: "FUNDAMENTALS",
            metrics: [
              { label: "STOCKS", value: loading ? "…" : d?.fundCount ?? 0 },
              { label: "COMP 70+", value: loading ? "…" : d?.highComposite ?? 0, color: "var(--accent-bull)" },
              { label: "F-SCORE 7+", value: loading ? "…" : d?.highFScore ?? 0, color: "var(--accent-bull)" },
            ],
          },
          {
            href: "/factors", title: "FACTOR INVESTING", badge: "MODULE 2A",
            subtitle: "Style sleeves, leaders & sector breadth", accent: "var(--module-2)", source: "FACTOR DESK",
            metrics: [
              { label: "AVG COMP", value: loading ? "…" : d?.avgComposite != null ? Math.round(d.avgComposite) : "—", color: "var(--accent-info)" },
              { label: "COMP 70+", value: loading ? "…" : d?.highComposite ?? 0, color: "var(--accent-bull)" },
              { label: "STYLES", value: "5" },
            ],
          },
          {
            href: "/loop", title: "LOOP TERMINAL", badge: "MODULE 4",
            subtitle: "Breakout portfolio harness", accent: "var(--module-1)", source: "PAPER BOOK",
            metrics: [
              { label: "POSTURE", value: d?.posture ?? "—", color: postureColor },
              {
                label: "ADVANCERS",
                value:
                  d?.breadth?.advancersPct != null
                    ? `${d.breadth.advancersPct}%`
                    : "—",
                color: "var(--accent-bull)",
              },
              { label: "BEST", value: d?.bestSector ?? "—" },
            ],
          },
          {
            href: "/earnings-news", title: "EARNINGS & NEWS", badge: "MODULE 5",
            subtitle: "Calendar + GDELT sentiment", accent: "var(--module-4)", source: "LSE · GDELT",
            metrics: [
              { label: "BEATS", value: loading ? "…" : d?.earningsBeats ?? 0, color: "var(--accent-bull)" },
              { label: "MISSES", value: loading ? "…" : d?.earningsMisses ?? 0, color: "var(--accent-bear)" },
              { label: "UPCOMING", value: loading ? "…" : d?.earningsUpcoming ?? 0, color: "var(--accent-info)" },
            ],
          },
          {
            href: "/skew", title: "SKEW MAP", badge: "MODULE 6",
            subtitle: "Listed IV surface", accent: "var(--module-2)", source: "OPTIONS",
            metrics: [
              { label: "NAMES", value: d?.skewNames ? String(d.skewNames) : "—" },
              { label: "AVG ATM", value: d?.skewAtm == null ? "—" : `${(d.skewAtm * 100).toFixed(0)}%`, color: "var(--accent-info)" },
              { label: "WKND", value: d?.skewWeekend ?? "—", color: "var(--accent-warning)" },
            ],
          },
          {
            href: "/chart?module=orb", title: "OPENING RANGE", badge: "MODULE 7",
            subtitle: "Gapper screen + OR breakout", accent: "var(--module-3)", source: "15M OR",
            metrics: [
              { label: "GAPPERS", value: d?.orbGappers ? String(d.orbGappers) : "—", color: "var(--accent-info)" },
              { label: "LONGS", value: String(d?.orbBreakouts ?? 0), color: "var(--accent-bull)" },
              { label: "OR", value: "15m" },
            ],
          },
          {
            href: "/chart?module=analysis", title: "STOCK ANALYSIS", badge: "MODULE 8",
            subtitle: "Tech + fundamental stack", accent: "var(--module-1)", source: "ANALYZE",
            metrics: [
              { label: "BUY", value: String(d?.analysisBuys ?? 0), color: "var(--accent-bull)" },
              { label: "SELL", value: String(d?.analysisSells ?? 0), color: "var(--accent-bear)" },
              { label: "STACK", value: "6" },
            ],
          },
          {
            href: "/quantropy", title: "QUANTROPY", badge: "MODULE 9",
            subtitle: "In-sample MPT · diagnostic only", accent: "var(--module-4)", source: "QUANT",
            metrics: [
              { label: "NAMES", value: d?.quantNames ? String(d.quantNames) : "—" },
              { label: "EW SH", value: d?.quantSharpe == null ? "—" : d.quantSharpe.toFixed(2), color: "var(--accent-info)" },
              { label: "SAMPLE", value: "IS", color: "var(--accent-warning)" },
            ],
          },
          {
            href: "/chart?module=bias", title: "DAILY BIAS", badge: "MODULE 10",
            subtitle: "Tape, levels, paper ideas", accent: "var(--module-2)", source: "BIAS",
            metrics: [
              { label: "LONG", value: String(d?.biasLongs ?? 0), color: "var(--accent-bull)" },
              { label: "SHORT", value: String(d?.biasShorts ?? 0), color: "var(--accent-bear)" },
              { label: "CHART", value: "TV", color: "var(--accent-info)" },
            ],
          },
          {
            href: "/triangle", title: "TRIANGLE BREAKOUT", badge: "MODULE 14",
            subtitle: "Ascending / descending · segment overlays", accent: "var(--module-3)", source: "PATTERNS",
            metrics: [
              { label: "SETUPS", value: loading ? "…" : String(d?.triangleSetups ?? 0), color: "var(--accent-info)" },
              { label: "BREAK", value: loading ? "…" : String(d?.triangleBreakouts ?? 0), color: "var(--accent-bull)" },
              { label: "DESK", value: "TRI", color: "var(--accent-warning)" },
            ],
          },
          {
            href: "/class", title: "CLASS ROTATION", badge: "MODULE 15",
            subtitle: "Trend diagnostic · equal slots", accent: "var(--accent-info)", source: "CLASS",
            metrics: [
              { label: "CLASSES", value: "6" },
              { label: "SLOT", value: "EQUAL", color: "var(--accent-info)" },
              { label: "VENUE", value: "PAPER", color: "var(--accent-bull)" },
            ],
          },
          {
            href: "/cash", title: "TEMA + CARVER CASH", badge: "MODULE 11",
            subtitle: "Cash-sized TEMA & Carver", accent: "var(--module-3)", source: "CASH",
            metrics: [
              { label: "TEMA", value: String(d?.cashTema ?? 0), color: "var(--accent-info)" },
              { label: "CARVER", value: String(d?.cashCarver ?? 0), color: "var(--accent-warning)" },
              { label: "VENUE", value: "CASH", color: "var(--accent-bull)" },
            ],
          },
          {
            href: "/rotate", title: "BETA ROTATION", badge: "MODULE 12",
            subtitle: "Macro → sector → Carver DCA", accent: "var(--module-4)", source: "ROTATE",
            metrics: [
              { label: "REGIME", value: d?.rotateRegime ?? "—", color: d?.rotateRegime === "RISK-ON" ? "var(--accent-bull)" : d?.rotateRegime === "RISK-OFF" ? "var(--accent-bear)" : "var(--accent-warning)" },
              { label: "LEADING", value: String(d?.rotateLeading ?? 0), color: "var(--accent-bull)" },
              { label: "TAPE", value: "Carver", color: "var(--accent-info)" },
            ],
          },
          {
            href: "/health", title: "HEALTH SECTOR", badge: "MODULE 13",
            subtitle: "Health Care fundamentals desk", accent: "var(--module-1)", source: "FUNDAMENTALS",
            metrics: [
              { label: "DESK", value: "ON", color: "var(--accent-info)" },
              { label: "NEWS", value: loading ? "…" : d?.newsCount ?? 0 },
              { label: "EOD", value: d?.asOfDate ?? "—" },
            ],
          },
        ] as const).map((m) => (
          <Link key={m.badge} href={m.href} className="block group module-desk-card">
            <ModulePanel
              title={m.title}
              badge={m.badge}
              subtitle={m.subtitle}
              accent={m.accent}
              source={m.source}
              className="h-full"
            >
              <div className="grid grid-cols-3 gap-2">
                {m.metrics.map((metric) => (
                  <MetricCard
                    key={metric.label}
                    label={metric.label}
                    value={metric.value}
                    color={"color" in metric ? metric.color : undefined}
                  />
                ))}
              </div>
            </ModulePanel>
          </Link>
        ))}
      </div>
      </section>
    </div>
  );
}
