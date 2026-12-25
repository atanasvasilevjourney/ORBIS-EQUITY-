import { describe, expect, it } from "vitest";
import { buildScreenerRow, screenerRadarMetrics } from "@/lib/screenerEnrich";

describe("screenerRadarMetrics", () => {
  it("returns rel_volume and f_ewmac independently when split columns exist", () => {
    const m = screenerRadarMetrics({
      symbol: "FISV",
      state: 1,
      quality_rank: 80,
      z_mom: 2,
      rel_volume: 1.289,
      f_ewmac: 0.42,
      z_52: 0,
      breakout_active: true,
      volume_confirmed: false,
      convergence_count: 2,
      state_changed_at: null,
    });
    expect(m.relVolume).toBe(1.289);
    expect(m.fEwmac).toBe(0.42);
  });

  it("legacy rows map f_ewmac to relVolume only", () => {
    const m = screenerRadarMetrics({
      symbol: "FISV",
      state: 1,
      quality_rank: 80,
      z_mom: 2,
      f_ewmac: 1.289,
      z_52: 0,
      breakout_active: true,
      volume_confirmed: false,
      convergence_count: 2,
      state_changed_at: null,
    });
    expect(m.relVolume).toBe(1.289);
    expect(m.fEwmac).toBeNull();
  });
});

describe("buildScreenerRow", () => {
  it("preserves missing radar metrics as null instead of inventing zeros", () => {
    const row = buildScreenerRow(
      {
        symbol: "MSFT",
        state: null,
        quality_rank: null,
        z_mom: null,
        f_ewmac: null,
        z_52: null,
        breakout_active: null,
        volume_confirmed: null,
        kama_regime: null,
        adx: null,
        entry_timing: null,
        convergence_count: null,
        state_changed_at: null,
      },
      {
        company_name: "Microsoft",
        sector: "Technology",
        country: "US",
        exchange: "NASDAQ",
        tier: "us_large",
      },
      undefined,
      undefined,
      {
        orbisScore: null,
        signalSource: "trend_radar",
        strategyAsOf: null,
        hasTrendRadar: false,
      }
    );

    const withZ = buildScreenerRow(
      {
        symbol: "MSFT",
        state: 1,
        quality_rank: 50,
        z_mom: 2.5,
        rel_volume: 1.2,
        f_ewmac: 0.15,
        z_52: 0.5,
        breakout_active: false,
        volume_confirmed: false,
        kama_regime: null,
        adx: null,
        entry_timing: null,
        convergence_count: null,
        state_changed_at: null,
      },
      {
        company_name: "Microsoft",
        sector: "Technology",
        country: "US",
        exchange: "NASDAQ",
        tier: "us_large",
      },
      undefined,
      undefined,
      {
        orbisScore: 80,
        signalSource: "trend_radar",
        strategyAsOf: null,
        hasTrendRadar: true,
      }
    );
    expect(withZ.dayPct).toBeNull();
    expect(withZ.zMom).toBe(2.5);
    expect(withZ.relVolume).toBe(1.2);
    expect(withZ.fEwmac).toBe(0.15);

    expect(row).toMatchObject({
      hasTrendRadar: false,
      state: null,
      rank: null,
      zMom: null,
      fEwmac: null,
      z52: null,
      breakout: null,
      volumeConfirmed: null,
      kamaRegime: null,
      convergence: null,
      dayPct: null,
      dayPctSource: null,
      relVolume: null,
      pctFromHigh: null,
    });
  });
});