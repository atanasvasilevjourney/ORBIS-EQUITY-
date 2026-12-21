import { describe, expect, it, vi } from "vitest";
import { applyStudyPanes, linkTimeScales } from "@/lib/lightweightChartHost";

describe("linkTimeScales", () => {
  it("mirrors the primary pane range onto the secondary pane", () => {
    const range = { from: 2, to: 20 };
    const primaryScale = {
      getVisibleLogicalRange: vi.fn(() => range),
      setVisibleLogicalRange: vi.fn(),
      subscribeVisibleLogicalRangeChange: vi.fn(),
      unsubscribeVisibleLogicalRangeChange: vi.fn(),
    };
    const secondaryScale = {
      getVisibleLogicalRange: vi.fn(() => null),
      setVisibleLogicalRange: vi.fn(),
      subscribeVisibleLogicalRangeChange: vi.fn(),
      unsubscribeVisibleLogicalRangeChange: vi.fn(),
    };
    const primary = { timeScale: () => primaryScale };
    const secondary = { timeScale: () => secondaryScale };

    linkTimeScales(primary as never, secondary as never);
    expect(secondaryScale.setVisibleLogicalRange).toHaveBeenCalledWith(range);
  });
});

describe("applyStudyPanes", () => {
  it("adds fixed slots and hides studies that are off", () => {
    const pane = () => ({
      setStretchFactor: vi.fn(),
      setVisible: vi.fn(),
    });
    const panes = [pane()];
    const chart = {
      panes: vi.fn(() => panes),
      addPane: vi.fn(() => {
        panes.push(pane());
        return panes.at(-1);
      }),
    };

    applyStudyPanes(chart as never, { volume: true, rsi: false, atr: true, macd: true });
    expect(chart.addPane).toHaveBeenCalledTimes(4);
    expect(panes[0].setStretchFactor).toHaveBeenCalledWith(64);
    expect(panes[1].setVisible).toHaveBeenCalledWith(true);
    expect(panes[2].setVisible).toHaveBeenCalledWith(false);
    expect(panes[3].setVisible).toHaveBeenCalledWith(true);
    expect(panes[4].setVisible).toHaveBeenCalledWith(true);
  });
});