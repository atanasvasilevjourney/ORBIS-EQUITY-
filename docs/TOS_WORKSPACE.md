# thinkorswim-style trade workspace

Iskrel Equity does not replicate thinkorswim order entry, options chains, or multi-monitor layouts. `/trade` opens the Trade module of the [Charting Engine](CHARTING_ENGINE.md) at `/chart?module=screener-tos`:

| TOS concept | Iskrel route | Notes |
|-------------|-------------|--------|
| MarketWatch | Left pane (`MARKETWATCH`) | Same Trend Radar scan as `/screener` |
| Charts | Right pane (`CHARTS`) | lightweight-charts, 1d / 5m, EMA ribbon |
| Quote / OHLC | `TosQuoteStrip` | Last, day %, rel vol; crosshair O/H/L/C/vol |
| Flex grid | LAYOUT → **FLEX** | Split list + chart; LIST / CHARTS full pane |
| Keyboard | ↑↓ symbol, **D** daily, **5** 5m | Disabled while typing in inputs |

`/screener` opens Watchlist with the SPLIT / CHART labels and no quote strip. Both redirects preserve a linked `symbols` basket.

Implementation: `ScreenerSource`, `Workspace`, `ChartPane` + `TradingChart.onCrosshairBar`, `useWatchlistKeyboard`.
