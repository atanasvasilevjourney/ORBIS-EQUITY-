import type { ChartLevel } from "@/components/chart/TradingChart";

type JsonRecord = Record<string, unknown>;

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

export type BiasScenario = { dir: string; text: string };

export type BiasName = {
  ticker: string;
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
  vote: string;
  buyCount: number | null;
  sellCount: number | null;
  holdCount: number | null;
  compositeScore: number | null;
  fScore: number | null;
  pe: number | null;
};

type Desk<T> = {
  summary: { asOfDate: string | null } | null;
  names: T[];
  headline: string | null;
  stale: boolean;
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

function summary(value: unknown): { asOfDate: string | null } | null {
  if (!isRecord(value)) return null;
  return { asOfDate: text(value.asOfDate)?.slice(0, 10) ?? null };
}

function compact(value: string): string {
  return value.length <= 28 ? value : `${value.slice(0, 27)}…`;
}

function price(value: number | null): string {
  return value == null ? "—" : `$${value.toFixed(2)}`;
}

function readBiasName(value: unknown): BiasName | null {
  if (!isRecord(value)) return null;
  const ticker = text(value.ticker)?.toUpperCase();
  if (!ticker) return null;

  const ideas = Array.isArray(value.ideas)
    ? value.ideas.flatMap((idea): BiasIdea[] => {
        if (!isRecord(idea)) return [];
        const id = number(idea.id);
        const entry = number(idea.entry);
        const target = number(idea.target);
        const stop = number(idea.stop);
        if (id == null || entry == null || target == null || stop == null) return [];
        return [{
          id,
          side: text(idea.side)?.toUpperCase() ?? "IDEA",
          entry,
          target,
          stop,
          rr: number(idea.rr),
          kind: text(idea.kind) ?? "",
          label: text(idea.label) ?? `${entry} → ${target}`,
        }];
      })
    : [];
  const scenarios = Array.isArray(value.scenarios)
    ? value.scenarios.flatMap((scenario): BiasScenario[] => {
        if (!isRecord(scenario)) return [];
        const scenarioText = text(scenario.text);
        if (!scenarioText) return [];
        return [{ dir: text(scenario.dir) ?? "", text: scenarioText }];
      })
    : [];

  return {
    ticker,
    companyName: text(value.companyName) ?? "",
    last: number(value.last),
    bias: text(value.bias)?.toUpperCase() ?? null,
    confidence: text(value.confidence)?.toUpperCase() ?? null,
    vote: text(value.vote)?.toUpperCase() ?? null,
    buyCount: number(value.buyCount),
    sellCount: number(value.sellCount),
    atr: number(value.atr),
    rsi: number(value.rsi),
    sma20: number(value.sma20),
    sma50: number(value.sma50),
    rangeLo: number(value.rangeLo),
    rangeHi: number(value.rangeHi),
    levels: Array.isArray(value.levels) ? value.levels : [],
    ideas,
    scenarios,
    rationale: text(value.rationale),
  };
}

function vote(value: unknown): string {
  const label = text(value)?.toUpperCase();
  if (label === "BUY" || label === "SELL" || label === "HOLD") return label;
  // The stale analysis API currently emits numeric `3`; it means signals are suppressed.
  if (typeof value === "number") return "HOLD";
  return "—";
}

function readAnalysisName(value: unknown): AnalysisName | null {
  if (!isRecord(value)) return null;
  const ticker = text(value.ticker)?.toUpperCase();
  if (!ticker) return null;

  return {
    ticker,
    companyName: text(value.companyName) ?? "",
    last: number(value.last),
    sma50: number(value.sma50),
    sma100: number(value.sma100),
    sma200: number(value.sma200),
    ema20: number(value.ema20),
    ema50: number(value.ema50),
    ema100: number(value.ema100),
    macd: number(value.macd),
    rsi: number(value.rsi),
    lrM: number(value.lrM),
    lrCode: number(value.lrCode),
    lrDesc: text(value.lrDesc),
    mavgLongCode: number(value.mavgLongCode),
    mavgLongDesc: text(value.mavgLongDesc),
    mavgMidCode: number(value.mavgMidCode),
    mavgMidDesc: text(value.mavgMidDesc),
    dtCode: number(value.dtCode),
    dtDesc: text(value.dtDesc),
    macdCode: number(value.macdCode),
    macdDesc: text(value.macdDesc),
    rsiCode: number(value.rsiCode),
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

function readDesk<T>(value: unknown, readName: (row: unknown) => T | null): Desk<T> | null {
  if (!isRecord(value) || !Array.isArray(value.names)) return null;
  return {
    summary: summary(value.summary),
    names: value.names.flatMap((row) => {
      const parsed = readName(row);
      return parsed ? [parsed] : [];
    }),
    headline: text(value.headline),
    // Missing freshness metadata is treated as stale so overlays fail closed.
    stale: value.stale !== false,
  };
}

export function readBiasDesk(value: unknown): BiasDesk | null {
  return readDesk(value, readBiasName);
}

export function readAnalysisDesk(value: unknown): AnalysisDesk | null {
  return readDesk(value, readAnalysisName);
}

export function ideaLevels(name: { levels?: unknown; ideas?: unknown } | null): ChartLevel[] {
  if (!name) return [];
  const levels = Array.isArray(name.levels) ? name.levels : [];
  const ideas = Array.isArray(name.ideas) ? name.ideas : [];
  const output: ChartLevel[] = [];

  for (const value of levels) {
    if (!isRecord(value)) continue;
    const levelPrice = number(value.price);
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
    if (!isRecord(value)) continue;
    const id = number(value.id);
    const side = text(value.side)?.toUpperCase();
    const entry = number(value.entry);
    const target = number(value.target);
    const stop = number(value.stop);
    if (id == null || !side || entry == null || target == null || stop == null) continue;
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
  const sessionDate = desk.summary?.asOfDate ?? null;
  return desk.names
    .filter((name) => side === "ALL" || name.bias === "LONG")
    .map((name) => ({
      id: name.ticker,
      symbol: name.ticker,
      companyName: name.companyName || undefined,
      levels: desk.stale ? [] : ideaLevels(name),
      referencePrice: name.last,
      sessionDate,
      primary: name.bias ?? "—",
      secondary: compact(
        `${price(name.last)} · RSI ${name.rsi == null ? "—" : name.rsi.toFixed(1)} · ${name.ideas.length} idea${name.ideas.length === 1 ? "" : "s"}`,
      ),
      research: name,
    }));
}

export function buildAnalysisRows(desk: AnalysisDesk, search: string): ResearchRow<AnalysisName>[] {
  const query = search.trim().toUpperCase();
  const sessionDate = desk.summary?.asOfDate ?? null;
  return desk.names
    .filter((name) => !query || name.ticker.includes(query) || name.companyName.toUpperCase().includes(query))
    .map((name) => ({
      id: name.ticker,
      symbol: name.ticker,
      companyName: name.companyName || undefined,
      referencePrice: name.last,
      sessionDate,
      primary: name.vote,
      secondary: compact(`${price(name.last)} · RSI ${name.rsi == null ? "—" : name.rsi.toFixed(1)}`),
      research: name,
    }));
}
