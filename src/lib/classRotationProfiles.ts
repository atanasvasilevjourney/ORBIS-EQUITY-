/**
 * Risk profiles for the class rotation paper book (Investor / Quant style).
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
    title: "High appetite",
    toggleLabel: "Quant",
    tagline:
      "Equal slots, same-close fills, and up to 90% in one trending class. Higher paper upside; deeper drawdowns.",
    execution: "Signal and fill at the same close · 5 bps per side",
    sizing: "Equal slot (trend full, fading half)",
    caps: "No BTC sleeve cap · multi-class 50% each",
  },
  conservative: {
    id: "conservative",
    title: "Safe exposure",
    toggleLabel: "Investor",
    tagline:
      "EWMAC-weighted sleeves, next-session fills, BTC capped at 20%, every class at 50%. Idle cash earns BIL.",
    execution: "Signal at close · fill next session · 10 bps ETFs · 22.5 bps BTC",
    sizing: "EWMAC strength (fading at half strength)",
    caps: "20% BTC · 50% any class",
  },
};

/** ~10y research ending equity (legacy vs combined), not live marks. */
export const CLASS_RESEARCH_BENCHMARKS = {
  window: "~10y paper backtest",
  aggressive: {
    equityEnd: 908_969,
    cagr: 0.2476,
    sharpe: 1.552,
    maxDrawdown: -0.1808,
    rebalances: 493,
  },
  conservative: {
    equityEnd: 448_553,
    cagr: 0.1695,
    sharpe: 1.323,
    maxDrawdown: -0.1362,
    rebalances: 440,
  },
  spyBuyHold: {
    equityEnd: 376_139,
    cagr: 0.142,
    maxDrawdown: -0.3374,
  },
} as const;

export const CLASS_PROFILE_STORAGE_KEY = "orbis-class-risk-profile-v1";