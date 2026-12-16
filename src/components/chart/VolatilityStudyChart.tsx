"use client";

import { useEffect, useRef, useState } from "react";
import type { IChartApi, ISeriesApi } from "lightweight-charts";
import type { Candle } from "@/components/chart/TradingChart";
import type { VolatilityStudy } from "@/lib/chartVolatility";
import { useTheme } from "@/lib/theme/ThemeProvider";
import { withAlpha } from "@/lib/chartColors";
import {
  chartCssVar,
  chartInteractionOptions,
} from "@/lib/lightweightChartHost";

type Props = {
  candles: Candle[];
  study: VolatilityStudy;
  height?: number;
  onChartReady?: (chart: IChartApi) => void;
};

function lineData(candles: Candle[], values: (number | null)[]) {
  return candles.flatMap((c, i) =>
    values[i] == null || !Number.isFinite(values[i]) ? [] : [{ time: c.time as never, value: values[i] as number }]
  );
}

function palette() {
  return {
    text: chartCssVar("--text-secondary", "#9ca3af"),
    grid: chartCssVar("--border", "#1e2733"),
    bg: chartCssVar("--card-bg", "#0d1117"),
    bull: chartCssVar("--accent-bull", "#00ff88"),
    bear: chartCssVar("--accent-bear", "#ff3366"),
    info: chartCssVar("--accent-info", "#00aaff"),
    warn: chartCssVar("--accent-warning", "#ffaa00"),
  };
}

export function VolatilityStudyChart({ candles, study, height = 148, onChartReady }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const atrRef = useRef<ISeriesApi<"Line"> | null>(null);
  const smaRef = useRef<ISeriesApi<"Line"> | null>(null);
  const macdRef = useRef<ISeriesApi<"Line"> | null>(null);
  const sigRef = useRef<ISeriesApi<"Line"> | null>(null);
  const histRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const onChartReadyRef = useRef(onChartReady);
  onChartReadyRef.current = onChartReady;
  const { theme } = useTheme();
  const [ready, setReady] = useState(0);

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

      const { createChart, ColorType, CrosshairMode } = await import("lightweight-charts");
      if (disposed || !wrap.current) return;

      chartRef.current?.remove();
      chartRef.current = null;
      atrRef.current = null;
      smaRef.current = null;
      macdRef.current = null;
      sigRef.current = null;
      histRef.current = null;

      const colors = palette();
      const chart = createChart(el, {
        width: el.clientWidth,
        height,
        ...chartInteractionOptions,
        layout: {
          background: { type: ColorType.Solid, color: colors.bg },
          textColor: colors.text,
          fontFamily: "JetBrains Mono, monospace",
          fontSize: 10,
        },
        grid: { vertLines: { color: colors.grid }, horzLines: { color: colors.grid } },
        crosshair: { mode: CrosshairMode.Normal },
        rightPriceScale: { borderColor: colors.grid },
        leftPriceScale: { visible: false },
        timeScale: {
          borderColor: colors.grid,
          visible: false,
          timeVisible: typeof candles[0].time === "number",
          secondsVisible: false,
        },
      });
      chartRef.current = chart;

      const hist = chart.addHistogramSeries({
        priceFormat: { type: "price", precision: 3, minMove: 0.001 },
        priceScaleId: "macd",
      });
      chart.priceScale("macd").applyOptions({ scaleMargins: { top: 0.55, bottom: 0.05 } });
      histRef.current = hist;

      atrRef.current = chart.addLineSeries({
        color: colors.info,
        lineWidth: 2,
        priceLineVisible: false,
        lastValueVisible: false,
        title: "",
      });
      smaRef.current = chart.addLineSeries({
        color: colors.warn,
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
        title: "",
      });
      macdRef.current = chart.addLineSeries({
        color: colors.bull,
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
        priceScaleId: "macd",
        title: "",
      });
      sigRef.current = chart.addLineSeries({
        color: colors.bear,
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
        priceScaleId: "macd",
        title: "",
      });

      onChartReadyRef.current?.(chart);
      setReady((n) => n + 1);

      const resize = () => {
        if (!chartRef.current || !wrap.current) return;
        const w = wrap.current.clientWidth;
        const h = wrap.current.clientHeight || height;
        if (w >= 8 && h >= 8) chartRef.current.resize(w, h);
      };
      ro = new ResizeObserver(resize);
      ro.observe(el);
      resize();
    };

    void mount();

    return () => {
      disposed = true;
      if (raf) cancelAnimationFrame(raf);
      ro?.disconnect();
      chartRef.current?.remove();
      chartRef.current = null;
    };
  }, [candles.length >= 2 ? String(candles[0].time) : "", candles.at(-1)?.time]);

  useEffect(() => {
    const colors = palette();
    if (!atrRef.current || !smaRef.current || !macdRef.current || !sigRef.current || !histRef.current) return;
    atrRef.current.setData(lineData(candles, study.atrPct));
    smaRef.current.setData(lineData(candles, study.atrPctSma20));
    macdRef.current.setData(lineData(candles, study.macdLine));
    sigRef.current.setData(lineData(candles, study.macdSignal));
    histRef.current.setData(
      candles.flatMap((c, i) => {
        const v = study.macdHist[i];
        if (v == null || !Number.isFinite(v)) return [];
        return {
          time: c.time as never,
          value: v,
          color: v >= 0 ? withAlpha(colors.bull, 0.45) : withAlpha(colors.bear, 0.45),
        };
      })
    );
    chartRef.current?.timeScale().fitContent();
  }, [candles, study, ready]);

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
    });
  }, [theme]);

  useEffect(() => {
    const chart = chartRef.current;
    const el = wrap.current;
    if (!chart || !el) return;
    const w = el.clientWidth;
    const h = el.clientHeight || height;
    if (w >= 8 && h >= 8) chart.resize(w, h);
  }, [height]);

  const lastIdx = study.atrPct.length - 1;
  const atr = study.atrPct[lastIdx];
  const sma = study.atrPctSma20[lastIdx];
  const macd = study.macdLine[lastIdx];
  const sig = study.macdSignal[lastIdx];

  const fmtPct = (v: number | null | undefined) =>
    v != null && Number.isFinite(v) ? `${v.toFixed(2)}%` : "—";

  return (
    <section className="block shrink-0 border-t border-[var(--border)] bg-[var(--card-bg)]" aria-label="Volatility study">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-2 py-1 font-terminal text-[9px] leading-4 text-[var(--text-secondary)] sm:gap-x-3 sm:px-3 sm:text-[10px]">
        <span className="text-[var(--text-muted)] tracking-widest">VOL</span>
        <span>ATR(14) {fmtPct(atr)}</span>
        <span>SMA(20) {fmtPct(sma)}</span>
        <span className="truncate">
          MACD {macd != null && Number.isFinite(macd) ? macd.toFixed(3) : "—"} /{" "}
          {sig != null && Number.isFinite(sig) ? sig.toFixed(3) : "—"}
        </span>
      </div>
      <div ref={wrap} className="w-full min-w-0" style={{ height }} />
    </section>
  );
}