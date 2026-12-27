/** EMA200 edge rules — keep aligned with pipeline/ema200_scanner/rules and watchlist.py */

export const EMA_STRUCTURE_LABELS = {
  "21_EMA_BASE": "21-EMA Base",
  "8_EMA_SURF": "8-EMA Surf",
  FIRST_8_EMA_PULLBACK: "First 8-EMA Pullback",
} as const;

export type EmaStructureState = keyof typeof EMA_STRUCTURE_LABELS | null;

export type Ema200EdgeConfirmOpts = {
  requireQualityBundle: boolean;
  legacyReversalOnly: boolean;
};

export const EMA200_EDGE_DEFAULTS: Ema200EdgeConfirmOpts = {
  requireQualityBundle: true,
  legacyReversalOnly: false,
};

function truthy(v: unknown): boolean {
  return v === true || v === "t" || v === "true" || v === 1 || v === "1";
}

export function structureLabel(state: string | null | undefined): string | null {
  if (!state) return null;
  return EMA_STRUCTURE_LABELS[state as keyof typeof EMA_STRUCTURE_LABELS] ?? state;
}

export function confirmedTrigger(
  row: {
    confirm_reversal?: boolean | string | null;
    crossover_retest?: boolean | string | null;
    confirm_quality?: boolean | string | null;
  },
  opts: Partial<Ema200EdgeConfirmOpts> = {}
): boolean {
  const th = { ...EMA200_EDGE_DEFAULTS, ...opts };
  const reversal = truthy(row.confirm_reversal);
  const crossover = truthy(row.crossover_retest);
  if (th.legacyReversalOnly) return reversal;
  if (!th.requireQualityBundle) return reversal || crossover;
  if (!truthy(row.confirm_quality)) return false;
  return reversal || crossover;
}