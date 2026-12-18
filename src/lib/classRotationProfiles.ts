/**
 * Risk profiles for the class rotation paper book (Safe / High risk).
 * Research benchmarks come from pipeline/research/class_rotation_backtest.json.
 */
export type ClassRiskProfile = "conservative" | "aggressive";

export type ClassProfileMeta = {
  id: ClassRiskProfile;
  /** UI label — high risk appetite */
  title: string;
  /** Short subtitle on the mode toggle */
  toggleLabel: string;
  tagline: string;
  execution: string;
  sizing: string;
  caps: string;
};

export const CLASS_RISK_PROFILES: Record<ClassRiskProfile, ClassProfileMeta> = {
  aggressive: {
    id: "aggressive",
    title: "High risk",
    toggleLabel: "High risk",
    tagline:
      "Equal slots, same-close fills, and up to 90% in one trending class. Higher paper upside; deeper drawdowns.",
    execution: "Signal and fill at the same close · 5 bps per side",
    sizing: "Equal slot (trend full, fading half)",
    caps: "No BTC sleeve cap · multi-class 50% each",
  },
  conservative: {
    id: "conservative",
    title: "Safe",
    toggleLabel: "Safe",
    tagline:
      "EWMAC-weighted sleeves, next-session fills, BTC capped at 20%, every class at 50%. Idle cash earns BIL.",
    execution: "Signal at close · fill next session · 10 bps ETFs · 22.5 bps BTC",
    sizing: "EWMAC strength (fading at half strength)",
    caps: "20% BTC · 50% any class",
  },
};

/** Fair-window research (pipeline/research/class_rotation_backtest.json → comparison.fair_window). */
export const CLASS_RESEARCH_BENCHMARKS = {
  start: "2017-05-09",
  end: "2026-12-18",
  window: "2017-05-09 → 2026-12-18",
  aggressive: {
    equityEnd: 756_532,
    cagr: 0.2349,
    sharpe: 1.497,
    volatility: 0.1483,
    maxDrawdown: -0.1808,
    rebalances: 468,
    costsUsd: 38_817,
  },
  conservative: {
    equityEnd: 448_627,
    cagr: 0.1695,
    sharpe: 1.324,
    volatility: 0.1241,
    maxDrawdown: -0.1362,
    rebalances: 440,
    costsUsd: 37_609,
  },
  spyBuyHold: {
    equityEnd: 352_009,
    cagr: 0.1402,
    sharpe: 0.801,
    volatility: 0.1855,
    maxDrawdown: -0.3374,
    rebalances: 1,
    costsUsd: 100,
  },
} as const;

export const CLASS_PROFILE_STORAGE_KEY = "orbis-class-risk-profile-v1";