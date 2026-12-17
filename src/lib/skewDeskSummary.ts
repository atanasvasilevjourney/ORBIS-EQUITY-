/** Lightweight skew module metrics (no vol surface payloads). */

export type SkewNameMetric = {
  symbol: string;
  atm_iv: number | null;
  weekend_ratio: number | null;
};

export type SkewDeskMetrics = {
  avgAtmIv: number | null;
  weekendRichest: string | null;
};

function avg(xs: number[]): number | null {
  return xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null;
}

export function skewMetricsFromNames(rows: SkewNameMetric[]): SkewDeskMetrics {
  const atm = rows.map((n) => n.atm_iv).filter((v): v is number => v != null);
  const richest = rows.reduce<SkewNameMetric | null>((best, n) => {
    if (n.weekend_ratio == null) return best;
    if (!best || Math.abs(n.weekend_ratio) > Math.abs(best.weekend_ratio ?? 0)) return n;
    return best;
  }, null);

  return {
    avgAtmIv: avg(atm),
    weekendRichest: richest?.symbol ?? null,
  };
}