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

/** Fixed pane slots so series stay put when a study is toggled. */
export const studyPaneIndex = {
  price: 0,
  volume: 1,
  rsi: 2,
  atr: 3,
  macd: 4,
} as const;

const studyPaneStretch = {
  price: 64,
  volume: 12,
  rsi: 14,
  atr: 11,
  macd: 13,
} as const;

export type StudyPaneVisibility = {
  volume: boolean;
  rsi: boolean;
  atr: boolean;
  macd: boolean;
};

/** Show or hide indicator panes under price. Hidden panes keep their series. */
export function applyStudyPanes(chart: IChartApi, visible: StudyPaneVisibility) {
  while (chart.panes().length < 5) chart.addPane(true);
  const panes = chart.panes();
  const slots: { index: number; on: boolean; stretch: number }[] = [
    { index: studyPaneIndex.price, on: true, stretch: studyPaneStretch.price },
    { index: studyPaneIndex.volume, on: visible.volume, stretch: studyPaneStretch.volume },
    { index: studyPaneIndex.rsi, on: visible.rsi, stretch: studyPaneStretch.rsi },
    { index: studyPaneIndex.atr, on: visible.atr, stretch: studyPaneStretch.atr },
    { index: studyPaneIndex.macd, on: visible.macd, stretch: studyPaneStretch.macd },
  ];
  const shown = slots.filter((slot) => slot.on);
  for (const slot of slots) {
    const pane = panes[slot.index];
    if (!pane) continue;
    if (shown.length === 1) {
      pane.setVisible(slot.index === studyPaneIndex.price);
      if (slot.index === studyPaneIndex.price) pane.setStretchFactor(1);
      continue;
    }
    pane.setVisible(slot.on);
    if (slot.on) pane.setStretchFactor(slot.stretch);
  }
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