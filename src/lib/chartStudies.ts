export const STUDY_INDICATOR_KEYS = [
  "volume",
  "rsi",
  "bollinger",
  "sma",
  "ema",
  "vwap",
  "atr",
  "macd",
  "pivots",
  "sr",
] as const;

export type StudyIndicatorKey = (typeof STUDY_INDICATOR_KEYS)[number];
export type ChartStudyPrefs = Record<StudyIndicatorKey, boolean>;

export const STUDY_PREFS_KEY = "iskrel:chart-studies";
export const LAST_STUDIES_KEY = "iskrel:chart-studies-last";

export function defaultStudyPrefs(research: boolean): ChartStudyPrefs {
  return {
    volume: true,
    rsi: false,
    bollinger: false,
    sma: true,
    ema: true,
    vwap: true,
    atr: research,
    macd: research,
    pivots: true,
    sr: true,
  };
}

export function priceActionPrefs(): ChartStudyPrefs {
  return {
    volume: false,
    rsi: false,
    bollinger: false,
    sma: false,
    ema: false,
    vwap: false,
    atr: false,
    macd: false,
    pivots: false,
    sr: false,
  };
}

export function anyIndicatorOn(prefs: ChartStudyPrefs): boolean {
  return STUDY_INDICATOR_KEYS.some((key) => prefs[key]);
}

export function isPriceAction(prefs: ChartStudyPrefs): boolean {
  return !anyIndicatorOn(prefs);
}

function mergeStudyPrefs(raw: Partial<ChartStudyPrefs> | null | undefined, fallback: ChartStudyPrefs): ChartStudyPrefs {
  return {
    volume: raw?.volume ?? fallback.volume,
    rsi: raw?.rsi ?? fallback.rsi,
    bollinger: raw?.bollinger ?? fallback.bollinger,
    sma: raw?.sma ?? fallback.sma,
    ema: raw?.ema ?? fallback.ema,
    vwap: raw?.vwap ?? fallback.vwap,
    atr: raw?.atr ?? fallback.atr,
    macd: raw?.macd ?? fallback.macd,
    pivots: raw?.pivots ?? fallback.pivots,
    sr: raw?.sr ?? fallback.sr,
  };
}

function readPrefs(key: string, fallback: ChartStudyPrefs): ChartStudyPrefs {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return mergeStudyPrefs(JSON.parse(raw) as Partial<ChartStudyPrefs>, fallback);
  } catch {
    return fallback;
  }
}

export function loadStudyPrefs(research: boolean): ChartStudyPrefs {
  return readPrefs(STUDY_PREFS_KEY, defaultStudyPrefs(research));
}

export function loadLastStudyPrefs(research: boolean): ChartStudyPrefs {
  return readPrefs(LAST_STUDIES_KEY, defaultStudyPrefs(research));
}

function persist(key: string, prefs: ChartStudyPrefs) {
  try {
    localStorage.setItem(key, JSON.stringify(prefs));
  } catch {
    /* storage is optional */
  }
}

export function saveStudyPrefs(prefs: ChartStudyPrefs) {
  persist(STUDY_PREFS_KEY, prefs);
  if (anyIndicatorOn(prefs)) persist(LAST_STUDIES_KEY, prefs);
}

/** Strip every study for candles + drawings, or restore the last indicator set. */
export function togglePriceAction(prefs: ChartStudyPrefs, research: boolean): ChartStudyPrefs {
  if (anyIndicatorOn(prefs)) {
    persist(LAST_STUDIES_KEY, prefs);
    return priceActionPrefs();
  }
  return loadLastStudyPrefs(research);
}

export type PriceMark = { id: string; price: number };

export function marksKey(symbol: string) {
  return `iskrel:chart-marks:${symbol}`;
}

export function loadMarks(symbol: string): PriceMark[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(marksKey(symbol));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as PriceMark[];
    return Array.isArray(parsed)
      ? parsed.filter((mark) => mark && Number.isFinite(mark.price) && typeof mark.id === "string")
      : [];
  } catch {
    return [];
  }
}

export function saveMarks(symbol: string, marks: PriceMark[]) {
  try {
    localStorage.setItem(marksKey(symbol), JSON.stringify(marks));
  } catch {
    /* storage is optional */
  }
}

/** Wilder RSI aligned to closes. Null until the first full window. */
export function rsiSeries(closes: number[], period = 14): (number | null)[] {
  const out: (number | null)[] = new Array(closes.length).fill(null);
  if (closes.length <= period) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gain += diff;
    else loss -= diff;
  }
  gain /= period;
  loss /= period;
  const rsi = (g: number, l: number) => (l === 0 ? 100 : 100 - 100 / (1 + g / l));
  out[period] = rsi(gain, loss);
  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const g = diff > 0 ? diff : 0;
    const l = diff < 0 ? -diff : 0;
    gain = (gain * (period - 1) + g) / period;
    loss = (loss * (period - 1) + l) / period;
    out[i] = rsi(gain, loss);
  }
  return out;
}

export function bollingerSeries(closes: number[], period = 20, mult = 2) {
  const mid: (number | null)[] = [];
  const upper: (number | null)[] = [];
  const lower: (number | null)[] = [];
  for (let i = 0; i < closes.length; i++) {
    if (i + 1 < period) {
      mid.push(null);
      upper.push(null);
      lower.push(null);
      continue;
    }
    const window = closes.slice(i + 1 - period, i + 1);
    const mean = window.reduce((sum, value) => sum + value, 0) / period;
    const variance = window.reduce((sum, value) => sum + (value - mean) ** 2, 0) / period;
    const sd = Math.sqrt(variance);
    mid.push(mean);
    upper.push(mean + mult * sd);
    lower.push(mean - mult * sd);
  }
  return { mid, upper, lower };
}
