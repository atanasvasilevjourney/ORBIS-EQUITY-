# Charting Engine

Open `/chart`, pick a module in the sidebar, then select a row. On phones, use the **horizontal module chips** (Watchlist, Trade, Analysis, …) under the title, or **All modules** for the full menu; select a row to open its chart, then tap **FULL** for an edge-to-edge chart. The chart study bar has **PA** for price action only (candles and your drawings; click again to restore the last indicator set). Individual chips enable or disable **VOL**, **RSI(14)**, **Bollinger (20, 2)**, **SMA 20**, **EMA 49/50/200**, **VWAP** (5-minute), **ATR%**, **MACD**, **PIVOT** (floor PP/R1/R2/S1/S2 from the last completed daily bar, same method as Daily Bias), and **S/R** (latest unique swing high/low; tagged cluster when they sit on a pivot). **MARK** then a click on price draws a dashed decision level for that symbol in this browser; **CLEAR** removes them. ATR, MACD, Bollinger, SMA, EMA, pivots, and S/R apply to daily bars. **List** returns to the results. Desktop supports split, list and full-chart layouts, ↑/↓ to change rows, D for daily, 5 for five-minute and Esc to leave full screen. Each module remembers its selected row in the current browser tab.

| `?module=` | Source and controls |
| --- | --- |
| `screener-tc2000` (default) | Watchlist: scan the selected universe, sort columns, or use your saved symbols. |
| `screener-tos` | Trade: the same scan with a quote and crosshair strip. |
| `analysis` | Search within the research universe and sort by composite, technical vote or ticker. Missing names can be opened in Watchlist. |
| `bias` | Long or all ideas, scenarios, pivots, entries, targets and stops. |
| `orb` | Opening range, session levels, breakout status and paper orders. Starts on five-minute bars. |
| `loop-positions` | Donchian and XS positions, marks, unrealized P&L and available stops. |
| `loop-orders` | Paper order details, limits and fills. Multiple orders can share a ticker. |
| `loop-signals` | Published Donchian entries and exits with observation and availability dates. |

`/screener` and `/trade` redirect here. A linked basket such as `/trade?symbols=MSFT,AVGO` does not overwrite the saved watchlist. Select **Return to my universe** to leave it. The standalone research pages and `/loop` remain available.

## Actions and limits

**Add to watchlist** saves a ticker in this browser. **Portfolio Studio** preselects a supported stock in the simulated book; adding it requires confirmation and rescales existing weights. Symbols outside its model universe can still be watched. **Loop terminal** opens the paper book, sector limits and journal. Nothing in the chart submits, changes or cancels an order.

## Reading the numbers

- These are delayed sources. Snapshot dates, matching market closes and chart dates can differ. A prior US trading session is allowed under the existing EOD policy. Older, unmatched or missing research prices suppress recommendations. A matching close verifies price agreement, not the exact historical input timestamp.
- Research uses raw closes. New analysis and bias runs skip names with a large adjustment-factor break (at least 1.2×) in the last 400 bars. This check depends on vendor adjustment history; it cannot detect every corporate action or repair previously published runs.
- Other daily charts prefer adjusted closes. A longer Yahoo series may replace local daily history only if it ends at least as recently. Loop marks come from dated market bars, not the date the strategy ran. Notional is exposure, not potential loss.
- Five-minute bars use New York session boundaries. VWAP resets each session and anchored VWAP resets each week within the available tape. ORB isolates the traded session when available. Daily fallback, a different session, stale prices or a reference discrepancy of 8% or more hide incompatible chart levels. Missing prices are not zero.
