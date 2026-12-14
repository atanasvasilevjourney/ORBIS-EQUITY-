"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import Link from "next/link";
import { BiasChip } from "@/components/scoreboard/BiasChip";
import { AgreementDots } from "@/components/scoreboard/AgreementDots";
import {
  TradingChart,
  type Candle,
  type ChartLevel,
  type SwingEmaLines,
} from "@/components/chart/TradingChart";
import { recordRecentTicker } from "@/components/command/CommandPalette";
import { chartTickerHref } from "@/components/charting-engine/modules";
import { formatMarketCap } from "@/lib/marketCap";
import { sessionMove } from "@/lib/rotationDesk";

type TickerData = {
  radar: any;
  fundamentals: any;
  universe: any;
  offIndexDesk?: boolean;
  earnings: any[];
  insiderTrades: any[];
};

type FinancialHistory = {
  income: any[];
  balance: any[];
  cashflow: any[];
  metrics: any[];
  growth?: any[];
  analysis?: any;
};

function formatVal(v: number | null | undefined, suffix = ""): string {
  if (v == null) return "—";
  return v.toLocaleString(undefined, { maximumFractionDigits: 2 }) + suffix;
}

const F_SCORE_LABELS: Record<string, string> = {
  roa_positive: "ROA > 0",
  cfo_positive: "CFO > 0",
  delta_roa: "Δ ROA up",
  accruals_quality: "CFO > NI",
  delta_ltd: "Δ LTD down",
  delta_current_ratio: "Δ Current ratio up",
  no_dilution: "No share dilution",
  delta_gross_margin: "Δ Gross margin up",
  delta_asset_turnover: "Δ Asset turnover up",
};

function verdictColor(v: string | null | undefined): string {
  if (!v) return "var(--text-muted)";
  if (v === "STRONG" || v === "ATTRACTIVE") return "var(--accent-bull)";
  if (v === "WEAK" || v === "DISTRESSED") return "var(--accent-bear)";
  if (v === "NEUTRAL") return "var(--accent-warning)";
  return "var(--text-muted)";
}

function FundamentalsGrid({ f }: { f: any }) {
  if (!f) return <p className="text-[var(--text-muted)] py-4">No fundamentals data</p>;

  const detail = f.f_score_detail?.components as Record<string, boolean> | undefined;
  const groups = [
    { title: "VALUATION", items: [
      ["P/E", f.pe_ratio], ["P/B", f.pb_ratio], ["P/S", f.ps_ratio],
      ["EV/EBITDA", f.ev_ebitda], ["P/FCF", f.p_fcf_ratio],
    ]},
    { title: "PROFITABILITY", items: [
      ["Gross Margin", f.gross_margin, "%"], ["Op Margin", f.operating_margin, "%"],
      ["Net Margin", f.net_margin, "%"], ["ROE", f.roe, "%"], ["ROA", f.roa, "%"],
    ]},
    { title: "GROWTH", items: [
      ["Rev 1Y", f.revenue_growth_1y, "%"], ["Rev 3Y", f.revenue_growth_3y, "%"],
      ["NI 1Y", f.net_income_growth_1y, "%"], ["EPS 1Y", f.eps_growth_1y, "%"],
    ]},
    { title: "FACTOR SCORES", items: [
      ["Composite", f.composite_factor_score], ["Value", f.value_score],
      ["Quality", f.quality_score], ["Growth", f.growth_score],
      ["Earn Quality", f.earnings_quality_score], ["Leverage", f.leverage_score],
    ]},
    { title: "SECTOR RANK", items: [
      ["Value %ile", f.sector_value_pctile], ["Quality %ile", f.sector_quality_pctile],
      ["F-Score", f.f_score], ["Accruals", f.accruals_ratio],
      ["Int Coverage", f.interest_coverage],
    ]},
  ];

  return (
    <div className="space-y-4">
      {(f.fundamental_verdict || f.fundamental_summary) && (
        <div className="rounded border border-[var(--border)] bg-[var(--card-bg)] p-4">
          <div className="flex flex-wrap items-center gap-3 mb-1">
            <span className="text-[10px] font-terminal text-[var(--text-muted)] tracking-widest">AUTO ANALYSIS</span>
            {f.fundamental_verdict && (
              <span
                className="text-sm font-terminal font-bold px-2 py-0.5 rounded bg-[var(--badge-bg)]"
                style={{ color: verdictColor(f.fundamental_verdict) }}
              >
                {f.fundamental_verdict}
              </span>
            )}
            {f.f_score != null && (
              <span className="text-xs font-terminal text-[var(--text-secondary)]">F{f.f_score}/9</span>
            )}
            {f.composite_factor_score != null && (
              <span className="text-xs font-terminal text-[var(--text-secondary)]">Comp {f.composite_factor_score}</span>
            )}
          </div>
          <p className="text-sm font-terminal text-[var(--text-primary)]">{f.fundamental_summary ?? "—"}</p>
          <p className="text-[11px] font-terminal text-[var(--text-muted)] mt-2">
            From financial statements + factor ranks. Not an earnings-beat alert — discretionary overlay for swing risk.
          </p>
        </div>
      )}

      {detail && (
        <div className="rounded border border-[var(--border)] bg-[var(--card-bg)] p-3">
          <div className="text-[10px] font-terminal text-[var(--text-muted)] tracking-widest mb-2">
            PIOTROSKI F-SCORE DETAIL ({f.f_score ?? "—"}/9)
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
            {Object.entries(F_SCORE_LABELS).map(([key, label]) => {
              const ok = !!detail[key];
              return (
                <div key={key} className="flex items-center gap-2 text-xs font-terminal">
                  <span style={{ color: ok ? "var(--accent-bull)" : "var(--accent-bear)" }}>{ok ? "✓" : "✗"}</span>
                  <span className="text-[var(--text-secondary)]">{label}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {groups.map((g) => (
          <div key={g.title} className="rounded border border-[var(--border)] bg-[var(--card-bg)]">
            <div className="px-3 py-2 border-b border-[var(--border)] text-[10px] font-terminal text-[var(--text-muted)] tracking-widest">
              {g.title}
            </div>
            <div className="p-3 space-y-1.5">
              {g.items.map(([label, val, suf]) => (
                <div key={label as string} className="flex justify-between text-xs font-terminal">
                  <span className="text-[var(--text-secondary)]">{label as string}</span>
                  <span className={
                    typeof val === "number" && (suf === "%")
                      ? val > 0 ? "text-[var(--accent-bull)]" : val < 0 ? "text-[var(--accent-bear)]" : ""
                      : ""
                  }>
                    {typeof val === "number"
                      ? suf === "%"
                        ? (val * 100).toFixed(1) + "%"
                        : Number.isInteger(val) ? String(val) : val.toFixed(2)
                      : "—"}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function fmtBig(v: number | null | undefined): string {
  if (v == null) return "—";
  const abs = Math.abs(v);
  if (abs >= 1e12) return (v / 1e12).toFixed(1) + "T";
  if (abs >= 1e9) return (v / 1e9).toFixed(1) + "B";
  if (abs >= 1e6) return (v / 1e6).toFixed(0) + "M";
  return v.toLocaleString();
}

function FinancialHistorySection({ ticker }: { ticker: string }) {
  const [hist, setHist] = useState<any>(null);
  const [histTab, setHistTab] = useState<"income" | "balance" | "cashflow" | "metrics" | "growth">("income");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`/api/fundamentals/${ticker}`)
      .then((r) => r.json())
      .then(setHist)
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [ticker]);

  if (loading) return <p className="text-[var(--text-muted)] py-4 font-terminal">Loading history...</p>;
  if (!hist || ((hist.income?.length ?? 0) === 0 && (hist.balance?.length ?? 0) === 0))
    return <p className="text-[var(--text-muted)] py-4 font-terminal">No historical financial reports</p>;

  const histTabs = [
    { key: "income" as const, label: "INCOME" },
    { key: "balance" as const, label: "BALANCE" },
    { key: "cashflow" as const, label: "CASH FLOW" },
    { key: "metrics" as const, label: "METRICS" },
    { key: "growth" as const, label: "GROWTH" },
  ];

  return (
    <div className="mt-6">
      <div className="text-[10px] font-terminal text-[var(--text-muted)] tracking-widest mb-2">
        FINANCIAL STATEMENTS (FY) — income · balance · cash flow · metrics · growth
      </div>
      <div className="flex flex-wrap gap-1 mb-3">
        {histTabs.map((t) => (
          <button
            key={t.key}
            onClick={() => setHistTab(t.key)}
            className={`px-3 py-1 text-[10px] font-terminal rounded border transition-colors ${
              histTab === t.key
                ? "border-[var(--accent-info)] text-[var(--accent-info)] bg-[var(--badge-bg)]"
                : "border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="rounded border border-[var(--border)] overflow-x-auto">
        <table className="w-full text-sm font-terminal">
          {histTab === "income" && (
            <>
              <thead>
                <tr className="text-[10px] text-[var(--text-muted)] tracking-widest border-b border-[var(--border)] bg-[var(--surface-alt)]">
                  <th className="text-left px-3 py-2">YEAR</th>
                  <th className="text-right px-3 py-2">REVENUE</th>
                  <th className="text-right px-3 py-2">OP INCOME</th>
                  <th className="text-right px-3 py-2">NET INCOME</th>
                  <th className="text-right px-3 py-2">EPS</th>
                  <th className="text-right px-3 py-2">GROSS MGN</th>
                  <th className="text-right px-3 py-2">NET MGN</th>
                </tr>
              </thead>
              <tbody>
                {(hist.income ?? []).map((r: any) => (
                  <tr key={r.year ?? r.date} className="border-b border-[var(--border)]">
                    <td className="px-3 py-2 font-semibold">{r.year ?? r.date}</td>
                    <td className="px-3 py-2 text-right">{fmtBig(r.revenue)}</td>
                    <td className="px-3 py-2 text-right">{fmtBig(r.operatingIncome)}</td>
                    <td className="px-3 py-2 text-right" style={{ color: r.netIncome > 0 ? "var(--accent-bull)" : r.netIncome < 0 ? "var(--accent-bear)" : undefined }}>
                      {fmtBig(r.netIncome)}
                    </td>
                    <td className="px-3 py-2 text-right">{r.eps != null ? r.eps.toFixed(2) : "—"}</td>
                    <td className="px-3 py-2 text-right">{r.grossMargin != null ? (r.grossMargin * 100).toFixed(1) + "%" : "—"}</td>
                    <td className="px-3 py-2 text-right" style={{ color: r.netMargin > 0 ? "var(--accent-bull)" : r.netMargin < 0 ? "var(--accent-bear)" : undefined }}>
                      {r.netMargin != null ? (r.netMargin * 100).toFixed(1) + "%" : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </>
          )}
          {histTab === "balance" && (
            <>
              <thead>
                <tr className="text-[10px] text-[var(--text-muted)] tracking-widest border-b border-[var(--border)] bg-[var(--surface-alt)]">
                  <th className="text-left px-3 py-2">YEAR</th>
                  <th className="text-right px-3 py-2">ASSETS</th>
                  <th className="text-right px-3 py-2">LIABILITIES</th>
                  <th className="text-right px-3 py-2">EQUITY</th>
                  <th className="text-right px-3 py-2">DEBT</th>
                  <th className="text-right px-3 py-2">CASH</th>
                  <th className="text-right px-3 py-2">CUR RATIO</th>
                </tr>
              </thead>
              <tbody>
                {(hist.balance ?? []).map((r: any) => (
                  <tr key={r.year ?? r.date} className="border-b border-[var(--border)]">
                    <td className="px-3 py-2 font-semibold">{r.year ?? r.date}</td>
                    <td className="px-3 py-2 text-right">{fmtBig(r.totalAssets)}</td>
                    <td className="px-3 py-2 text-right">{fmtBig(r.totalLiabilities)}</td>
                    <td className="px-3 py-2 text-right">{fmtBig(r.totalEquity)}</td>
                    <td className="px-3 py-2 text-right">{fmtBig(r.totalDebt)}</td>
                    <td className="px-3 py-2 text-right" style={{ color: "var(--accent-bull)" }}>{fmtBig(r.cash)}</td>
                    <td className="px-3 py-2 text-right">{r.currentRatio != null ? r.currentRatio.toFixed(2) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </>
          )}
          {histTab === "cashflow" && (
            <>
              <thead>
                <tr className="text-[10px] text-[var(--text-muted)] tracking-widest border-b border-[var(--border)] bg-[var(--surface-alt)]">
                  <th className="text-left px-3 py-2">YEAR</th>
                  <th className="text-right px-3 py-2">OP CF</th>
                  <th className="text-right px-3 py-2">CAPEX</th>
                  <th className="text-right px-3 py-2">FCF</th>
                  <th className="text-right px-3 py-2">DIVIDENDS</th>
                  <th className="text-right px-3 py-2">BUYBACKS</th>
                </tr>
              </thead>
              <tbody>
                {(hist.cashflow ?? []).map((r: any) => (
                  <tr key={r.year ?? r.date} className="border-b border-[var(--border)]">
                    <td className="px-3 py-2 font-semibold">{r.year ?? r.date}</td>
                    <td className="px-3 py-2 text-right" style={{ color: r.operatingCF > 0 ? "var(--accent-bull)" : "var(--accent-bear)" }}>
                      {fmtBig(r.operatingCF)}
                    </td>
                    <td className="px-3 py-2 text-right">{fmtBig(r.capex)}</td>
                    <td className="px-3 py-2 text-right" style={{ color: r.freeCashFlow > 0 ? "var(--accent-bull)" : "var(--accent-bear)" }}>
                      {fmtBig(r.freeCashFlow)}
                    </td>
                    <td className="px-3 py-2 text-right">{fmtBig(r.dividendsPaid)}</td>
                    <td className="px-3 py-2 text-right">{fmtBig(r.buybacks)}</td>
                  </tr>
                ))}
              </tbody>
            </>
          )}
          {histTab === "metrics" && (
            <>
              <thead>
                <tr className="text-[10px] text-[var(--text-muted)] tracking-widest border-b border-[var(--border)] bg-[var(--surface-alt)]">
                  <th className="text-left px-3 py-2">YEAR</th>
                  <th className="text-right px-3 py-2">ROE</th>
                  <th className="text-right px-3 py-2">ROA</th>
                  <th className="text-right px-3 py-2">ROIC</th>
                  <th className="text-right px-3 py-2">EV/EBITDA</th>
                  <th className="text-right px-3 py-2">FCF YLD</th>
                  <th className="text-right px-3 py-2">EARN YLD</th>
                </tr>
              </thead>
              <tbody>
                {(hist.metrics ?? []).length === 0 ? (
                  <tr><td colSpan={7} className="px-3 py-4 text-center text-[var(--text-muted)]">No metrics reports</td></tr>
                ) : (hist.metrics ?? []).map((r: any) => (
                  <tr key={r.year ?? r.date} className="border-b border-[var(--border)]">
                    <td className="px-3 py-2 font-semibold">{r.year ?? r.date}</td>
                    <td className="px-3 py-2 text-right">{r.roe != null ? (r.roe * 100).toFixed(1) + "%" : "—"}</td>
                    <td className="px-3 py-2 text-right">{r.roa != null ? (r.roa * 100).toFixed(1) + "%" : "—"}</td>
                    <td className="px-3 py-2 text-right">{r.roic != null ? (r.roic * 100).toFixed(1) + "%" : "—"}</td>
                    <td className="px-3 py-2 text-right">{r.evEbitda != null ? Number(r.evEbitda).toFixed(1) : "—"}</td>
                    <td className="px-3 py-2 text-right">{r.fcfYield != null ? (r.fcfYield * 100).toFixed(1) + "%" : "—"}</td>
                    <td className="px-3 py-2 text-right">{r.earningsYield != null ? (r.earningsYield * 100).toFixed(1) + "%" : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </>
          )}
          {histTab === "growth" && (
            <>
              <thead>
                <tr className="text-[10px] text-[var(--text-muted)] tracking-widest border-b border-[var(--border)] bg-[var(--surface-alt)]">
                  <th className="text-left px-3 py-2">YEAR</th>
                  <th className="text-right px-3 py-2">REV GR</th>
                  <th className="text-right px-3 py-2">NI GR</th>
                  <th className="text-right px-3 py-2">EPS GR</th>
                  <th className="text-right px-3 py-2">OP INC GR</th>
                  <th className="text-right px-3 py-2">FCF GR</th>
                </tr>
              </thead>
              <tbody>
                {(hist.growth ?? []).length === 0 ? (
                  <tr><td colSpan={6} className="px-3 py-4 text-center text-[var(--text-muted)]">No growth reports</td></tr>
                ) : (hist.growth ?? []).map((r: any) => (
                  <tr key={r.year ?? r.date} className="border-b border-[var(--border)]">
                    <td className="px-3 py-2 font-semibold">{r.year ?? r.date}</td>
                    {[r.revenueGrowth, r.netIncomeGrowth, r.epsGrowth, r.operatingIncomeGrowth, r.freeCashFlowGrowth].map((v, i) => (
                      <td key={i} className="px-3 py-2 text-right" style={{ color: v > 0 ? "var(--accent-bull)" : v < 0 ? "var(--accent-bear)" : undefined }}>
                        {v != null ? (Number(v) * 100).toFixed(1) + "%" : "—"}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </>
          )}
        </table>
      </div>
    </div>
  );
}

export default function TickerPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const ticker = params.ticker as string;
  const swingChart = searchParams.get("swing") === "1";
  const [data, setData] = useState<TickerData | null>(null);
  const [tab, setTab] = useState<"chart" | "swing" | "fundamentals" | "earnings" | "insider">("chart");
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [upcomingEarnings, setUpcomingEarnings] = useState(0);
  const [bias, setBias] = useState<any>(null);
  const [chartTf, setChartTf] = useState<"1d" | "5m">("1d");
  const [chart, setChart] = useState<{
    candles: Candle[];
    sma20: (number | null)[];
    swing?: SwingEmaLines;
    vwapSession?: (number | null)[];
    vwapAnchored?: (number | null)[];
    vwapAnchorLabel?: string;
    source: string;
    interval: string;
  } | null>(null);

  useEffect(() => {
    if (swingChart) setTab("chart");
  }, [swingChart, ticker]);

  useEffect(() => {
    setNotFound(false);
    fetch(`/api/ticker/${ticker}`)
      .then(async (r) => {
        const d = await r.json();
        if (r.status === 404) {
          setNotFound(true);
          setData(null);
          return;
        }
        setData(d);
        if (d && !d.error) recordRecentTicker(String(ticker));
      })
      .catch(console.error)
      .finally(() => setLoading(false));

    fetch(`/api/earnings-news?ticker=${ticker}&view=upcoming&days=90&limit=10`)
      .then((r) => r.json())
      .then((d) => setUpcomingEarnings(d?.summary?.upcoming ?? 0))
      .catch(() => {});

    fetch("/api/bias")
      .then((r) => r.json())
      .then((d) => setBias((d?.names ?? []).find((n: { ticker: string }) => n.ticker === ticker) ?? null))
      .catch(() => setBias(null));
  }, [ticker]);

  useEffect(() => {
    const ac = new AbortController();
    fetch(`/api/chart/${ticker}?interval=${chartTf}`, { signal: ac.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error("chart");
        return r.json();
      })
      .then((x) => {
        if (x?.interval && x.interval !== chartTf) setChartTf(x.interval);
        setChart(x);
      })
      .catch((err) => {
        if (err?.name === "AbortError") return;
        setChart(null);
      });
    return () => ac.abort();
  }, [ticker, chartTf]);

  const overlayOk = useMemo(() => {
    if (!chart || chart.interval !== "5m") return true;
    const last5 = chart.candles?.[chart.candles.length - 1]?.close;
    const eod = bias?.last;
    if (last5 == null || eod == null || eod === 0) return true;
    return Math.abs(last5 - eod) / Math.abs(eod) < 0.08;
  }, [chart, bias?.last]);

  const chartLevels = useMemo((): ChartLevel[] => {
    if (!bias || !overlayOk) return [];
    const out: ChartLevel[] = [];
    for (const lv of bias.levels ?? []) {
      out.push({
        price: lv.price,
        title: lv.label,
        color: lv.kind === "or" ? "var(--accent-info)" : "var(--text-muted)",
        dashed: lv.kind === "ma" || lv.kind === "pivot",
      });
    }
    for (const idea of bias.ideas ?? []) {
      out.push({ price: idea.entry, title: `idea ${idea.id} ${idea.side} @ ${idea.entry}`, color: "var(--accent-warning)" });
      out.push({
        price: idea.target,
        title: `idea ${idea.id} target ${idea.target}`,
        color: idea.side === "LONG" ? "var(--accent-bull)" : "var(--accent-bear)",
      });
      out.push({
        price: idea.stop,
        title: `idea ${idea.id} stop ${idea.stop}`,
        color: idea.side === "LONG" ? "var(--accent-bear)" : "var(--accent-bull)",
      });
    }
    return out;
  }, [bias, overlayOk]);

  if (loading) {
    return <div className="px-4 py-12 text-center text-[var(--text-muted)] font-terminal">Loading {ticker}...</div>;
  }

  if (notFound) {
    return (
      <div className="py-16 px-4 text-center font-terminal">
        <h1 className="text-xl font-bold mb-2" style={{ color: "var(--accent-warning)" }}>
          {ticker} not found
        </h1>
        <p className="text-sm text-[var(--text-secondary)] mb-4">
          No universe row, tape, or fundamentals for this symbol on the index desk.
        </p>
        <Link href="/" className="text-sm text-[var(--accent-info)] hover:underline">
          ← Cockpit
        </Link>
      </div>
    );
  }

  const r = data?.radar;
  const f = data?.fundamentals;
  const u = data?.universe;
  const dailyMove =
    chart?.interval === "1d" && chart?.candles?.length
      ? sessionMove(
          chart.candles.map((c: Candle) => ({
            date:
              typeof c.time === "string"
                ? c.time
                : new Date((c.time as number) * 1000).toISOString().slice(0, 10),
            close: c.close,
          }))
        )
      : null;
  const watchDayPct = dailyMove?.dayPct ?? (typeof r?.z_mom === "number" ? r.z_mom : null);

  const signals = r
    ? [
        r.z_mom >= 4,
        r.f_ewmac >= 2,
        r.z_52 >= -0.01,
      ]
    : [false, false, false];

  const tabs = [
    { key: "chart", label: "CHART" },
    { key: "swing", label: "WATCH" },
    { key: "fundamentals", label: "FUNDAMENTALS" },
    { key: "earnings", label: "EARNINGS" },
    { key: "insider", label: "INSIDER" },
  ] as const;

  return (
    <div className="py-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6 glass-panel px-5 py-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <h1
              className="font-display text-3xl font-semibold tracking-tight"
              style={{
                background: "var(--gradient-brand)",
                WebkitBackgroundClip: "text",
                WebkitTextFillColor: "transparent",
                backgroundClip: "text",
              }}
            >
              {ticker}
            </h1>
            {r && <BiasChip state={r.state} rank={r.quality_rank} entryTiming={r.entry_timing} />}
            {r && <AgreementDots signals={signals} />}
            <span className="flex flex-wrap gap-2 text-[11px] font-terminal">
              <Link href={chartTickerHref(ticker, "analysis")} className="text-[var(--accent-info)] hover:underline">
                Charting Engine
              </Link>
              <Link href={chartTickerHref(ticker, "screener-tos")} className="text-[var(--accent-info)] hover:underline">
                Trade desk
              </Link>
              <Link href={chartTickerHref(ticker, "loop-positions")} className="text-[var(--accent-info)] hover:underline">
                Loop book
              </Link>
            </span>
            {f?.f_score != null && (
              <span className={`text-xs px-2 py-0.5 rounded font-terminal font-bold ${
                f.f_score >= 7 ? "bg-[var(--badge-bg)] text-[var(--accent-bull)]"
                : f.f_score <= 3 ? "bg-[var(--badge-bg)] text-[var(--accent-bear)]"
                : "bg-[var(--badge-bg)] text-[var(--text-muted)]"
              }`}>
                F{f.f_score}
              </span>
            )}
            {f?.fundamental_verdict && (
              <span
                className="text-xs px-2 py-0.5 rounded font-terminal font-bold bg-[var(--badge-bg)]"
                style={{ color: verdictColor(f.fundamental_verdict) }}
              >
                {f.fundamental_verdict}
              </span>
            )}
            {upcomingEarnings > 0 && (
              <span className="text-xs px-2 py-0.5 rounded bg-[var(--badge-bg)] text-[var(--accent-info)] font-terminal font-bold">
                EARNINGS {upcomingEarnings > 1 ? `x${upcomingEarnings}` : "SOON"}
              </span>
            )}
            {f?.composite_factor_score != null && (
              <span className="text-xs px-2 py-0.5 rounded font-terminal font-bold bg-[var(--badge-bg)]"
                style={{ color: f.composite_factor_score >= 70 ? "var(--accent-bull)" : "var(--text-muted)" }}>
                COMP {f.composite_factor_score}
              </span>
            )}
          </div>
          <p className="text-sm text-[var(--text-secondary)]">
            {u?.company_name ?? ""} &middot; {u?.sector ?? ""} &middot; {u?.exchange ?? ""} &middot;
            <span className="text-[var(--text-muted)]"> Tier: {u?.tier ?? "—"} | {u?.country ?? ""}</span>
          </p>
        </div>
        <div className="text-right">
          <div className="text-2xl font-terminal font-bold">{formatVal(f?.price)}</div>
          <div className="text-xs text-[var(--text-muted)]">
            MktCap: {formatMarketCap(f?.market_cap)}
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 mb-6">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className="ticker-tab"
            data-active={tab === t.key}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab content */}
      {tab === "chart" && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-sm font-terminal" style={{
              color: bias?.bias === "LONG" ? "var(--accent-bull)" : bias?.bias === "SHORT" ? "var(--accent-bear)" : "var(--text-muted)",
            }}>
              {bias
                ? `Bias: ${bias.bias} · Confidence: ${bias.confidence}`
                : data?.offIndexDesk
                  ? "Daily bias: index universe only (nightly EOD batch). Chart uses live Yahoo EOD when not in prices_daily — delayed, not lookahead."
                  : "No daily-bias row for this symbol yet — run python -m pipeline.compute.daily_bias for index names"}
            </div>
            <div className="flex gap-1">
              {(["1d", "5m"] as const).map((tf) => (
                <button
                  key={tf}
                  onClick={() => setChartTf(tf)}
                  className={`px-2 py-1 text-[10px] font-terminal rounded border ${
                    chartTf === tf
                      ? "border-[var(--accent-info)] text-[var(--accent-info)] bg-[var(--badge-bg)]"
                      : "border-[var(--border)] text-[var(--text-muted)]"
                  }`}
                >
                  {tf.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
          <div className="rounded border border-[var(--border)] bg-[var(--card-bg)] overflow-hidden">
            <div className="px-3 py-1 text-[10px] font-terminal text-[var(--text-muted)] tracking-widest border-b border-[var(--border)]">
              {ticker} · {chart?.interval ?? chartTf} · {chart?.source ?? "…"}
              {chart?.source === "yahoo_eod" ? " · Yahoo EOD (desk / off-index)" : ""}
              {chart?.interval === "5m"
                ? overlayOk
                  ? " · Yahoo 5m · session VWAP + week AVWAP · EOD levels"
                  : " · Yahoo 5m · VWAP on tape · EOD levels hidden (price disagree)"
                : swingChart || chart?.swing
                  ? " · EMA 50 / 49 · EMA 200 ribbon"
                  : ""}
            </div>
            <TradingChart
              candles={chart?.candles ?? []}
              sma={chart?.interval === "1d" ? chart?.sma20 : undefined}
              swing={
                chart?.interval === "1d" && (swingChart || chart?.swing) ? chart?.swing : undefined
              }
              vwapSession={chart?.interval === "5m" ? chart?.vwapSession : undefined}
              vwapAnchored={chart?.interval === "5m" ? chart?.vwapAnchored : undefined}
              levels={chartLevels}
            />
          </div>
          {bias && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="rounded border border-[var(--border)] bg-[var(--card-bg)] p-3">
                <h2 className="text-xs font-terminal text-[var(--text-muted)] tracking-widest mb-2">TRADE IDEAS</h2>
                {(bias.ideas ?? []).length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)] font-terminal">No idea cleared the 1.2R filter.</p>
                ) : (
                  <ul className="space-y-1 text-sm font-terminal">
                    {bias.ideas.map((i: { id: number; side: string; label: string; kind: string; rr: number }) => (
                      <li key={i.id} style={{ color: i.side === "LONG" ? "var(--accent-bull)" : "var(--accent-bear)" }}>
                        {i.label} <span className="text-[var(--text-muted)]">({i.kind} · {i.rr.toFixed(1)}R)</span>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="text-xs font-terminal text-[var(--text-secondary)] mt-3">
                  Expected range {bias.rangeLo} – {bias.rangeHi}
                </p>
                {(bias.scenarios ?? []).map((sc: { dir: string; text: string }) => (
                  <p key={sc.text} className="text-xs font-terminal text-[var(--text-secondary)]">
                    {sc.dir === "up" ? "↑" : "↓"} {sc.text}
                  </p>
                ))}
              </div>
              <div className="rounded border border-[var(--border)] bg-[var(--card-bg)] p-3">
                <h2 className="text-xs font-terminal text-[var(--text-muted)] tracking-widest mb-2">RATIONALE</h2>
                <p className="text-xs font-terminal text-[var(--text-secondary)] leading-relaxed">{bias.rationale}</p>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === "swing" && r && (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
          {[
            { label: "SORT", value: r.quality_rank, color: r.quality_rank >= 70 ? "var(--accent-bull)" : r.quality_rank <= 30 ? "var(--accent-bear)" : "" },
            {
              label: "DAY %",
              value:
                watchDayPct != null && Number.isFinite(watchDayPct)
                  ? `${watchDayPct > 0 ? "+" : ""}${watchDayPct.toFixed(1)}%`
                  : "—",
              color:
                watchDayPct != null && watchDayPct > 0
                  ? "var(--accent-bull)"
                  : watchDayPct != null && watchDayPct < 0
                    ? "var(--accent-bear)"
                    : "",
            },
            { label: "REL VOL", value: `${r.f_ewmac?.toFixed(1)}×`, color: r.f_ewmac >= 5 ? "var(--accent-bull)" : r.f_ewmac >= 2 ? "var(--accent-warning)" : "" },
            { label: "OFF HIGH", value: `${(r.z_52 * 100).toFixed(1)}%`, color: r.z_52 >= -0.01 ? "var(--accent-bull)" : "" },
            {
              label: "STATUS",
              value: (r.entry_timing ?? "off").replace("_", " ").toUpperCase(),
              color: r.entry_timing === "hot" ? "var(--accent-bull)" : r.entry_timing === "watch" ? "var(--accent-warning)" : "",
            },
            { label: "GATES", value: `${r.convergence_count}/3`, color: r.convergence_count >= 2 ? "var(--accent-bull)" : "" },
          ].map((c) => (
            <div key={c.label} className="p-3 rounded border border-[var(--border)] bg-[var(--card-bg)] text-center">
              <div className="text-[10px] font-terminal text-[var(--text-muted)] tracking-widest">{c.label}</div>
              <div className="text-xl font-terminal font-bold mt-1" style={{ color: c.color || undefined }}>{c.value}</div>
            </div>
          ))}
          <div className="col-span-full mt-2 flex gap-2">
            {r.breakout_active && <span className="text-xs px-2 py-1 rounded bg-[var(--badge-bg)] text-[var(--accent-warning)] font-terminal">NEAR HIGH</span>}
            {r.volume_confirmed && <span className="text-xs px-2 py-1 rounded bg-[var(--badge-bg)] text-[var(--accent-bull)] font-terminal">5× VOLUME</span>}
            {r.entry_timing === "hot" && <span className="text-xs px-2 py-1 rounded bg-[var(--badge-bg)] text-[var(--accent-bull)] font-terminal">HOT</span>}
            {r.state_changed_at && <span className="text-xs text-[var(--text-muted)] font-terminal">State changed: {r.state_changed_at}</span>}
          </div>
        </div>
      )}

      {tab === "fundamentals" && (
        <div>
          <FundamentalsGrid f={f} />
          <FinancialHistorySection ticker={ticker} />
        </div>
      )}

      {tab === "earnings" && (
        <div className="rounded border border-[var(--border)]">
          <table className="w-full text-sm font-terminal">
            <thead>
              <tr className="text-[10px] text-[var(--text-muted)] tracking-widest border-b border-[var(--border)] bg-[var(--surface-alt)]">
                <th className="text-left px-3 py-2">DATE</th>
                <th className="text-right px-3 py-2">EPS EST</th>
                <th className="text-right px-3 py-2">EPS ACT</th>
                <th className="text-right px-3 py-2">SURPRISE</th>
              </tr>
            </thead>
            <tbody>
              {(data?.earnings ?? []).length === 0 ? (
                <tr><td colSpan={4} className="px-3 py-4 text-center text-[var(--text-muted)]">No earnings data</td></tr>
              ) : (
                data!.earnings.map((e: any, i: number) => (
                  <tr key={i} className="border-b border-[var(--border)]">
                    <td className="px-3 py-2">{e.event_date}</td>
                    <td className="px-3 py-2 text-right">{formatVal(e.eps_est)}</td>
                    <td className="px-3 py-2 text-right">{formatVal(e.eps_actual)}</td>
                    <td className="px-3 py-2 text-right" style={{
                      color: e.surprise_pct > 0 ? "var(--accent-bull)" : e.surprise_pct < 0 ? "var(--accent-bear)" : undefined,
                    }}>
                      {e.surprise_pct != null ? `${e.surprise_pct > 0 ? "+" : ""}${e.surprise_pct.toFixed(1)}%` : "—"}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === "insider" && (
        <div className="rounded border border-[var(--border)]">
          <table className="w-full text-sm font-terminal">
            <thead>
              <tr className="text-[10px] text-[var(--text-muted)] tracking-widest border-b border-[var(--border)] bg-[var(--surface-alt)]">
                <th className="text-left px-3 py-2">DATE</th>
                <th className="text-left px-3 py-2">NAME</th>
                <th className="text-left px-3 py-2">TYPE</th>
                <th className="text-right px-3 py-2">SHARES</th>
                <th className="text-right px-3 py-2">PRICE</th>
              </tr>
            </thead>
            <tbody>
              {(data?.insiderTrades ?? []).length === 0 ? (
                <tr><td colSpan={5} className="px-3 py-4 text-center text-[var(--text-muted)]">No insider trade data</td></tr>
              ) : (
                data!.insiderTrades.map((t: any, i: number) => (
                  <tr key={i} className="border-b border-[var(--border)]">
                    <td className="px-3 py-2">{t.filing_date}</td>
                    <td className="px-3 py-2 text-xs">{t.reporting_name}</td>
                    <td className="px-3 py-2">
                      <span style={{ color: t.transaction_type?.startsWith("P") ? "var(--accent-bull)" : "var(--accent-bear)" }}>
                        {t.transaction_type}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right">{formatVal(t.securities_transacted)}</td>
                    <td className="px-3 py-2 text-right">{formatVal(t.price)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Cross-module links */}
      <div className="flex gap-3 mt-6 pt-4 border-t border-[var(--border)]">
        <Link href="/screener" className="text-xs font-terminal text-[var(--accent-info)] hover:underline">
          Watchlist
        </Link>
        <Link href="/fundamentals" className="text-xs font-terminal text-[var(--accent-info)] hover:underline">
          Fundamentals
        </Link>
        <Link href={`/earnings-news?ticker=${encodeURIComponent(ticker)}`} className="text-xs font-terminal text-[var(--accent-info)] hover:underline">
          Earnings & News
        </Link>
        <Link href="/bias" className="text-xs font-terminal text-[var(--accent-info)] hover:underline">
          Daily Bias
        </Link>
      </div>
    </div>
  );
}
