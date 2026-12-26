"use client";

import { useEffect, useRef, useState } from "react";
import type { IChartApi, ISeriesApi, SeriesPartialOptionsMap } from "lightweight-charts";
import { useTheme } from "@/lib/theme/ThemeProvider";
import { withAlpha } from "@/lib/chartColors";
import {
  applyStudyPanes,
  chartCssVar,
  chartInteractionOptions,
  resolveChartColor,
  studyPaneIndex,
} from "@/lib/lightweightChartHost";
import { bollingerSeries, rsiSeries, type PriceMark } from "@/lib/chartStudies";
import type { VolatilityStudy } from "@/lib/chartVolatility";

export type Candle = {
  time: string | number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
};

export type ChartLevel = {
  price: number;
  title: string;
  color: string;
  dashed?: boolean;
};

/** Sloped or multi-point overlays (triangle trendlines, channels). */
export type ChartSegment = {
  points: { time: string | number; price: number }[];
  title?: string;
  color: string;
  dashed?: boolean;
};

export type SwingEmaLines = {
  ema49?: (number | null)[];
  ema50?: (number | null)[];
  ema200?: (number | null)[];
  ema200High?: (number | null)[];
};

export type CrosshairBar = {
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
};

type Props = {
  candles: Candle[];
  sma?: (number | null)[];
  /** EMA49/50 + double EMA200 ribbon (daily swing context). */
  swing?: SwingEmaLines;
  /** Session VWAP (5m / intraday; resets each US/Eastern day). */
  vwapSession?: (number | null)[];
  /** Anchored VWAP (5m; week anchor in ET by default from API). */
  vwapAnchored?: (number | null)[];
  levels: ChartLevel[];
  /** Pattern geometry (triangle legs, channels) drawn as line series. */
  segments?: ChartSegment[];
  height?: number;
  /** Size from the parent instead of locking a minHeight. */
  fill?: boolean;
  /** Daily ATR% + MACD study (rendered in dedicated panes under price). */
  volatility?: VolatilityStudy | null;
  /** Which indicator panes and overlays to show. */
  studies?: {
    volume?: boolean;
    rsi?: boolean;
    bollinger?: boolean;
    atr?: boolean;
    macd?: boolean;
  };
  /** Saved decision levels for this symbol. */
  marks?: PriceMark[];
  /** When true, a chart click stores a horizontal decision level. */
  markTool?: boolean;
  onPlaceMark?: (price: number) => void;
  /** Fired on crosshair move (TOS-style OHLC readout). */
  onCrosshairBar?: (bar: CrosshairBar | null) => void;
  /** Called once when the chart instance is mounted (for pane sync). */
  onChartReady?: (chart: IChartApi) => void;
};

const PRICE_PANE = studyPaneIndex.price;
const VOLUME_PANE = studyPaneIndex.volume;
const RSI_PANE = studyPaneIndex.rsi;
const ATR_PANE = studyPaneIndex.atr;
const MACD_PANE = studyPaneIndex.macd;

function levelsKey(levels: ChartLevel[]) {
  return levels
    .map((lv) => `${lv.title}:${lv.price}:${lv.color}:${lv.dashed ? 1 : 0}`)
    .join("|");
}

function lineOverlayData(candles: Candle[], values: (number | null)[]) {
  return candles.flatMap((c, i) => (values[i] == null ? [] : [{ time: c.time as never, value: values[i] as number }]));
}

function drawableLevels(levels: ChartLevel[]) {
  const ideaLines = levels.filter((level) => level.title.startsWith("idea "));
  const other = levels.filter((level) => !level.title.startsWith("idea "));
  const seen = new Set<string>();
  return [...ideaLines, ...other.slice(0, 12)].filter((level) => {
    const key = `${level.title}:${level.price}`;
    if (seen.has(key) || !Number.isFinite(level.price)) return false;
    seen.add(key);
    return true;
  });
}

function priceLabel(value: number) {
  return Math.abs(value) < 1 ? value.toFixed(4) : value.toFixed(2);
}

function palette() {
  return {
    bull: chartCssVar("--accent-bull", "#00ff88"),
    bear: chartCssVar("--accent-bear", "#ff3366"),
    info: chartCssVar("--accent-info", "#00aaff"),
    warn: chartCssVar("--accent-warning", "#ffaa00"),
    violet: chartCssVar("--accent-violet", "#b388ff"),
    text: chartCssVar("--text-secondary", "#9ca3af"),
    grid: chartCssVar("--border", "#1e2733"),
    bg: chartCssVar("--card-bg", "#0d1117"),
  };
}

export function TradingChart({
  candles,
  sma,
  swing,
  vwapSession,
  vwapAnchored,
  levels,
  segments,
  height = 420,
  fill = false,
  volatility,
  studies,
  marks = [],
  markTool = false,
  onPlaceMark,
  onCrosshairBar,
  onChartReady,
}: Props) {
  const crosshairCbRef = useRef(onCrosshairBar);
  crosshairCbRef.current = onCrosshairBar;
  const onChartReadyRef = useRef(onChartReady);
  onChartReadyRef.current = onChartReady;
  const onPlaceMarkRef = useRef(onPlaceMark);
  onPlaceMarkRef.current = onPlaceMark;
  const markLinesRef = useRef<unknown[]>([]);

  const wrap = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const priceLinesRef = useRef<unknown[]>([]);
  const overlayRefs = useRef<Record<string, ISeriesApi<"Line"> | ISeriesApi<"Histogram"> | null>>({});
  const { theme } = useTheme();
  const levelsSig = levelsKey(levels);
  const [chartReady, setChartReady] = useState(0);
  const [legendCompact, setLegendCompact] = useState(false);

  useEffect(() => {
    const mq = matchMedia("(max-width: 639px)");
    const sync = () => setLegendCompact(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    const el = wrap.current;
    if (!el || candles.length < 2) return;

    let disposed = false;
    let ro: ResizeObserver | null = null;
    let raf = 0;

    const mount = async () => {
      const width = el.clientWidth;
      if (width < 8) {
        raf = requestAnimationFrame(() => void mount());
        return;
      }

      const { CandlestickSeries, ColorType, CrosshairMode, createChart } = await import("lightweight-charts");
      if (disposed || !wrap.current) return;

      chartRef.current?.remove();
      chartRef.current = null;
      candleRef.current = null;
      overlayRefs.current = {};
      priceLinesRef.current = [];

      const colors = palette();
      const sized = fill
        ? { autoSize: true as const }
        : { width: el.clientWidth, height: el.clientHeight || height };
      const chart = createChart(el, {
        ...sized,
        ...chartInteractionOptions,
        layout: {
          background: { type: ColorType.Solid, color: colors.bg },
          textColor: colors.text,
          fontFamily: "JetBrains Mono, monospace",
          fontSize: 11,
        },
        grid: {
          vertLines: { color: colors.grid },
          horzLines: { color: colors.grid },
        },
        crosshair: { mode: CrosshairMode.Normal },
        rightPriceScale: { borderColor: colors.grid },
        timeScale: {
          borderColor: colors.grid,
          timeVisible: typeof candles[0].time === "number",
          secondsVisible: false,
        },
      });
      chartRef.current = chart;

      const candleSeries = chart.addSeries(CandlestickSeries, {
        upColor: colors.bull,
        downColor: colors.bear,
        borderUpColor: colors.bull,
        borderDownColor: colors.bear,
        wickUpColor: colors.bull,
        wickDownColor: colors.bear,
      });
      candleRef.current = candleSeries;

      onChartReadyRef.current?.(chart);
      setChartReady((n) => n + 1);

      const resize = () => {
        if (fill || !chartRef.current || !wrap.current) return;
        const w = wrap.current.clientWidth;
        const h = wrap.current.clientHeight || height;
        if (w >= 8 && h >= 8) chartRef.current.resize(w, h);
      };

      if (!fill) {
        ro = new ResizeObserver(resize);
        ro.observe(el);
        resize();
      }
    };

    void mount();

    return () => {
      disposed = true;
      if (raf) cancelAnimationFrame(raf);
      ro?.disconnect();
      chartRef.current?.remove();
      chartRef.current = null;
      candleRef.current = null;
      overlayRefs.current = {};
      priceLinesRef.current = [];
    };
  }, [candles.length >= 2 ? String(candles[0].time) : "", candles.at(-1)?.time, fill]);

  useEffect(() => {
    const chart = chartRef.current;
    const candleSeries = candleRef.current;
    if (!chart || !candleSeries || candles.length < 2) return;

    void (async () => {
      const { HistogramSeries, LineSeries, LineStyle } = await import("lightweight-charts");
      const colors = palette();

      candleSeries.setData(
        candles.map((c) => ({
          time: c.time as never,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        }))
      );

      const ensureLine = (
        key: string,
        paneIndex: number,
        opts: SeriesPartialOptionsMap["Line"]
      ) => {
        let s = overlayRefs.current[key] as ISeriesApi<"Line"> | null;
        if (!s) {
          s = chart.addSeries(
            LineSeries,
            {
              ...opts,
              priceLineVisible: false,
              lastValueVisible: false,
              title: "",
            },
            paneIndex
          );
          overlayRefs.current[key] = s;
        }
        return s;
      };

      const dropOverlay = (key: string) => {
        const s = overlayRefs.current[key];
        if (s) {
          chart.removeSeries(s);
          overlayRefs.current[key] = null;
        }
      };

      const showVolume = (studies?.volume ?? true) && candles.some((c) => c.volume != null);
      const showRsi = studies?.rsi ?? false;
      const showBands = studies?.bollinger ?? false;
      const showAtr = (studies?.atr ?? Boolean(volatility)) && Boolean(volatility && candles.length >= 40);
      const showMacd = (studies?.macd ?? Boolean(volatility)) && Boolean(volatility && candles.length >= 40);
      applyStudyPanes(chart, { volume: showVolume, rsi: showRsi, atr: showAtr, macd: showMacd });
      chart.priceScale("right").applyOptions({
        scaleMargins: { top: 0.06, bottom: 0.06 },
        borderColor: colors.grid,
      });

      if (showVolume) {
        let vol = overlayRefs.current.vol as ISeriesApi<"Histogram"> | null;
        if (!vol) {
          vol = chart.addSeries(
            HistogramSeries,
            { priceFormat: { type: "volume" } },
            VOLUME_PANE
          );
          overlayRefs.current.vol = vol;
        }
        vol.setData(
          candles.map((c) => ({
            time: c.time as never,
            value: c.volume ?? 0,
            color: c.close >= c.open ? withAlpha(colors.bull, 0.45) : withAlpha(colors.bear, 0.45),
          }))
        );
      } else {
        dropOverlay("vol");
      }

      if (showRsi) {
        const rsi = rsiSeries(candles.map((c) => c.close));
        const line = ensureLine("rsi", RSI_PANE, { color: colors.violet, lineWidth: 2 });
        line.setData(lineOverlayData(candles, rsi));
        if (!overlayRefs.current.rsiBands) {
          line.createPriceLine({ price: 70, color: colors.bear, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: "" });
          line.createPriceLine({ price: 30, color: colors.bull, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: "" });
          overlayRefs.current.rsiBands = line;
        }
      } else {
        dropOverlay("rsi");
        overlayRefs.current.rsiBands = null;
      }

      if (showBands) {
        const bands = bollingerSeries(candles.map((c) => c.close));
        ensureLine("bbMid", PRICE_PANE, { color: colors.info, lineWidth: 1 }).setData(lineOverlayData(candles, bands.mid));
        ensureLine("bbUp", PRICE_PANE, { color: colors.info, lineWidth: 1, lineStyle: LineStyle.Dashed }).setData(
          lineOverlayData(candles, bands.upper)
        );
        ensureLine("bbLo", PRICE_PANE, { color: colors.info, lineWidth: 1, lineStyle: LineStyle.Dashed }).setData(
          lineOverlayData(candles, bands.lower)
        );
      } else {
        dropOverlay("bbMid");
        dropOverlay("bbUp");
        dropOverlay("bbLo");
      }

      if (showAtr && volatility) {
        ensureLine("atr", ATR_PANE, { color: colors.info, lineWidth: 2 }).setData(
          lineOverlayData(candles, volatility.atrPct)
        );
        ensureLine("atrSma", ATR_PANE, { color: colors.warn, lineWidth: 1 }).setData(
          lineOverlayData(candles, volatility.atrPctSma20)
        );
      } else {
        dropOverlay("atr");
        dropOverlay("atrSma");
      }

      if (showMacd && volatility) {
        let macdHist = overlayRefs.current.macdHist as ISeriesApi<"Histogram"> | null;
        if (!macdHist) {
          macdHist = chart.addSeries(
            HistogramSeries,
            {
              priceFormat: { type: "price", precision: 3, minMove: 0.001 },
            },
            MACD_PANE
          );
          overlayRefs.current.macdHist = macdHist;
        }
        macdHist.setData(
          candles.flatMap((c, i) => {
            const v = volatility.macdHist[i];
            if (v == null || !Number.isFinite(v)) return [];
            return {
              time: c.time as never,
              value: v,
              color: v >= 0 ? withAlpha(colors.bull, 0.5) : withAlpha(colors.bear, 0.5),
            };
          })
        );
        ensureLine("macdLine", MACD_PANE, { color: colors.bull, lineWidth: 2 }).setData(
          lineOverlayData(candles, volatility.macdLine)
        );
        ensureLine("macdSig", MACD_PANE, { color: colors.bear, lineWidth: 1 }).setData(
          lineOverlayData(candles, volatility.macdSignal)
        );
      } else {
        dropOverlay("macdLine");
        dropOverlay("macdSig");
        dropOverlay("macdHist");
      }

      if (sma?.some((v) => v != null)) {
        ensureLine("sma", PRICE_PANE, { color: colors.info, lineWidth: 1 }).setData(lineOverlayData(candles, sma));
      } else dropOverlay("sma");

      if (swing?.ema50?.some((v) => v != null)) {
        ensureLine("ema50", PRICE_PANE, { color: colors.warn, lineWidth: 2 }).setData(
          lineOverlayData(candles, swing.ema50)
        );
      } else dropOverlay("ema50");

      if (swing?.ema49?.some((v) => v != null)) {
        ensureLine("ema49", PRICE_PANE, {
          color: colors.violet,
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
        }).setData(lineOverlayData(candles, swing.ema49));
      } else dropOverlay("ema49");

      if (swing?.ema200?.some((v) => v != null)) {
        ensureLine("ema200", PRICE_PANE, { color: colors.info, lineWidth: 2 }).setData(
          lineOverlayData(candles, swing.ema200)
        );
      } else dropOverlay("ema200");

      if (swing?.ema200High?.some((v) => v != null)) {
        ensureLine("ema200High", PRICE_PANE, {
          color: colors.info,
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
        }).setData(lineOverlayData(candles, swing.ema200High));
      } else dropOverlay("ema200High");

      if (vwapSession?.some((v) => v != null)) {
        ensureLine("vwap", PRICE_PANE, { color: colors.warn, lineWidth: 2 }).setData(
          lineOverlayData(candles, vwapSession)
        );
      } else dropOverlay("vwap");

      if (vwapAnchored?.some((v) => v != null)) {
        ensureLine("avwap", PRICE_PANE, {
          color: colors.violet,
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
        }).setData(lineOverlayData(candles, vwapAnchored));
      } else dropOverlay("avwap");

      for (const key of Object.keys(overlayRefs.current)) {
        if (key.startsWith("seg:")) dropOverlay(key);
      }
      (segments ?? []).forEach((seg, idx) => {
        if (!seg.points?.length) return;
        const k = `seg:${idx}`;
        const line = ensureLine(k, PRICE_PANE, {
          color: resolveChartColor(seg.color),
          lineWidth: 2,
          lineStyle: seg.dashed ? LineStyle.Dashed : LineStyle.Solid,
        });
        line.setData(seg.points.map((p: { time: string | number; price: number }) => ({ time: p.time as never, value: p.price })));
      });

      chart.timeScale().fitContent();
    })();
  }, [candles, sma, swing, vwapSession, vwapAnchored, segments, volatility, studies, chartReady]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const colors = palette();
    chart.applyOptions({
      layout: {
        background: { color: colors.bg },
        textColor: colors.text,
      },
      grid: {
        vertLines: { color: colors.grid },
        horzLines: { color: colors.grid },
      },
      rightPriceScale: { borderColor: colors.grid },
      timeScale: { borderColor: colors.grid },
    });
  }, [theme]);

  useEffect(() => {
    if (fill) return;
    const chart = chartRef.current;
    const el = wrap.current;
    if (!chart || !el) return;
    const w = el.clientWidth;
    const h = el.clientHeight || height;
    if (w >= 8 && h >= 8) chart.resize(w, h);
  }, [fill, height]);

  useEffect(() => {
    const chart = chartRef.current;
    const series = candleRef.current;
    if (!chart || !series || chartReady === 0 || !crosshairCbRef.current) return;

    const handler = (param: import("lightweight-charts").MouseEventParams) => {
      const cb = crosshairCbRef.current;
      if (!cb) return;
      if (!param.time) {
        cb(null);
        return;
      }
      const raw = param.seriesData.get(series) as
        | { open?: number; high?: number; low?: number; close?: number }
        | undefined;
      if (!raw || raw.open == null) {
        cb(null);
        return;
      }
      const idx = candles.findIndex((c) => c.time === param.time);
      const vol = idx >= 0 ? candles[idx].volume : undefined;
      cb({
        open: raw.open,
        high: raw.high ?? raw.open,
        low: raw.low ?? raw.open,
        close: raw.close ?? raw.open,
        volume: vol,
      });
    };

    chart.subscribeCrosshairMove(handler);
    return () => chart.unsubscribeCrosshairMove(handler);
  }, [chartReady, candles]);

  useEffect(() => {
    const chart = chartRef.current;
    const series = candleRef.current;
    if (!chart || !series || chartReady === 0 || !markTool) return;
    const handler = (param: import("lightweight-charts").MouseEventParams) => {
      if (!param.point || param.paneIndex !== PRICE_PANE) return;
      const price = series.coordinateToPrice(param.point.y);
      if (price == null || !Number.isFinite(price)) return;
      onPlaceMarkRef.current?.(price);
    };
    chart.subscribeClick(handler);
    return () => chart.unsubscribeClick(handler);
  }, [chartReady, markTool]);

  useEffect(() => {
    const series = candleRef.current;
    if (!series || chartReady === 0) return;
    let disposed = false;
    void (async () => {
      const { LineStyle } = await import("lightweight-charts");
      if (disposed || candleRef.current !== series) return;
      for (const line of markLinesRef.current) series.removePriceLine(line as never);
      markLinesRef.current = [];
      const color = chartCssVar("--accent-warning", "#ffaa00");
      for (const mark of marks) {
        if (!Number.isFinite(mark.price)) continue;
        markLinesRef.current.push(
          series.createPriceLine({
            price: mark.price,
            color,
            lineWidth: 1,
            lineStyle: LineStyle.LargeDashed,
            axisLabelVisible: true,
            title: "mark",
          })
        );
      }
    })();
    return () => {
      disposed = true;
    };
  }, [marks, chartReady]);

  useEffect(() => {
    const series = candleRef.current;
    if (!series || candles.length < 2 || chartReady === 0) return;
    let disposed = false;

    void (async () => {
      const { LineStyle } = await import("lightweight-charts");
      if (disposed || candleRef.current !== series) return;
      for (const pl of priceLinesRef.current) {
        series.removePriceLine(pl as never);
      }
      priceLinesRef.current = [];

      for (const lv of drawableLevels(levels)) {
        const line = series.createPriceLine({
          price: lv.price,
          color: resolveChartColor(lv.color),
          lineWidth: 1,
          lineStyle: lv.dashed ? LineStyle.Dashed : LineStyle.Solid,
          axisLabelVisible: true,
          title: lv.title.length > 14 ? lv.title.slice(0, 12) : lv.title,
        });
        priceLinesRef.current.push(line);
      }
    })();
    return () => {
      disposed = true;
    };
  }, [levelsSig, levels, candles.length, chartReady]);

  if (candles.length < 2) {
    return (
      <div className="flex items-center justify-center text-xs font-terminal text-[var(--text-muted)]" style={{ height }}>
        No candles
      </div>
    );
  }

  const levelEntries = drawableLevels(levels).map((level) => ({
    key: `level:${level.title}:${level.price}`,
    label: level.title,
    value: level.price,
    color: level.color,
  }));
  const indicatorEntries: { key: string; label: string; value: number; color: string }[] = [];
  const addIndicator = (label: string, values: (number | null)[] | undefined, color: string) => {
    const value = values?.at(-1);
    if (value != null && Number.isFinite(value)) {
      indicatorEntries.push({ key: `indicator:${label}`, label, value, color });
    }
  };
  addIndicator("SMA 20", sma, "var(--accent-info)");
  addIndicator("EMA 49", swing?.ema49, "var(--accent-violet, #b388ff)");
  addIndicator("EMA 50", swing?.ema50, "var(--accent-warning)");
  addIndicator("EMA 200", swing?.ema200, "var(--accent-info)");
  addIndicator("EMA 200 high", swing?.ema200High, "var(--accent-info)");
  addIndicator("VWAP", vwapSession, "var(--accent-warning)");
  addIndicator("AVWAP", vwapAnchored, "var(--accent-violet, #b388ff)");
  const legendEntries = [...levelEntries, ...indicatorEntries];
  const indicatorBudget = Math.max(2, 6 - levelEntries.length);
  const visibleLegend = legendCompact
    ? [...levelEntries, ...indicatorEntries.slice(0, indicatorBudget)]
    : legendEntries;
  const hiddenLegendCount = legendEntries.length - visibleLegend.length;

  return (
    <div
      className="relative h-full min-h-0 w-full min-w-0 overflow-hidden"
      style={fill ? { minHeight: 0 } : { minHeight: height }}
    >
      <div ref={wrap} className="absolute inset-0 min-h-0 min-w-0" style={{ height: "100%" }} />
      {visibleLegend.length > 0 && (
        <ul
          aria-label="Chart overlay legend"
          className={`absolute left-2 z-10 flex flex-wrap gap-x-2 gap-y-0.5 overflow-x-auto overflow-y-hidden rounded border border-[var(--border)] bg-[color-mix(in_srgb,var(--card-bg)_92%,transparent)] px-2 py-1 font-terminal text-[10px] leading-4 text-[var(--text-secondary)] shadow-sm backdrop-blur-sm ${
            legendCompact ? "right-12 top-1 max-h-9" : "right-16 top-2 max-h-14"
          }`}
        >
          {visibleLegend.map((entry) => (
            <li key={entry.key} className="flex min-w-0 items-center gap-1 whitespace-nowrap">
              <span
                aria-hidden="true"
                className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: entry.color }}
              />
              <span>
                {entry.label} {priceLabel(entry.value)}
              </span>
            </li>
          ))}
          {legendCompact && hiddenLegendCount > 0 && (
            <li className="text-[var(--text-muted)]">+{hiddenLegendCount}</li>
          )}
        </ul>
      )}
    </div>
  );
}