export type ChartLevelModel = {
  price: number;
  title: string;
  color: string;
  dashed?: boolean;
};

export type OrbRowModel = {
  id: string;
  symbol: string;
  companyName?: string;
  sessionDate: string | null;
  referencePrice: number | null;
  gapPct: number | null;
  open: number | null;
  orHigh: number | null;
  orLow: number | null;
  status: string;
  entry: number | null;
  stop: number | null;
  takeProfit: number | null;
  shares: number | null;
  rMultiple: number | null;
  levels: ChartLevelModel[];
};

export type OrbOrderModel = {
  id: string;
  symbol: string;
  action: string;
  type: string;
  shares: number | null;
  limitPrice: number | null;
  stopPrice: number | null;
  takeProfit: number | null;
  reason: string | null;
};

export type OrbDeskModel = {
  asOfDate: string | null;
  sessionDate: string | null;
  stale: boolean;
  headline: string | null;
  names: number | null;
  breakouts: number | null;
  rows: OrbRowModel[];
  orders: OrbOrderModel[];
};

export type LoopPositionModel = {
  id: string;
  symbol: string;
  companyName?: string;
  sleeve: "donchian" | "xs";
  referencePrice: number | null;
  sessionDate: string | null;
  shares: number | null;
  entry: number | null;
  last: number | null;
  stop: number | null;
  riskUsd: number | null;
  sector: string | null;
  reason: string | null;
  rank: number | null;
  rsPct: number | null;
  unrealizedPnlUsd: number | null;
  daysHeld: number | null;
  openedAt: string | null;
  priceAsOfDate: string | null;
  levels: ChartLevelModel[];
};

export type LoopOrderModel = {
  id: string;
  symbol: string;
  action: string;
  type: string;
  shares: number | null;
  limitPrice: number | null;
  fillPrice: number | null;
  riskUsd: number | null;
  reason: string | null;
  createdAt: string | null;
  referencePrice: number | null;
  sessionDate: string | null;
  levels: ChartLevelModel[];
};

export type LoopSignalModel = {
  id: string;
  symbol: string;
  kind: "entry" | "exit";
  score: number | null;
  reason: string | null;
  asOf: string | null;
  knownOn: string | null;
};

export type LoopSummaryModel = {
  equity: number | null;
  deployedPct: number | null;
  openRiskPct: number | null;
  names: number | null;
  status: string | null;
};

export type LoopDeskModel = {
  asOfDate: string | null;
  stale: boolean;
  headline: string | null;
  summary: LoopSummaryModel;
  positions: {
    donchian: LoopPositionModel[];
    xs: LoopPositionModel[];
  };
  orders: LoopOrderModel[];
  signals: LoopSignalModel[];
};

export type LoopSignalSort = "score" | "symbol" | "signal";

type UnknownRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is UnknownRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const record = (value: unknown): UnknownRecord => (isRecord(value) ? value : {});
const records = (value: unknown): UnknownRecord[] =>
  Array.isArray(value) ? value.filter(isRecord) : [];
const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;
const number = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;
const symbol = (value: unknown): string | null => text(value)?.toUpperCase() ?? null;

function level(
  price: number | null,
  title: string,
  color: string,
  dashed = false
): ChartLevelModel[] {
  return price == null ? [] : [{ price, title, color, ...(dashed ? { dashed: true } : {}) }];
}

function orbLevels(row: UnknownRecord, visible: boolean): ChartLevelModel[] {
  if (!visible) return [];
  return [
    ...level(number(row.orHigh), "OR high", "var(--accent-info)"),
    ...level(number(row.orLow), "OR low", "var(--accent-info)", true),
    ...level(number(row.entry), "Entry", "var(--accent-warning)"),
    ...level(number(row.stop), "Stop", "var(--accent-bear)", true),
    ...level(number(row.takeProfit), "Target", "var(--accent-bull)", true),
  ];
}

export function parseOrbPayload(payload: unknown): OrbDeskModel {
  const root = record(payload);
  const summary = record(root.summary);
  const asOfDate = text(summary.asOfDate);
  const sessionDate = text(summary.sessionDate);
  const stale = root.stale !== false;
  const visibleLevels = !stale && sessionDate !== null;
  const rows = records(root.watch).flatMap((raw): OrbRowModel[] => {
    const ticker = symbol(raw.ticker);
    if (!ticker) return [];
    return [{
      id: ticker,
      symbol: ticker,
      companyName: text(raw.companyName) ?? undefined,
      sessionDate,
      referencePrice: number(raw.last),
      gapPct: number(raw.gapPct),
      open: number(raw.open),
      orHigh: number(raw.orHigh),
      orLow: number(raw.orLow),
      status: text(raw.status)?.toUpperCase() ?? "WATCH",
      entry: number(raw.entry),
      stop: number(raw.stop),
      takeProfit: number(raw.takeProfit),
      shares: number(raw.shares),
      rMultiple: number(raw.rMultiple),
      levels: orbLevels(raw, visibleLevels),
    }];
  });
  const orders = records(root.orders).flatMap((raw, index): OrbOrderModel[] => {
    const ticker = symbol(raw.ticker);
    if (!ticker) return [];
    return [{
      id: text(raw.id) ?? `${ticker}-${index}`,
      symbol: ticker,
      action: text(raw.action)?.toUpperCase() ?? "—",
      type: text(raw.type)?.toUpperCase() ?? "—",
      shares: number(raw.shares),
      limitPrice: number(raw.limitPrice),
      stopPrice: number(raw.stopPrice),
      takeProfit: number(raw.takeProfit),
      reason: text(raw.reason),
    }];
  });

  return {
    asOfDate,
    sessionDate,
    stale,
    headline: text(root.headline),
    names: number(summary.names),
    breakouts: number(summary.breakouts),
    rows,
    orders,
  };
}

function loopPosition(
  raw: UnknownRecord,
  sleeve: "donchian" | "xs",
  sessionDate: string | null,
  levelsVisible: boolean
): LoopPositionModel | null {
  const ticker = symbol(raw.ticker);
  if (!ticker) return null;
  const entry = number(raw.entry);
  const stop = number(raw.stop);
  return {
    id: `${sleeve}-${ticker}`,
    symbol: ticker,
    companyName: text(raw.companyName) ?? undefined,
    sleeve,
    referencePrice: number(raw.last) ?? entry,
    sessionDate,
    shares: number(raw.shares),
    entry,
    last: number(raw.last),
    stop,
    riskUsd: number(raw.riskUsd),
    sector: text(raw.sector),
    reason: text(raw.reason),
    rank: number(raw.rank),
    rsPct: number(raw.rsPct),
    unrealizedPnlUsd: number(raw.unrealizedPnlUsd),
    daysHeld: number(raw.daysHeld),
    openedAt: text(raw.openedAt),
    priceAsOfDate: text(raw.priceAsOfDate),
    levels: levelsVisible
      ? [
          ...level(entry, "Entry", "var(--accent-warning)"),
          ...level(stop, "ATR stop", "var(--accent-bear)", true),
        ]
      : [],
  };
}

function loopOrder(
  raw: UnknownRecord,
  index: number,
  sessionDate: string | null,
  levelsVisible: boolean
): LoopOrderModel | null {
  const ticker = symbol(raw.ticker);
  if (!ticker) return null;
  const limitPrice = number(raw.limitPrice);
  const fillPrice = number(raw.fillPrice);
  return {
    id: text(raw.id) ?? `${ticker}-${index}`,
    symbol: ticker,
    action: text(raw.action)?.toUpperCase() ?? "—",
    type: text(raw.type)?.toUpperCase() ?? "—",
    shares: number(raw.shares),
    limitPrice,
    fillPrice,
    riskUsd: number(raw.riskUsd),
    reason: text(raw.reason),
    createdAt: text(raw.createdAt),
    referencePrice: fillPrice ?? limitPrice,
    sessionDate,
    levels: levelsVisible
      ? level(limitPrice, "Limit", "var(--accent-warning)", true)
      : [],
  };
}

export function parseLoopPayload(payload: unknown): LoopDeskModel {
  const root = record(payload);
  const summary = record(root.summary);
  const asOfDate = text(summary.asOfDate);
  const stale = root.stale !== false;
  const xs = record(root.xs);
  const xsSummary = record(xs.summary);
  const xsAsOfDate = text(xsSummary.asOfDate) ?? asOfDate;
  const strategy = record(record(root.strategy).donchianVwap);
  const strategyAsOf = text(strategy.asOf);
  const strategyKnownOn = text(strategy.knownOn);
  const entries = records(strategy.entryCandidates).flatMap((raw, index): LoopSignalModel[] => {
    const ticker = symbol(raw.symbol);
    if (!ticker) return [];
    return [{
      id: `entry-${ticker}-${index}`,
      symbol: ticker,
      kind: "entry",
      score: number(raw.score),
      reason: text(raw.reason),
      asOf: text(raw.asOf) ?? strategyAsOf,
      knownOn: text(raw.knownOn) ?? strategyKnownOn,
    }];
  });
  const exits = records(strategy.exitHints).flatMap((raw, index): LoopSignalModel[] => {
    const ticker = symbol(raw.symbol);
    if (!ticker) return [];
    return [{
      id: `exit-${ticker}-${index}`,
      symbol: ticker,
      kind: "exit",
      score: null,
      reason: text(raw.reason),
      asOf: text(raw.asOf) ?? strategyAsOf,
      knownOn: text(raw.knownOn) ?? strategyKnownOn,
    }];
  });

  return {
    asOfDate,
    stale,
    headline: text(root.headline),
    summary: {
      equity: number(summary.equity),
      deployedPct: number(summary.deployedPct),
      openRiskPct: number(summary.openRiskPct),
      names: number(summary.names),
      status: text(summary.status),
    },
    positions: {
      donchian: records(root.book).flatMap((raw) => {
        const row = loopPosition(raw, "donchian", asOfDate, !stale);
        return row ? [row] : [];
      }),
      xs: records(xs.book).flatMap((raw) => {
        const row = loopPosition(raw, "xs", xsAsOfDate, !stale);
        return row ? [row] : [];
      }),
    },
    orders: records(root.orders).flatMap((raw, index) => {
      const row = loopOrder(raw, index, asOfDate, !stale);
      return row ? [row] : [];
    }),
    signals: [...entries, ...exits],
  };
}

export function sortLoopSignals(
  signals: LoopSignalModel[],
  sort: LoopSignalSort
): LoopSignalModel[] {
  return [...signals].sort((a, b) => {
    if (sort === "symbol") return a.symbol.localeCompare(b.symbol);
    if (sort === "signal") {
      return a.kind.localeCompare(b.kind) || a.symbol.localeCompare(b.symbol);
    }
    return (
      (b.score ?? Number.NEGATIVE_INFINITY) -
        (a.score ?? Number.NEGATIVE_INFINITY) ||
      a.symbol.localeCompare(b.symbol)
    );
  });
}
