import { ema, macd, MACD_FAST, MACD_SIGNAL, MACD_SLOW } from "@/lib/tema";

export type VolatilityStudy = {
  /** Wilder ATR(14) as % of close (easier to compare across names). */
  atrPct: (number | null)[];
  /** SMA(20) of ATR%. */
  atrPctSma20: (number | null)[];
  macdLine: (number | null)[];
  macdSignal: (number | null)[];
  macdHist: (number | null)[];
};

export const ATR_PERIOD = 14;
export const ATR_SMA_PERIOD = 20;

function smaAligned(values: (number | null)[], period: number): (number | null)[] {
  const out: (number | null)[] = [];
  let acc = 0;
  const window: number[] = [];
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v == null || !Number.isFinite(v)) {
      out.push(null);
      continue;
    }
    window.push(v);
    acc += v;
    if (window.length > period) acc -= window.shift()!;
    out.push(window.length >= period ? acc / period : null);
  }
  return out;
}

/** Per-bar Wilder ATR aligned with OHLC arrays (null until first full TR). */
export function wilderAtrSeries(
  high: number[],
  low: number[],
  close: number[],
  period = ATR_PERIOD
): (number | null)[] {
  const n = close.length;
  const out: (number | null)[] = new Array(n).fill(null);
  if (n < 2) return out;

  const tr: number[] = [];
  for (let i = 1; i < n; i++) {
    tr.push(
      Math.max(
        high[i] - low[i],
        Math.abs(high[i] - close[i - 1]),
        Math.abs(low[i] - close[i - 1])
      )
    );
  }

  let atr: number | null = null;
  for (let bar = period; bar < n; bar++) {
    const tri = tr[bar - 1];
    if (atr == null) {
      atr = tr.slice(0, period).reduce((a, b) => a + b, 0) / period;
    } else {
      atr = (atr * (period - 1) + tri) / period;
    }
    out[bar] = atr;
  }
  return out;
}

export function computeVolatilityStudy(
  candles: { high: number; low: number; close: number }[]
): VolatilityStudy | null {
  if (candles.length < ATR_PERIOD + MACD_SLOW + MACD_SIGNAL) return null;

  const high = candles.map((c) => c.high);
  const low = candles.map((c) => c.low);
  const close = candles.map((c) => c.close);
  const atr = wilderAtrSeries(high, low, close, ATR_PERIOD);

  const atrPct: (number | null)[] = atr.map((a, i) =>
    a != null && close[i] > 0 ? (a / close[i]) * 100 : null
  );

  const atrPctSma20 = smaAligned(atrPct, ATR_SMA_PERIOD);

  const macdInput = atrPct.map((v) => (v == null ? NaN : v));
  const hasMacd = macdInput.some((v) => Number.isFinite(v));
  if (!hasMacd) {
    return {
      atrPct,
      atrPctSma20,
      macdLine: atrPct.map(() => null),
      macdSignal: atrPct.map(() => null),
      macdHist: atrPct.map(() => null),
    };
  }

  const filled = [...macdInput];
  for (let i = 0; i < filled.length; i++) {
    if (!Number.isFinite(filled[i])) {
      filled[i] = i > 0 && Number.isFinite(filled[i - 1]) ? filled[i - 1]! : 0;
    }
  }

  const m = macd(filled, MACD_FAST, MACD_SLOW, MACD_SIGNAL);
  const warmup = ATR_PERIOD + MACD_SLOW;

  const macdLine: (number | null)[] = m.line.map((v, i) =>
    i < warmup || atrPct[i] == null || !Number.isFinite(v) ? null : v
  );
  const macdSignal: (number | null)[] = m.signal.map((v, i) =>
    i < warmup || atrPct[i] == null || !Number.isFinite(v) ? null : v
  );
  const macdHist: (number | null)[] = m.hist.map((v, i) =>
    i < warmup || atrPct[i] == null || !Number.isFinite(v) ? null : v
  );

  return { atrPct, atrPctSma20, macdLine, macdSignal, macdHist };
}