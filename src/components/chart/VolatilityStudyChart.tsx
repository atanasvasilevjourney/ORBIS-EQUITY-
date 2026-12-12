"use client";

import { useEffect, useRef, useState } from "react";
import type { Candle } from "@/components/chart/TradingChart";
import type { VolatilityStudy } from "@/lib/chartVolatility";
import { useTheme } from "@/lib/theme/ThemeProvider";
import { withAlpha } from "@/lib/chartColors";

type Props = {
  candles: Candle[];
  study: VolatilityStudy;
  height?: number;
};

function lineData(candles: Candle[], values: (number | null)[]) {
  return candles.flatMap((c, i) =>
    values[i] == null || !Number.isFinite(values[i]) ? [] : [{ time: c.time as never, value: values[i] as number }]
  );
}

function cssVar(name: string, fallback: string) {
  if (typeof window === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

export function VolatilityStudyChart({ candles, study, height = 148 }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const { theme } = useTheme();
  const [ready, setReady] = useState(0);

  useEffect(() => {
    const el = wrap.current;
    if (!el || candles.length < 2) return;

    let disposed = false;
    let ro: ResizeObserver | null = null;
    let raf = 0;
    let ownedChart: ReturnType<typeof import("lightweight-charts").createChart> | null = null;

    const mount = async () => {
      const width = el.clientWidth;
      if (width < 8) {
        raf = requestAnimationFrame(() => void mount());
        return;
      }

      const { createChart, ColorType, CrosshairMode } = await import("lightweight-charts");
      if (disposed || !wrap.current) return;

      ownedChart?.remove();
      ownedChart = null;

      const text = cssVar("--text-secondary", "#9ca3af");
      const grid = cssVar("--border", "#1e2733");
      const bg = cssVar("--card-bg", "#0d1117");
      const bull = cssVar("--accent-bull", "#00ff88");
      const bear = cssVar("--accent-bear", "#ff3366");
      const info = cssVar("--accent-info", "#00aaff");
      const warn = cssVar("--accent-warning", "#ffaa00");

      const chart = createChart(el, {
        width: el.clientWidth,
        height,
        layout: {
          background: { type: ColorType.Solid, color: bg },
          textColor: text,
          fontFamily: "JetBrains Mono, monospace",
          fontSize: 10,
        },
        grid: { vertLines: { color: grid }, horzLines: { color: grid } },
        crosshair: { mode: CrosshairMode.Normal },
        rightPriceScale: { borderColor: grid },
        timeScale: {
          borderColor: grid,
          timeVisible: typeof candles[0].time === "number",
          secondsVisible: false,
        },
      });
      ownedChart = chart;

      const hist = chart.addHistogramSeries({
        priceFormat: { type: "price", precision: 3, minMove: 0.001 },
        priceScaleId: "macd",
      });
      chart.priceScale("macd").applyOptions({ scaleMargins: { top: 0.55, bottom: 0.05 } });

      const atrLine = chart.addLineSeries({
        color: info,
        lineWidth: 2,
        priceLineVisible: false,
        lastValueVisible: false,
        title: "ATR%",
      });
      const smaLine = chart.addLineSeries({
        color: warn,
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
        title: "SMA20",
      });
      const macdLine = chart.addLineSeries({
        color: bull,
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
        priceScaleId: "macd",
        title: "MACD",
      });
      const macdSig = chart.addLineSeries({
        color: bear,
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
        priceScaleId: "macd",
        title: "Sig",
      });

      atrLine.setData(lineData(candles, study.atrPct));
      smaLine.setData(lineData(candles, study.atrPctSma20));
      macdLine.setData(lineData(candles, study.macdLine));
      macdSig.setData(lineData(candles, study.macdSignal));
      hist.setData(
        candles.flatMap((c, i) => {
          const v = study.macdHist[i];
          if (v == null || !Number.isFinite(v)) return [];
          return {
            time: c.time as never,
            value: v,
            color: v >= 0 ? withAlpha(bull, 0.45) : withAlpha(bear, 0.45),
          };
        })
      );

      chart.timeScale().fitContent();
      setReady((n) => n + 1);

      ro = new ResizeObserver(() => {
        if (!ownedChart || !wrap.current) return;
        const w = wrap.current.clientWidth;
        if (w >= 8) ownedChart.resize(w, height);
      });
      ro.observe(el);
    };

    void mount();

    return () => {
      disposed = true;
      if (raf) cancelAnimationFrame(raf);
      ro?.disconnect();
      ownedChart?.remove();
      ownedChart = null;
    };
  }, [candles, study, height, theme]);

  const lastIdx = study.atrPct.length - 1;
  const atr = study.atrPct[lastIdx];
  const sma = study.atrPctSma20[lastIdx];
  const macd = study.macdLine[lastIdx];
  const sig = study.macdSignal[lastIdx];

  const fmtPct = (v: number | null | undefined) =>
    v != null && Number.isFinite(v) ? `${v.toFixed(2)}%` : "—";
  void ready;

  return (
    <section className="block border-t border-[var(--border)] bg-[var(--card-bg)]" aria-label="Volatility study">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-1 font-terminal text-[10px] text-[var(--text-secondary)]">
        <span className="text-[var(--text-muted)] tracking-widest">VOL · ATR% · SMA · MACD</span>
        <span>ATR(14) {fmtPct(atr)}</span>
        <span>SMA(20) {fmtPct(sma)}</span>
        <span>
          MACD {macd != null && Number.isFinite(macd) ? macd.toFixed(3) : "—"} /{" "}
          {sig != null && Number.isFinite(sig) ? sig.toFixed(3) : "—"}
        </span>
      </div>
      <div ref={wrap} className="w-full min-w-0" style={{ height }} />
    </section>
  );
}