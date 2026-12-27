export type CompoundersLayout =
  | "roic"
  | "fcf"
  | "balance"
  | "dupont"
  | "risk"
  | "growth"
  | "dcf"
  | "reverse_dcf";

export const LAYOUT_TABS: { id: CompoundersLayout; label: string }[] = [
  { id: "roic", label: "Compounders (ROIC)" },
  { id: "fcf", label: "FCF Quality" },
  { id: "balance", label: "Balance Sheet" },
  { id: "dupont", label: "DuPont ROE" },
  { id: "risk", label: "Return on Risk" },
  { id: "growth", label: "10Y Growth" },
  { id: "dcf", label: "DCF" },
  { id: "reverse_dcf", label: "Reverse DCF" },
];

export type ColumnDef = {
  key: string;
  label: string;
  fmt?: "pct" | "ratio" | "cap" | "score" | "verdict" | "num" | "bars";
  rankable?: boolean;
};

export const LAYOUT_COLUMNS: Record<CompoundersLayout, ColumnDef[]> = {
  roic: [
    { key: "symbol", label: "TICKER" },
    { key: "roic_latest", label: "ROIC", fmt: "pct", rankable: true },
    { key: "roic_avg_10y", label: "10Y AVG", fmt: "pct", rankable: true },
    { key: "roic_volatility_10y", label: "VOL", fmt: "pct", rankable: true },
    { key: "roic_stability_ratio", label: "STAB R", fmt: "ratio", rankable: true },
    { key: "roic_stability_score", label: "STAB", fmt: "score", rankable: true },
    { key: "history_roic_10y", label: "10Y ROIC", fmt: "bars" },
  ],
  fcf: [
    { key: "symbol", label: "TICKER" },
    { key: "fcf_latest", label: "FCF", fmt: "cap", rankable: true },
    { key: "fcf_margin_latest", label: "FCF MGN", fmt: "pct", rankable: true },
    { key: "fcf_margin_median_10y", label: "10Y MED", fmt: "pct", rankable: true },
    { key: "history_fcf_margin_10y", label: "10Y MGN", fmt: "bars" },
  ],
  balance: [
    { key: "symbol", label: "TICKER" },
    { key: "debt_to_equity", label: "D/E", fmt: "ratio", rankable: true },
    { key: "interest_coverage", label: "INT COV", fmt: "ratio", rankable: true },
    { key: "cash_to_debt", label: "CASH/DEBT", fmt: "ratio", rankable: true },
    { key: "fcf_to_debt", label: "FCF/DEBT", fmt: "ratio", rankable: true },
  ],
  dupont: [
    { key: "symbol", label: "TICKER" },
    { key: "roe_latest", label: "ROE", fmt: "pct", rankable: true },
    { key: "net_profit_margin", label: "NPM", fmt: "pct", rankable: true },
    { key: "asset_turnover", label: "ATO", fmt: "ratio", rankable: true },
    { key: "financial_leverage", label: "LEV", fmt: "ratio", rankable: true },
    { key: "dupont_revenue", label: "REV", fmt: "cap", rankable: true },
  ],
  risk: [
    { key: "symbol", label: "TICKER" },
    { key: "return_on_risk_3y", label: "RoR 3Y", fmt: "ratio", rankable: true },
    { key: "return_on_risk_5y", label: "RoR 5Y", fmt: "ratio", rankable: true },
    { key: "return_on_risk_10y", label: "RoR 10Y", fmt: "ratio", rankable: true },
  ],
  growth: [
    { key: "symbol", label: "TICKER" },
    { key: "revenue_cagr_10y", label: "REV CAGR", fmt: "pct", rankable: true },
    { key: "earnings_cagr_10y", label: "EPS CAGR", fmt: "pct", rankable: true },
    { key: "fcf_cagr_10y", label: "FCF CAGR", fmt: "pct", rankable: true },
    { key: "history_revenue_10y", label: "10Y REV", fmt: "bars" },
  ],
  dcf: [
    { key: "symbol", label: "TICKER" },
    { key: "market_cap", label: "MCAP", fmt: "cap", rankable: true },
    { key: "dcf_value", label: "DCF", fmt: "cap", rankable: true },
    { key: "dcf_margin_of_safety", label: "MOS", fmt: "pct", rankable: true },
    { key: "dcf_growth_rate_used", label: "GROWTH", fmt: "pct", rankable: true },
  ],
  reverse_dcf: [
    { key: "symbol", label: "TICKER" },
    { key: "reverse_dcf_implied_growth", label: "IMPL G", fmt: "pct", rankable: true },
    { key: "reverse_dcf_revenue_cagr", label: "REV CAGR", fmt: "pct", rankable: true },
    { key: "reverse_dcf_spread", label: "SPREAD", fmt: "pct", rankable: true },
    { key: "reverse_dcf_verdict", label: "VERDICT", fmt: "verdict", rankable: true },
  ],
};

export const DEFAULT_RANK_BY: Record<CompoundersLayout, string> = {
  roic: "roic_stability_score",
  fcf: "fcf_margin_median_10y",
  balance: "interest_coverage",
  dupont: "roe_latest",
  risk: "return_on_risk_5y",
  growth: "revenue_cagr_10y",
  dcf: "dcf_margin_of_safety",
  reverse_dcf: "reverse_dcf_spread",
};