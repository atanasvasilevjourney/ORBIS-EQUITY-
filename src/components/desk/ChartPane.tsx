"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  TradingChart,
  type Candle,
  type ChartLevel,
  type ChartSegment,
  type CrosshairBar,
  type SwingEmaLines,
} from "@/components/chart/TradingChart";
import { TosQuoteStrip } from "@/components/desk/TosQuoteStrip";
import type { ScreenerRow } from "@/components/scoreboard/ScoreboardRow";
import { useDeskData } from "@/components/charting-engine/useDeskData";
import { barDate, chartWarning, selectSession, validSeries } from "@/lib/chartIntegrity";
import { ChartStudyBar } from "@/components/chart/ChartStudyBar";
import { VolatilityStudyHeader } from "@/components/chart/VolatilityStudyHeader";
import {
  isPriceAction,
  loadMarks,
  loadStudyPrefs,
  saveMarks,
  saveStudyPrefs,
  togglePriceAction,
  type ChartStudyPrefs,
  type PriceMark,
  type StudyIndicatorKey,
} from "@/lib/chartStudies";
import { drawingLevels, mergeChartLevels, structureLevelsFromCandles } from "@/lib/chartLevels";
import { isEodStale, lastExpectedEodDate } from "@/lib/freshness";
import type { VolatilityStudy } from "@/lib/chartVolatility";

type ChartPayload = {
  basis?: "raw" | "adjusted";
  ticker?: string;
  candles: Candle[];
  sma20?: (number | null)[];
  swing?: SwingEmaLines;
  vwapSession?: (number | null)[];
  vwapAnchored?: (number | null)[];
  volatility?: VolatilityStudy | null;
  source?: string;
  interval?: string;
};

type Props = {
  symbol: string | null;
  companyName?: string;
  interval: "1d" | "5m";
  onIntervalChange?: (tf: "1d" | "5m") => void;
  /** Omit when `fill` is true to size from the parent container. */
  height?: number;
  fill?: boolean;
  levels?: ChartLevel[];
  referencePrice?: number | null;
  sessionDate?: string | null;
  rawDaily?: boolean;
  segments?: ChartSegment[];
  toolbarExtra?: ReactNode;
  /** TOS-style quote + crosshair strip above the chart */
  quoteRow?: ScreenerRow | null;
  showQuoteStrip?: boolean;
  /** Daily technical pane: ATR% with SMA and MACD (research modules). */
  showVolatilityStudy?: boolean;
  /** Skip the symbol/quote header when the parent already owns that chrome. */
  embedded?: boolean;
};

export function ChartPane({
  symbol,
  companyName,
  interval,
  onIntervalChange,
  height = 480,
  fill = false,
  levels = [],
  referencePrice,
  sessionDate,
  rawDaily,
  segments,
  toolbarExtra,
  quoteRow = null,
  showQuoteStrip = false,
  showVolatilityStudy = false,
  embedded = false,
}: Props) {
  const { data, loading, status, retry } = useDeskData<ChartPayload>(
    symbol ? `/api/chart/${encodeURIComponent(symbol)}?interval=${interval}${rawDaily ? "&basis=raw" : ""}` : null
  );
  const chart = useMemo(() => data && symbol && validSeries(data, symbol)
    ? selectSession(data, sessionDate) : null, [data, symbol, sessionDate]);
  const last = chart?.candles[chart.candles.length - 1];
  const date = useMemo(() => last && barDate(last), [last]);
  const stale = useMemo(() => date && isEodStale(date), [date]);
  const prior = useMemo(() => date && date < lastExpectedEodDate(), [date]);
  const warning = chart && chartWarning(chart, interval, referencePrice, sessionDate);
  const [crosshair, setCrosshair] = useState<CrosshairBar | null>(null);
  const [prefs, setPrefs] = useState<ChartStudyPrefs>(() => loadStudyPrefs(showVolatilityStudy));
  const [marks, setMarks] = useState<PriceMark[]>([]);
  const [markTool, setMarkTool] = useState(false);
  const mainChartRef = useRef<HTMLDivElement>(null);
  const [mainChartHeight, setMainChartHeight] = useState(height ?? 480);
  const [mobileChart, setMobileChart] = useState(false);

  useEffect(() => {
    const mq = matchMedia("(max-width: 1023px)");
    const sync = () => setMobileChart(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (!fill) {
      setMainChartHeight(height ?? 480);
      return;
    }
    const el = mainChartRef.current;
    if (!el) return;
    const minH = mobileChart ? 220 : 180;
    const measure = () => setMainChartHeight(Math.max(minH, el.clientHeight));
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, [fill, height, symbol, mobileChart]);

  useEffect(() => {
    setCrosshair(null);
    setMarkTool(false);
    setMarks(symbol ? loadMarks(symbol) : []);
  }, [symbol, interval]);

  const toggleStudy = (key: StudyIndicatorKey) => {
    setPrefs((current) => {
      const next = { ...current, [key]: !current[key] };
      saveStudyPrefs(next);
      return next;
    });
  };
  const setPriceAction = () => {
    setPrefs((current) => {
      const next = togglePriceAction(current, showVolatilityStudy);
      saveStudyPrefs(next);
      return next;
    });
  };
  const placeMark = (price: number) => {
    if (!symbol) return;
    setMarks((current) => {
      const next = [...current, { id: `${Date.now()}`, price: Math.round(price * 100) / 100 }];
      saveMarks(symbol, next);
      return next;
    });
    setMarkTool(false);
  };
  const clearMarks = () => {
    if (!symbol) return;
    setMarks([]);
    saveMarks(symbol, []);
  };
  const daily = (chart?.interval ?? interval) === "1d";
  const activeStudies = useMemo(
    () => ({
      volume: prefs.volume,
      rsi: prefs.rsi,
      bollinger: daily && prefs.bollinger,
      atr: daily && prefs.atr,
      macd: daily && prefs.macd,
    }),
    [prefs, daily]
  );
  const overlayLevels = useMemo(() => {
    if (isPriceAction(prefs)) return drawingLevels(levels);
    if (!daily || !chart?.candles?.length) return levels;
    const last = chart.candles[chart.candles.length - 1]?.close ?? 0;
    const structure = structureLevelsFromCandles(chart.candles);
    const extra = [
      ...(prefs.pivots ? structure.pivots : []),
      ...(prefs.sr ? structure.swings : []),
    ];
    return mergeChartLevels(levels, extra, last);
  }, [daily, chart?.candles, levels, prefs]);

  const volPanel =
    daily && (prefs.atr || prefs.macd) && chart?.volatility && chart.candles.length >= 40;

  if (!symbol) {
    return (
      <div
        className="flex items-center justify-center text-xs font-terminal text-[var(--text-muted)] border border-dashed border-[var(--border)] rounded bg-[var(--surface-alt)] h-full min-h-[200px]"
        style={height != null ? { minHeight: height } : undefined}
      >
        Select a ticker from the watchlist
      </div>
    );
  }

  const intervalButtons = onIntervalChange ? (
    <div className="flex gap-1">
      {(["1d", "5m"] as const).map((tf) => (
        <button
          key={tf}
          type="button"
          onClick={() => interval === tf ? retry() : onIntervalChange(tf)}
          aria-pressed={(chart?.interval ?? interval) === tf}
          className={`px-2 py-1.5 text-xs font-terminal rounded border ${
            (chart?.interval ?? interval) === tf
              ? "border-[var(--accent-info)] text-[var(--accent-info)] bg-[var(--badge-bg)]"
              : "border-[var(--border)] text-[var(--text-muted)]"
          }`}
        >
          {tf.toUpperCase()}
        </button>
      ))}
    </div>
  ) : null;

  return (
    <div className={`flex h-full min-h-0 flex-col ${fill ? "flex-1" : ""}`}>
      {!embedded && (
        <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-[var(--border)] bg-[var(--surface-alt)] shrink-0">
          <Link href={`/ticker/${encodeURIComponent(symbol)}?swing=1`} className="font-terminal font-bold text-[var(--accent-info)] hover:underline">
            {symbol}
          </Link>
          {companyName && <span className="text-[10px] text-[var(--text-muted)] truncate max-w-[200px]">{companyName}</span>}
          {last && <strong className="font-terminal text-sm">{last.close.toFixed(2)}</strong>}
          {intervalButtons && <div className="ml-2">{intervalButtons}</div>}
          {toolbarExtra}
          {showQuoteStrip && (
            <span className="ml-auto text-[10px] text-[var(--text-muted)] hidden lg:inline">
              ↑↓ symbol · D daily · 5 intraday
            </span>
          )}
        </div>
      )}
      {embedded && (intervalButtons || toolbarExtra) && (
        <div className="flex flex-wrap items-center gap-2 px-3 py-1 border-b border-[var(--border)] bg-[var(--surface-alt)] shrink-0">
          {intervalButtons}
          {toolbarExtra}
        </div>
      )}
      {chart && last && (
        <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1 text-[11px] font-terminal text-[var(--text-secondary)]">
          <span>{chart.interval === "1d" ? (chart.basis === "raw" ? "Raw daily" : "Adjusted daily") : "5m · UTC axis"} · {chart.source} · {date}
            {typeof last.time === "number" && ` ${new Date(last.time * 1000).toISOString().slice(11, 16)} UTC`}
          </span>
          {prior && <span className="text-[var(--accent-warning)]">{stale ? "Stale prices" : "Prior session"}</span>}
          {!warning && chart.interval === "1d" && referencePrice != null && last.close.toFixed(2) !== referencePrice.toFixed(2) && (
            <span className="text-[var(--accent-warning)]">Snapshot {referencePrice.toFixed(2)} differs from chart close</span>
          )}
          {warning && <span className="text-[var(--accent-warning)]">{warning}</span>}
          {(warning || stale) && levels.length > 0 && <span>Levels hidden</span>}
        </div>
      )}
      {chart && (
        <ChartStudyBar
          prefs={prefs}
          daily={daily}
          markTool={markTool}
          markCount={marks.length}
          onToggle={toggleStudy}
          onPriceAction={setPriceAction}
          onMarkTool={() => setMarkTool((on) => !on)}
          onClearMarks={clearMarks}
        />
      )}
      {showQuoteStrip && (
        <TosQuoteStrip
          row={quoteRow}
          crosshair={crosshair ?? last ?? null}
          interval={chart?.interval ?? interval}
        />
      )}
      <div className="flex flex-1 min-h-0 flex-col overflow-hidden bg-[var(--card-bg)]">
        {loading && !chart?.candles?.length ? (
          <div
            className="flex h-full min-h-0 items-center justify-center text-xs font-terminal text-[var(--text-muted)]"
            style={fill ? { minHeight: 0 } : { minHeight: mainChartHeight }}
          >
            Loading chart…
          </div>
        ) : !chart ? (
          <div role="status" className="flex h-full min-h-48 flex-col items-center justify-center gap-3 text-sm text-[var(--text-secondary)]">
            {status === 429 ? "Chart request limit reached. Wait a minute." : `No reliable ${interval} chart for ${symbol}.`}
            <button type="button" onClick={retry} className="chip-link">Retry chart</button>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            {volPanel && chart.volatility && <VolatilityStudyHeader study={chart.volatility} />}
            <div
              ref={mainChartRef}
              className="min-h-0 min-w-0 flex-1"
              style={fill ? { minHeight: 0 } : { height: mainChartHeight }}
            >
              <TradingChart
                candles={chart?.candles ?? []}
                sma={daily && prefs.sma ? chart?.sma20 : undefined}
                swing={daily && prefs.ema ? chart?.swing : undefined}
                vwapSession={!daily && prefs.vwap ? chart?.vwapSession : undefined}
                vwapAnchored={!daily && prefs.vwap ? chart?.vwapAnchored : undefined}
                volatility={volPanel ? chart.volatility : undefined}
                studies={activeStudies}
                marks={marks}
                markTool={markTool}
                onPlaceMark={placeMark}
                segments={segments}
                levels={warning || stale ? [] : overlayLevels}
                height={mainChartHeight}
                fill={fill}
                onCrosshairBar={showQuoteStrip ? setCrosshair : undefined}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
