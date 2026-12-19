import type { IChartApi, LogicalRange } from "lightweight-charts";

export function chartCssVar(name: string, fallback: string) {
  if (typeof window === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

export function resolveChartColor(c: string) {
  const m = c.match(/^var\((--[a-z0-9-]+)\)$/i);
  if (m) return chartCssVar(m[1], c);
  return c;
}

/** Keep a lower indicator pane locked to the primary chart's horizontal zoom/pan. */
export function linkTimeScales(primary: IChartApi, secondary: IChartApi) {
  let guard = false;

  const push = (from: IChartApi, to: IChartApi) => {
    const range = from.timeScale().getVisibleLogicalRange();
    if (!range) return;
    guard = true;
    to.timeScale().setVisibleLogicalRange(range as LogicalRange);
    guard = false;
  };

  const onPrimary = () => {
    if (!guard) push(primary, secondary);
  };
  const onSecondary = () => {
    if (!guard) push(secondary, primary);
  };

  primary.timeScale().subscribeVisibleLogicalRangeChange(onPrimary);
  secondary.timeScale().subscribeVisibleLogicalRangeChange(onSecondary);
  push(primary, secondary);

  return () => {
    primary.timeScale().unsubscribeVisibleLogicalRangeChange(onPrimary);
    secondary.timeScale().unsubscribeVisibleLogicalRangeChange(onSecondary);
  };
}

/** Stacked pane bands for price + ATR% + MACD in one canvas (gaps between panes). */
export const volatilityPaneMargins = {
  price: { top: 0.02, bottom: 0.44 },
  atr: { top: 0.58, bottom: 0.28 },
  macd: { top: 0.76, bottom: 0.03 },
} as const;

export const chartInteractionOptions = {
  handleScroll: {
    mouseWheel: true,
    pressedMouseMove: true,
    horzTouchDrag: true,
    vertTouchDrag: false,
  },
  handleScale: {
    axisPressedMouseMove: { time: true, price: true },
    mouseWheel: true,
    pinch: true,
  },
} as const;