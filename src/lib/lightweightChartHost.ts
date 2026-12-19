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

/** Relative pane heights for price + ATR% + MACD (lightweight-charts v5 panes API). */
export const volatilityPaneStretch = {
  price: 55,
  atr: 18,
  macd: 22,
} as const;

/** Show or hide the extra indicator panes; price pane expands when study is off. */
export function applyVolatilityPanes(chart: IChartApi, active: boolean) {
  const panes = chart.panes();
  if (!active) {
    panes[0]?.setStretchFactor(1);
    for (let i = 1; i < panes.length; i++) panes[i].setVisible(false);
    return;
  }
  while (chart.panes().length < 3) chart.addPane(true);
  const [price, atr, macd] = chart.panes();
  price.setStretchFactor(volatilityPaneStretch.price);
  atr.setVisible(true);
  atr.setStretchFactor(volatilityPaneStretch.atr);
  macd.setVisible(true);
  macd.setStretchFactor(volatilityPaneStretch.macd);
}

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