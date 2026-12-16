import { describe, expect, it, vi } from "vitest";
import { linkTimeScales } from "@/lib/lightweightChartHost";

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