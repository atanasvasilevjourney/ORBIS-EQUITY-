import aliases from "../../shared/ticker_aliases.json";

const ALIAS_TO_CANONICAL: Record<string, string> = Object.fromEntries(
  Object.entries(aliases as Record<string, string>).map(([alias, canonical]) => [
    alias.trim().toUpperCase(),
    canonical.trim().toUpperCase(),
  ]),
);

/** Resolve legacy or alternate tickers to the symbol stored in universe_members. */
export function resolveTickerAlias(raw: string): string {
  const t = raw.trim().toUpperCase();
  if (!t) return t;
  return ALIAS_TO_CANONICAL[t] ?? t;
}

export function canonicalTickerForYahoo(raw: string): string {
  return resolveTickerAlias(raw);
}