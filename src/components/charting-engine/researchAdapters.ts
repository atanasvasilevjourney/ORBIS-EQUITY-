import type { ChartLevel } from "@/components/chart/TradingChart";
import { isSnapshotStale } from "@/lib/freshness";

type JsonRecord = Record<string, unknown>;

export const RAW_CLOSES_NOTE = "Research uses raw closes.";
export const ANALYSIS_FALLBACK = "Use Watchlist for names outside the analysis universe.";

export type AnalysisSort = "composite" | "vote" | "ticker";

export type BiasIdea = {
  id: number;
  side: string;
  entry: number;
  target: number;
  stop: number;
  rr: number | null;
  kind: string;
  label: string;
};

export type BiasScenario = { dir: "up" | "down"; text: string };

export type BiasName = {
  ticker: string;
  priceAsOf: string | null;
  companyName: string;
  last: number | null;
  bias: string | null;
  confidence: string | null;
  vote: string | null;
  buyCount: number | null;
  sellCount: number | null;
  atr: number | null;
  rsi: number | null;
  sma20: number | null;
  sma50: number | null;
  rangeLo: number | null;
  rangeHi: number | null;
  levels: unknown[];
  ideas: BiasIdea[];
  scenarios: BiasScenario[];
  rationale: string | null;
};

export type AnalysisName = {
  ticker: string;
  priceAsOf: string | null;
  companyName: string;
  last: number | null;
  sma50: number | null;
  sma100: number | null;
  sma200: number | null;
  ema20: number | null;
  ema50: number | null;
  ema100: number | null;
  macd: number | null;
  rsi: number | null;
  lrM: number | null;
  lrCode: number | null;
  lrDesc: string | null;
  mavgLongCode: number | null;
  mavgLongDesc: string | null;
  mavgMidCode: number | null;
  mavgMidDesc: string | null;
  dtCode: number | null;
  dtDesc: string | null;
  macdCode: number | null;
  macdDesc: string | null;
  rsiCode: number | null;
  rsiDesc: string | null;
  vote: string | null;
  buyCount: number | null;
  sellCount: number | null;
  holdCount: number | null;
  compositeScore: number | null;
  fScore: number | null;
  pe: number | null;
};

type Desk<T> = {
  summary: { asOfDate: string | null } | null;
  /** Latest verified raw-close bar date across names (canonical price tape). */
  pricesAsOf: string | null;
  names: T[];
  headline: string | null;
  stale: boolean;
  signalsSuppressed: boolean;
};

export type BiasDesk = Desk<BiasName>;
export type AnalysisDesk = Desk<AnalysisName>;

export type ResearchRow<T> = {
  id: string;
  symbol: string;
  companyName?: string;
  levels?: ChartLevel[];
  referencePrice: number | null;
  sessionDate: string | null;
  primary: string;
  secondary: string;
  research: T;
};

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function number(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function positiveNumber(value: unknown): number | null {
  const parsed = number(value);
  return parsed != null && parsed > 0 ? parsed : null;
}

function matchedPriceDate(row: JsonRecord): string | null {
  const date = text(row.priceAsOf);
  return row.priceVerified === true && positiveNumber(row.last) && !isSnapshotStale(date) ? date : null;
}

function signalCode(value: unknown): number | null {
  return value === 1 || value === 2 || value === 3 ? value : null;
}

function summary(value: unknown): { asOfDate: string | null } | null {
  if (!isRecord(value)) return null;
  return { asOfDate: text(value.asOfDate)?.slice(0, 10) ?? null };
}

function compact(value: string): string {
  return value.length <= 28 ? value : `${value.slice(0, 27)}…`;
}

function price(value: number | null): string {
  return value == null ? "—" : value.toFixed(2);
}

function readBiasIdea(value: unknown): BiasIdea | null {
  if (!isRecord(value)) return null;
  const id = positiveNumber(value.id);
  const side = text(value.side)?.toUpperCase();
  const entry = positiveNumber(value.entry);
  const target = positiveNumber(value.target);
  const stop = positiveNumber(value.stop);
  if (id == null || (side !== "LONG" && side !== "SHORT") || entry == null || target == null || stop == null) {
    return null;
  }
  const validGeometry = side === "LONG" ? stop < entry && entry < target : target < entry && entry < stop;
  if (!validGeometry) return null;
  return {
    id,
    side,
    entry,
    target,
    stop,
    rr: positiveNumber(value.rr),
    kind: text(value.kind) ?? "",
    label: text(value.label) ?? `${entry} → ${target}`,
  };
}

function readBiasName(value: unknown): BiasName | null {
  if (!isRecord(value)) return null;
  const ticker = text(value.ticker)?.toUpperCase();
  if (!ticker) return null;

  const ideas = Array.isArray(value.ideas)
    ? value.ideas.flatMap((idea): BiasIdea[] => {
        const parsed = readBiasIdea(idea);
        return parsed ? [parsed] : [];
      })
    : [];
  const scenarios = Array.isArray(value.scenarios)
    ? value.scenarios.flatMap((scenario): BiasScenario[] => {
        if (!isRecord(scenario)) return [];
        const scenarioText = text(scenario.text);
        const dir = text(scenario.dir)?.toLowerCase();
        if (!scenarioText || (dir !== "up" && dir !== "down")) return [];
        return [{ dir, text: scenarioText }];
      })
    : [];

  return {
    ticker,
    priceAsOf: matchedPriceDate(value),
    companyName: text(value.companyName) ?? "",
    last: positiveNumber(value.last),
    bias: text(value.bias)?.toUpperCase() ?? null,
    confidence: text(value.confidence)?.toUpperCase() ?? null,
    vote: vote(value.vote),
    buyCount: number(value.buyCount),
    sellCount: number(value.sellCount),
    atr: positiveNumber(value.atr),
    rsi: number(value.rsi),
    sma20: positiveNumber(value.sma20),
    sma50: positiveNumber(value.sma50),
    rangeLo: positiveNumber(value.rangeLo),
    rangeHi: positiveNumber(value.rangeHi),
    levels: Array.isArray(value.levels) ? value.levels : [],
    ideas,
    scenarios,
    rationale: text(value.rationale),
  };
}

function vote(value: unknown): string | null {
  const label = text(value)?.toUpperCase();
  if (label === "BUY" || label === "SELL" || label === "HOLD") return label;
  return null;
}

function readAnalysisName(value: unknown): AnalysisName | null {
  if (!isRecord(value)) return null;
  const ticker = text(value.ticker)?.toUpperCase();
  if (!ticker) return null;

  return {
    ticker,
    priceAsOf: matchedPriceDate(value),
    companyName: text(value.companyName) ?? "",
    last: positiveNumber(value.last),
    sma50: positiveNumber(value.sma50),
    sma100: positiveNumber(value.sma100),
    sma200: positiveNumber(value.sma200),
    ema20: positiveNumber(value.ema20),
    ema50: positiveNumber(value.ema50),
    ema100: positiveNumber(value.ema100),
    macd: number(value.macd),
    rsi: number(value.rsi),
    lrM: number(value.lrM),
    lrCode: signalCode(value.lrCode),
    lrDesc: text(value.lrDesc),
    mavgLongCode: signalCode(value.mavgLongCode),
    mavgLongDesc: text(value.mavgLongDesc),
    mavgMidCode: signalCode(value.mavgMidCode),
    mavgMidDesc: text(value.mavgMidDesc),
    dtCode: signalCode(value.dtCode),
    dtDesc: text(value.dtDesc),
    macdCode: signalCode(value.macdCode),
    macdDesc: text(value.macdDesc),
    rsiCode: signalCode(value.rsiCode),
    rsiDesc: text(value.rsiDesc),
    vote: vote(value.vote),
    buyCount: number(value.buyCount),
    sellCount: number(value.sellCount),
    holdCount: number(value.holdCount),
    compositeScore: number(value.compositeScore),
    fScore: number(value.fScore),
    pe: number(value.pe),
  };
}

function latestVerifiedPriceDate(names: { priceAsOf: string | null }[]): string | null {
  let latest: string | null = null;
  for (const name of names) {
    const date = name.priceAsOf;
    if (!date || isSnapshotStale(date)) continue;
    if (!latest || date > latest) latest = date;
  }
  return latest;
}

function readDesk<T extends { priceAsOf: string | null }>(
  value: unknown,
  readName: (row: unknown) => T | null,
): Desk<T> | null {
  if (!isRecord(value) || !Array.isArray(value.names)) return null;
  const run = summary(value.summary);
  const names = value.names.flatMap((row) => {
    const parsed = readName(row);
    return parsed ? [parsed] : [];
  });
  const pricesAsOf = latestVerifiedPriceDate(names);
  return {
    summary: run,
    pricesAsOf,
    names,
    headline: text(value.headline),
    // Missing freshness metadata is treated as stale so overlays fail closed.
    stale: value.stale !== false || isSnapshotStale(run?.asOfDate),
    signalsSuppressed: value.signalsSuppressed === true,
  };
}

export function readBiasDesk(value: unknown): BiasDesk | null {
  return readDesk(value, readBiasName);
}

export function readAnalysisDesk(value: unknown): AnalysisDesk | null {
  return readDesk(value, readAnalysisName);
}

export function researchDeskStatus(desk: Pick<Desk<unknown>, "headline" | "stale" | "signalsSuppressed">) {
  const suppressed = desk.stale || desk.signalsSuppressed;
  return {
    headline: desk.headline,
    suppressed,
    status: desk.stale
      ? "Signals suppressed — stale snapshot."
      : desk.signalsSuppressed
        ? "Signals suppressed by source."
        : "Snapshot observations.",
  };
}

export function ideaLevels(name: { levels?: unknown; ideas?: unknown } | null): ChartLevel[] {
  if (!name) return [];
  const levels = Array.isArray(name.levels) ? name.levels : [];
  const ideas = Array.isArray(name.ideas) ? name.ideas : [];
  const output: ChartLevel[] = [];

  for (const value of levels) {
    if (!isRecord(value)) continue;
    const levelPrice = positiveNumber(value.price);
    if (levelPrice == null) continue;
    const kind = text(value.kind) ?? "";
    output.push({
      price: levelPrice,
      title: text(value.label) ?? (kind || "level"),
      color: kind === "or" ? "var(--accent-info)" : "var(--text-muted)",
      dashed: kind === "ma" || kind === "pivot",
    });
  }

  for (const value of ideas) {
    const idea = readBiasIdea(value);
    if (!idea) continue;
    const { id, side, entry, target, stop } = idea;
    output.push(
      { price: entry, title: `idea ${id} ${side} @ ${entry}`, color: "var(--accent-warning)" },
      {
        price: target,
        title: `idea ${id} target ${target}`,
        color: side === "LONG" ? "var(--accent-bull)" : "var(--accent-bear)",
      },
      {
        price: stop,
        title: `idea ${id} stop ${stop}`,
        color: side === "LONG" ? "var(--accent-bear)" : "var(--accent-bull)",
      },
    );
  }
  return output;
}

export function buildBiasRows(desk: BiasDesk, side: "LONG" | "ALL"): ResearchRow<BiasName>[] {
  const gated = desk.stale || desk.signalsSuppressed;
  return desk.names
    .filter((name) => side === "ALL" || name.bias === "LONG")
    .map((name) => {
      const suppressed = gated || !name.priceAsOf;
      const research = suppressed
        ? {
            ...name,
            bias: null,
            confidence: null,
            vote: null,
            buyCount: null,
            sellCount: null,
            ideas: [],
            scenarios: [],
            rationale: null,
          }
        : name;
      return {
        id: name.ticker,
        symbol: name.ticker,
        companyName: name.companyName || undefined,
        levels: suppressed ? [] : ideaLevels(name),
        referencePrice: name.last,
        sessionDate: name.priceAsOf,
        primary: gated ? "STALE" : !name.priceAsOf ? "UNVERIFIED" : name.bias ?? "—",
        secondary: compact(
          `Snap ${price(name.last)} · RSI ${name.rsi == null ? "—" : name.rsi.toFixed(1)}`,
        ),
        research,
      };
    });
}

function codeLetter(code: number | null): string {
  return code === 2 ? "B" : code === 1 ? "S" : code === 3 ? "H" : "—";
}

function analysisComparator(sort: AnalysisSort) {
  return (a: AnalysisName, b: AnalysisName) => {
    if (sort === "composite") {
      if (a.compositeScore == null && b.compositeScore != null) return 1;
      if (a.compositeScore != null && b.compositeScore == null) return -1;
      const scoreDelta = (b.compositeScore ?? 0) - (a.compositeScore ?? 0);
      if (scoreDelta) return scoreDelta;
    }
    if (sort === "vote") {
      const rank = (value: string | null) =>
        value === "BUY" ? 0 : value === "HOLD" ? 1 : value === "SELL" ? 2 : 3;
      const voteDelta = rank(a.vote) - rank(b.vote);
      if (voteDelta) return voteDelta;
    }
    return a.ticker.localeCompare(b.ticker);
  };
}

export function buildAnalysisRows(
  desk: AnalysisDesk,
  search: string,
  sort: AnalysisSort = "composite",
): ResearchRow<AnalysisName>[] {
  const query = search.trim().toUpperCase();
  const gated = desk.stale || desk.signalsSuppressed;
  return [...desk.names]
    .filter((name) => !query || name.ticker.includes(query) || name.companyName.toUpperCase().includes(query))
    .sort(analysisComparator(sort))
    .map((name) => {
      const suppressed = gated || !name.priceAsOf;
      const research = suppressed
        ? {
            ...name,
            vote: null,
            buyCount: null,
            sellCount: null,
            holdCount: null,
            lrCode: null,
            lrDesc: null,
            mavgLongCode: null,
            mavgLongDesc: null,
            mavgMidCode: null,
            mavgMidDesc: null,
            dtCode: null,
            dtDesc: null,
            macdCode: null,
            macdDesc: null,
            rsiCode: null,
            rsiDesc: null,
          }
        : name;
      return {
        id: name.ticker,
        symbol: name.ticker,
        companyName: name.companyName || undefined,
        referencePrice: name.last,
        sessionDate: name.priceAsOf,
        primary: gated ? "STALE" : !name.priceAsOf ? "UNVERIFIED" : name.vote ?? "—",
        secondary: compact(
          `C${name.compositeScore == null ? "—" : Math.round(name.compositeScore)} · RSI ${codeLetter(research.rsiCode)} · MACD ${codeLetter(research.macdCode)}`,
        ),
        research,
      };
    });
}
