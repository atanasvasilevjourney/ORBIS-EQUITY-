import type { SupabaseClient } from "@supabase/supabase-js";
import { lastExpectedEodDate, previousTradingDayIso } from "@/lib/freshness";
import { fetchAll } from "@/lib/supabase/paginate";

const SYMBOL_CHUNK_SIZE = 200;
const HALF_CENT = 0.005;
const HALF_TENTH = 0.05;

export type ResearchPriceInput = {
  symbol: string;
  last: number | null;
  rounding?: "daily-bias";
};

export type ResearchPriceVerification = {
  priceAsOf: string | null;
  priceVerified: boolean;
};

type RawPriceRow = {
  symbol: string;
  date: string;
  close: number | null;
};

type VerificationOptions = {
  runAsOfDate: string | null | undefined;
  now?: Date;
};

const unverified = (): ResearchPriceVerification => ({
  priceAsOf: null,
  priceVerified: false,
});

function isIsoDate(value: string | null | undefined): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value);
}

function chunks<T>(values: T[], size: number): T[][] {
  const output: T[][] = [];
  for (let index = 0; index < values.length; index += size) {
    output.push(values.slice(index, index + size));
  }
  return output;
}

function tolerance(input: ResearchPriceInput): number {
  return input.rounding === "daily-bias" && input.last != null && Math.abs(input.last) >= 1000
    ? HALF_TENTH
    : HALF_CENT;
}

export async function verifyResearchPrices(
  sb: SupabaseClient,
  inputs: ResearchPriceInput[],
  options: VerificationOptions,
): Promise<Map<string, ResearchPriceVerification>> {
  const bySymbol = new Map(
    inputs
      .map((input) => ({ ...input, symbol: input.symbol.trim().toUpperCase() }))
      .filter((input) => input.symbol)
      .map((input) => [input.symbol, input] as const),
  );
  const result = new Map<string, ResearchPriceVerification>();
  bySymbol.forEach((_input, symbol) => result.set(symbol, unverified()));
  if (!bySymbol.size || !isIsoDate(options.runAsOfDate)) return result;

  const expected = lastExpectedEodDate(options.now);
  const floor = previousTradingDayIso(expected);
  const runDate = options.runAsOfDate.slice(0, 10);
  const ceiling = runDate < expected ? runDate : expected;
  if (ceiling < floor) return result;

  const latest = new Map<string, RawPriceRow>();
  for (const symbolChunk of chunks(Array.from(bySymbol.keys()), SYMBOL_CHUNK_SIZE)) {
    const rows = await fetchAll<RawPriceRow>(
      sb,
      "prices_daily",
      "symbol, date, close",
      (query) => query
        .in("symbol", symbolChunk)
        .gte("date", floor)
        .lte("date", ceiling)
        .order("date", { ascending: false }),
    );
    for (const row of rows) {
      const symbol = typeof row.symbol === "string" ? row.symbol.toUpperCase() : "";
      const date = typeof row.date === "string" ? row.date.slice(0, 10) : "";
      if (!bySymbol.has(symbol) || date < floor || date > ceiling) continue;
      const current = latest.get(symbol);
      if (!current || date > current.date.slice(0, 10)) latest.set(symbol, { ...row, symbol, date });
    }
  }

  bySymbol.forEach((input, symbol) => {
    const row = latest.get(symbol);
    if (
      !row ||
      typeof row.close !== "number" ||
      !Number.isFinite(row.close) ||
      row.close <= 0 ||
      typeof input.last !== "number" ||
      !Number.isFinite(input.last) ||
      input.last <= 0
    ) {
      return;
    }
    const roundingSlack = Number.EPSILON * Math.max(Math.abs(row.close), Math.abs(input.last), 1);
    if (Math.abs(row.close - input.last) <= tolerance(input) + roundingSlack) {
      result.set(symbol, { priceAsOf: row.date.slice(0, 10), priceVerified: true });
    }
  });
  return result;
}
