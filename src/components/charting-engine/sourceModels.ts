import type { ChartLevel } from "@/components/chart/TradingChart";
import { isEodStale } from "@/lib/freshness";
import { loopStrategyGate } from "@/lib/loopBookMtm";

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
  levels: ChartLevel[];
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
  hasSummary: boolean;
  malformed: boolean;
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
  priceStatus: "fresh" | "stale" | "unknown";
  priceReason: string | null;
  levels: ChartLevel[];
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
  levels: ChartLevel[];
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
  asOfDate: string | null;
  equity: number | null;
  deployedPct: number | null;
  openRiskPct: number | null;
  names: number | null;
  status: string | null;
  stale: boolean | null;
  staleReason: string | null;
};

export type LoopDeskModel = {
  asOfDate: string | null;
  signalsAsOfDate: string | null;
  hasSignalSnapshot: boolean;
  stale: boolean;
  malformed: boolean;
  signalSuppressionReason: string | null;
  sectionErrors: {
    positions: boolean;
    xsPositions: boolean;
    orders: boolean;
    signals: boolean;
  };
  headline: string | null;
  summaries: {
    donchian: LoopSummaryModel | null;
    xs: LoopSummaryModel | null;
  };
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
const invalidRows = (value: unknown, key: "ticker" | "symbol") =>
  Array.isArray(value) &&
  value.some((item) => !isRecord(item) || symbol(item[key]) === null);
const invalidOptionalRecord = (value: unknown) =>
  value !== undefined && value !== null && !isRecord(value);
const maxDate = (values: Array<string | null>): string | null => {
  const dates = values.filter((value): value is string => value !== null);
  return dates.length ? dates.sort().at(-1) ?? null : null;
};

function level(
  price: number | null,
  title: string,
  color: string,
  dashed = false
): ChartLevel[] {
  return price == null || price <= 0
    ? []
    : [{ price, title, color, ...(dashed ? { dashed: true } : {}) }];
}

function orbLevels(row: UnknownRecord, visible: boolean): ChartLevel[] {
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
  const rootIsRecord = isRecord(payload);
  const root = record(payload);
  const hasSummary = isRecord(root.summary);
  const summary = record(root.summary);
  const asOfDate = text(summary.asOfDate);
  const sessionDate = text(summary.sessionDate);
  const stale = root.stale !== false;
  const visibleLevels = !stale && sessionDate !== null;
  const malformed =
    !rootIsRecord ||
    invalidOptionalRecord(root.summary) ||
    !Array.isArray(root.watch) ||
    !Array.isArray(root.orders) ||
    invalidRows(root.watch, "ticker") ||
    invalidRows(root.orders, "ticker") ||
    (root.stale !== undefined && typeof root.stale !== "boolean");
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
  const orders = stale
    ? []
    : records(root.orders).flatMap((raw, index): OrbOrderModel[] => {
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
    hasSummary,
    malformed,
    headline: text(root.headline),
    names: number(summary.names),
    breakouts: number(summary.breakouts),
    rows,
    orders,
  };
}

function loopSummary(
  value: unknown,
  names: number | null,
  staleFallback: boolean,
  now: Date
): LoopSummaryModel | null {
  if (!isRecord(value)) return null;
  const asOfDate = text(value.asOfDate);
  const stale =
    typeof value.stale === "boolean"
      ? value.stale
      : staleFallback || isEodStale(asOfDate, now);
  return {
    asOfDate,
    equity: number(value.equity),
    deployedPct: number(value.deployedPct),
    openRiskPct: number(value.openRiskPct),
    names,
    status: text(value.status),
    stale,
    staleReason:
      text(value.staleReason) ??
      (stale ? `Snapshot ${asOfDate ?? "date unknown"} is stale.` : null),
  };
}

function loopPosition(
  raw: UnknownRecord,
  sleeve: "donchian" | "xs",
  sessionDate: string | null,
  sleeveStale: boolean,
  now: Date
): LoopPositionModel | null {
  const ticker = symbol(raw.ticker);
  if (!ticker) return null;
  const entry = number(raw.entry);
  const stop = number(raw.stop);
  const priceAsOfDate = text(raw.priceAsOfDate);
  const explicitStatus = text(raw.priceStatus);
  const priceStatus: LoopPositionModel["priceStatus"] =
    sleeveStale
      ? "stale"
      : explicitStatus === "fresh" ||
          explicitStatus === "stale" ||
          explicitStatus === "unknown"
        ? explicitStatus
        : !priceAsOfDate
          ? "unknown"
          : isEodStale(priceAsOfDate, now)
            ? "stale"
            : "fresh";
  const priceReason =
    text(raw.priceReason) ??
    (priceStatus === "unknown"
      ? "No market bar is available for this symbol."
      : priceStatus === "stale"
        ? `Price ${priceAsOfDate ?? "date unknown"} is stale.`
        : null);
  const levelsVisible = !sleeveStale && priceStatus === "fresh";
  return {
    id: `${sleeve}-${ticker}`,
    symbol: ticker,
    companyName: text(raw.companyName) ?? undefined,
    sleeve,
    referencePrice: priceStatus === "fresh" ? number(raw.last) ?? entry : null,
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
    priceAsOfDate,
    priceStatus,
    priceReason,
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

export function parseLoopPayload(
  payload: unknown,
  now: Date | string = new Date()
): LoopDeskModel {
  const nowDate =
    typeof now === "string"
      ? new Date(`${now.slice(0, 10)}T17:00:00-05:00`)
      : now;
  const rootIsRecord = isRecord(payload);
  const root = record(payload);
  const summary = record(root.summary);
  const asOfDate = text(summary.asOfDate);
  const stale = root.stale !== false;
  const xs = record(root.xs);
  const xsSummary = record(xs.summary);
  const xsAsOfDate = text(xsSummary.asOfDate);
  const strategyRoot = record(root.strategy);
  const strategy = record(strategyRoot.donchianVwap);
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

  const strategyGate = loopStrategyGate(
    strategyAsOf,
    strategyKnownOn ?? strategyAsOf,
    nowDate
  );
  const explicitStrategySuppressed = strategy.suppressed === true;
  const rootSignalsSuppressed = root.signalsSuppressed === true;
  const signalRows = [...entries, ...exits].filter(
    (signal) =>
      !loopStrategyGate(signal.asOf, signal.knownOn, nowDate).suppressed
  );
  const signalsSuppressed =
    rootSignalsSuppressed ||
    explicitStrategySuppressed ||
    strategyGate.suppressed;
  const signals = signalsSuppressed ? [] : signalRows;
  const rootError = !rootIsRecord;
  const positionsError =
    rootError ||
    invalidOptionalRecord(root.summary) ||
    (root.book !== undefined &&
      (!Array.isArray(root.book) || invalidRows(root.book, "ticker")));
  const xsPositionsError =
    rootError ||
    invalidOptionalRecord(root.xs) ||
    (isRecord(root.xs) &&
      (invalidOptionalRecord(root.xs.summary) ||
        (root.xs.book !== undefined &&
          (!Array.isArray(root.xs.book) ||
            invalidRows(root.xs.book, "ticker")))));
  const ordersError =
    rootError ||
    (root.orders !== undefined &&
      (!Array.isArray(root.orders) || invalidRows(root.orders, "ticker")));
  const signalsError =
    rootError ||
    (root.strategy !== undefined &&
      (!isRecord(root.strategy) ||
        !isRecord(strategyRoot.donchianVwap) ||
        (strategy.entryCandidates !== undefined &&
          (!Array.isArray(strategy.entryCandidates) ||
            invalidRows(strategy.entryCandidates, "symbol"))) ||
        (strategy.exitHints !== undefined &&
          (!Array.isArray(strategy.exitHints) ||
            invalidRows(strategy.exitHints, "symbol")))));
  const sectionErrors = {
    positions: positionsError,
    xsPositions: xsPositionsError,
    orders: ordersError,
    signals: signalsError,
  };
  const malformed =
    Object.values(sectionErrors).some(Boolean) ||
    (root.stale !== undefined && typeof root.stale !== "boolean") ||
    (root.signalsSuppressed !== undefined &&
      typeof root.signalsSuppressed !== "boolean");
  const donchianRows = records(root.book).flatMap((raw) => {
    const row = loopPosition(raw, "donchian", asOfDate, stale, nowDate);
    return row ? [row] : [];
  });
  const xsRowsRaw = records(xs.book);
  const xsSummaryModel = loopSummary(
    xs.summary,
    Array.isArray(xs.book) ? xsRowsRaw.length : number(xsSummary.names),
    false,
    nowDate
  );
  const xsStale = xsSummaryModel?.stale !== false;
  const xsRows = xsRowsRaw.flatMap((raw) => {
    const row = loopPosition(raw, "xs", xsAsOfDate, xsStale, nowDate);
    return row ? [row] : [];
  });

  return {
    asOfDate,
    signalsAsOfDate: maxDate(signals.map((signal) => signal.asOf)) ?? strategyAsOf,
    hasSignalSnapshot: isRecord(strategyRoot.donchianVwap),
    stale,
    malformed,
    signalSuppressionReason: signalsSuppressed
      ? text(strategy.reason) ??
        (rootSignalsSuppressed
          ? "Loop signals are suppressed."
          : strategyGate.reason)
      : null,
    sectionErrors,
    headline: text(root.headline),
    summaries: {
      donchian: loopSummary(
        root.summary,
        Array.isArray(root.book) ? donchianRows.length : number(summary.names),
        stale,
        nowDate
      ),
      xs: xsSummaryModel,
    },
    positions: {
      donchian: donchianRows,
      xs: xsRows,
    },
    orders: stale || rootSignalsSuppressed
      ? []
      : records(root.orders).flatMap((raw, index) => {
          const row = loopOrder(raw, index, asOfDate, true);
          return row ? [row] : [];
        }),
    signals,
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
