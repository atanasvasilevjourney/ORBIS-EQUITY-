export const modules = [
  { id: "screener-tc2000", group: "Market scan", label: "Watchlist", shortLabel: "Watchlist", icon: "M4 5h16M4 12h16M4 19h16" },
  { id: "leader-scan", group: "Market scan", label: "Leaders", shortLabel: "Leaders", icon: "M4 16l4-5 4 3 8-8" },
  { id: "screener-tos", group: "Market scan", label: "Trade", shortLabel: "Trade", icon: "M6 3v5m0 8v5M3 8h6v8H3zM17 2v3m0 10v4m-3-14h6v10h-6z" },
  { id: "analysis", group: "Research", label: "Stock analysis", shortLabel: "Analysis", icon: "M4 20V10m6 10V4m6 16v-8m5 8H2" },
  { id: "bias", group: "Research", label: "Daily bias", shortLabel: "Bias", icon: "M3 17l6-7 4 4 8-9m-6 0h6v6" },
  { id: "orb", group: "Intraday", label: "Opening range", shortLabel: "ORB", icon: "M2 6h8m-8 12h19M2 12h10l4-7h5" },
  { id: "loop-positions", group: "Loop · paper", label: "Positions", shortLabel: "Positions", icon: "M3 7h18v13H3zM8 7V4h8v3M3 12h18m-9 0v3" },
  { id: "loop-orders", group: "Loop · paper", label: "Orders", shortLabel: "Orders", icon: "M5 3h14v18H5zM9 8h6m-6 4h6m-6 4h3" },
  { id: "loop-signals", group: "Loop · paper", label: "Signals", shortLabel: "Signals", icon: "M2 12h5l3-9 4 18 3-9h5" },
] as const;

export function chartModuleHref(id: ModuleId, symbols: string | null): string {
  const query = new URLSearchParams({ module: id });
  if (symbols !== null && symbols.trim()) query.set("symbols", symbols.trim().toUpperCase());
  return `/chart?${query}`;
}

export function chartTickerHref(ticker: string, module: ModuleId = "screener-tos") {
  return chartModuleHref(module, ticker.trim().toUpperCase());
}

export type ModuleId = typeof modules[number]["id"];

export function getModule(id: string | null) {
  return modules.find(item => item.id === id) ?? modules[0];
}
