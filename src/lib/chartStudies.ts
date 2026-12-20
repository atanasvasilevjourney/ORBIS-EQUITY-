export type ChartStudyPrefs = {
  volume: boolean;
  rsi: boolean;
  bollinger: boolean;
  atr: boolean;
  macd: boolean;
  pivots: boolean;
  sr: boolean;
};

export const STUDY_PREFS_KEY = "iskrel:chart-studies";

export function defaultStudyPrefs(research: boolean): ChartStudyPrefs {
  return {
    volume: true,
    rsi: false,
    bollinger: false,
    atr: research,
    macd: research,
    pivots: true,
    sr: true,
  };
}

export function loadStudyPrefs(research: boolean): ChartStudyPrefs {
  const fallback = defaultStudyPrefs(research);
  if (typeof window === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(STUDY_PREFS_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<ChartStudyPrefs>;
    return {
      volume: parsed.volume ?? fallback.volume,
      rsi: parsed.rsi ?? fallback.rsi,
      bollinger: parsed.bollinger ?? fallback.bollinger,
      atr: parsed.atr ?? fallback.atr,
      macd: parsed.macd ?? fallback.macd,
      pivots: parsed.pivots ?? fallback.pivots,
      sr: parsed.sr ?? fallback.sr,
    };
  } catch {
    return fallback;
  }
}

export function saveStudyPrefs(prefs: ChartStudyPrefs) {
  try {
    localStorage.setItem(STUDY_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* storage is optional */
  }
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
