import { describe, expect, it } from "vitest";
import { buildScreenerRow } from "@/lib/screenerEnrich";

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
        f_ewmac: 1.2,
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
    expect(withZ.fEwmac).toBeNull();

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
