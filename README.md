# Iskrel Equity

Systematic equity research terminal — momentum screener, multi-factor fundamentals, earnings & news.

## Stack

- **Frontend**: Next.js 14, React, Tailwind CSS
- **Database**: Supabase (PostgreSQL)
- **Pipeline**: Python 3.12 (nightly GitHub Actions)

## Modules

Start with the [Charting Engine](docs/CHARTING_ENGINE.md) at `/chart`. Use one price chart across the watchlist, Trade, research, opening range and Loop paper book.

1. **Watchlist Screener** — day change, relative volume, distance from session high (no orders)
2. **Quant Fundamentals** — cross-sectional factor scores (value, quality, growth, earnings quality, leverage) + Piotroski F-Score
3. **Health Sector** — Health Care fundamentals + watchlist bias
4. **Loop Terminal** — Donchian 55 + 20d VWAP paper portfolio (equal weight, sector caps)
5. **Earnings & News** — calendar + GDELT headlines
6. **Skew Map** — listed IV surface (skew, term, weekend vol) from yfinance option chains
7. **Opening Range Breakout** — premarket/open gappers, 15-minute OR, long-only 1R paper brackets
8. **Stock Analysis** — technical MA/MACD/RSI/regression plus fundamental composite & F-Score
9. **Quantropy** — risk, CAPM, Altman Z, Markowitz allocation (port of the Quantropy/Matilda library)
10. **Daily Bias** — TradingView-style chart, key levels, paper trade ideas (ANALYZE vote + ATR pivots)
11. **TEMA + Carver Cash** — TEMA 9/99/199 swing with MACD(12,26,9) close, and Carver EWMAC, sized as fully funded cash shares at the listed close
12. **Beta Rotation** — macro canaries → GICS sector → nested sub-sectors → TEMA ensemble, then Carver D-rungs (DCA on the bigger trend) rotate into the leading sleeve / names
13. **Trend Diagnostics** — nine asset-class Carver forecasts (EWMAC, breakout, acceleration) on one ±20 scale. State only, no orders

## Setup

### Environment

Copy `.env.example` to `.env.local` (web) and `.env` (pipeline):

```bash
cp .env.example .env.local
```

Required variables:
- `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` — browser + API routes
- `SUPABASE_URL` / `SUPABASE_SERVICE_KEY` — Python pipeline writes
- `LSE_API_KEY` — London Strategic Edge data API (optional for bootstrap)

### Database

Apply migrations in order:

```bash
# Via Supabase CLI or SQL editor
supabase/migrations/001_initial_schema.sql
supabase/migrations/002_financial_reports.sql
supabase/migrations/003_rls_and_pharma_upsert.sql
supabase/migrations/004_fix_pharma_signals_constraint.sql
supabase/migrations/005_precision_and_fk.sql
supabase/migrations/006_equity_factors.sql
supabase/migrations/007_paper_loop.sql
supabase/migrations/008_skew_map.sql
supabase/migrations/009_orb.sql
supabase/migrations/010_analysis.sql
supabase/migrations/011_quantropy.sql
supabase/migrations/012_daily_bias.sql
supabase/migrations/013_qmie_perps.sql
supabase/migrations/014_perps_macd.sql
supabase/migrations/015_sector_rotation.sql
supabase/migrations/016_macro_canaries.sql
supabase/migrations/017_subsector_parent.sql
supabase/migrations/018_rotate_carver.sql
supabase/migrations/019_cash_book.sql
supabase/migrations/020_ingest_runs.sql
supabase/migrations/021_rls_lockdown.sql
supabase/migrations/024_pipeline_runs.sql
supabase/migrations/025_fundamental_analysis_columns.sql
supabase/migrations/030_strategy_signals.sql
supabase/migrations/031_universe_snapshots.sql
supabase/migrations/032_paper_order_costs.sql
supabase/migrations/033_paper_loop_xs.sql
supabase/migrations/034_paper_loop_xs_service_rls.sql
```

### Web

```bash
npm install
npm run dev
```

### Pipeline (bootstrap without LSE API key)

```bash
pip install -r pipeline/requirements.txt
python -m pipeline.bootstrap
```

Listed cash EOD (no LSE key) — same public-REST / closed-bar shape as the Iskrel Crypto scanner (QMIE ingest),
Yahoo then Stooq, not Binance perps:

```bash
python -m pipeline.ingest.cash_eod
```

### GitHub Actions secrets (required for nightly pipeline)

Go to **Settings → Secrets and variables → Actions** and add:

| Secret | Value |
|--------|-------|
| `SUPABASE_URL` | `https://your-project.supabase.co` |
| `SUPABASE_SERVICE_KEY` | Supabase **service_role** key (Settings → API) |
| `LSE_API_KEY` | London Strategic Edge API key |

Optional: `LSE_DATA_API_URL` (defaults to `https://data-api.londonstrategicedge.com`)

Without these secrets the nightly pipeline will fail immediately with a clear error.

Runs nightly via `.github/workflows/nightly-pipeline.yml`:
universe → prices → fundamentals → financial reports → watchlist screener → F-Score → factor scores → portfolio loop → skew map → opening range → stock analysis → leader book → Quantropy → daily bias → TEMA/Carver cash → beta rotation → earnings → news

## 200 EMA watchlist

Single discretionary scan (not a signal). UI: `/ema200`. API: `GET /api/ema200` (auth session as deployed).

| Field | Meaning |
|-------|---------|
| `state` | `WATCH` or `CONFIRMED` — `CONFIRMED` is experimental (reversal candle at the daily 200 EMA) |
| `weeklyContext` | `ABOVE` or `BELOW` — last completed weekly close vs weekly EMA200; context badge only |
| `setup` | Same value as `state` (legacy alias for automations) |
| `watch` | Rows with `state === "WATCH"` |
| `confirmed` | Rows with `state === "CONFIRMED"` |
| `rows` | Union of `watch` and `confirmed` (desk mode may append non-list symbols) |

Rules stay aligned between `src/lib/ema200Watchlist.ts` and `pipeline/ema200_scanner/watchlist.py`. Nightly job writes `above60`, `confirm_reversal`, and `weekly_above` after migration `038_ema200_watch_states.sql`.

```bash
PYTHONPATH=/workspace python -m pipeline.ema200_scanner.jobs.nightly
```

## Health Sector

Health Care names from the active universe with factor scores, F-Score, and watchlist state. Surfaced at `/health` via `GET /api/health`.

## Loop Terminal (Donchian + VWAP paper book)

Mechanical long-only portfolio on the US index universe:

- **Universe:** S&P 500 ∪ Nasdaq-100 via `python -m pipeline.ingest.us_index_universe` (pharma/biotech excluded)
- **Entry:** Close &gt; **55-day** Donchian upper (prior bar) **and** close &gt; **20-day rolling VWAP**
- **Exit:** **ATR(14)×2** chandelier trail (EOD close &lt; stop); rebalance every **5** sessions
- **Size:** Equal weight — up to **8** names, max **2** per sector (~$100k / N each)
- **Skip:** posture &lt; 50 (no rebalance entries)

```bash
python -m pipeline.compute.portfolio_loop
```

Surfaced at `/loop` and `GET /api/loop`. Paper harness only — no live broker orders. Not investment advice.

## Skew Map (listed IV + weekend vol)

Builds a live implied-vol map from **yfinance option chains** (free, no API key) for a liquid set (SPY, QQQ, IWM, mega-cap names; override with `SKEW_TICKERS`).

- **Skew slice:** IV vs strike at each expiry — OTM puts below spot, OTM calls above (what traders pay for crash vs squeeze)
- **Term:** ATM IV vs calendar DTE
- **Surface:** moneyness × DTE grid
- **Weekend vol:** calendar-time variance between the nearest Friday expiry and the following Monday (`var = IV² × DTE/365`; weekend = Monday − Friday). A ratio above 1 is weekend event premium; below 1 is cheap calendar time with markets closed.

```bash
python -m pipeline.compute.skew_map
```

Surfaced at `/skew` and `GET /api/skew`. IV is inverted from listed last/mid (Yahoo's `impliedVolatility` is unusable when bid/ask are 0). Not a calibrated vol model. Not investment advice.

## Opening Range Breakout (paper)

Port of [michaelzheng67/Full-Stack-Stock-Algorithm](https://github.com/michaelzheng67/Full-Stack-Stock-Algorithm) without Alpaca. Long-only:

1. Screen opening gappers: `|open / prev_close − 1| ≥ 4%`
2. Opening range = 09:30–09:45 America/New_York on 5-minute bars
3. Buy the first 5m close after 09:45 above the OR high
4. Bracket: take-profit = entry + OR, stop = entry − OR (1R)
5. Size: `floor((equity × 5%) / price)` on a $100k paper book, max 8 names

```bash
python -m pipeline.compute.opening_range
```

Surfaced at `/orb` and `GET /api/orb`. Paper harness only — no live broker orders. Not investment advice.

## Stock Analysis (technical + fundamental)

Port of [MorcilloSanz/stockanalysis](https://github.com/MorcilloSanz/stockanalysis) onto `prices_daily`:

- **Long-term:** SMA 100/200, EMA 50/100, linear-regression slope, Golden/Death Cross
- **Mid-term:** SMA 50/100, EMA 20/50, MACD, RSI, price/volume decision tree
- **Vote:** majority of the six technical codes (min 2), with composite factor score and Piotroski F-Score shown beside the tape

```bash
python -m pipeline.compute.stock_analysis
```

Surfaced at `/analysis` and `GET /api/analysis`. Heuristic signals — not investment advice.

## Leader book (paper)

Ten-session market scan. It does not change the six-signal vote or the 55-day Donchian sleeve.

- Stock and its sector ETF are each above a rising 10-day average
- The stock is no more than 8% above that average
- Rank by 20-day return, hold the top five from the next open for ten sessions
- Sector funds (XLK, XLF, and the other nine SPDRs) are read from the public daily chart for that run. `prices_daily` does not list them.
- A session counts only when at least half the desk names have a bar. A newer fund print cannot close the book on an empty day.

```bash
python -m pipeline.compute.leader_scan
```

Surfaced in the charting engine under Market scan → Leaders, and `GET /api/leader-scan`. Requires migration `040_leader_scan.sql`. Paper only. Marks are gross. Not investment advice.

## Quantropy (risk + allocation)

Port of [atanasvasilevjourney/Quantropy](https://github.com/atanasvasilevjourney/Quantropy) (Matilda) onto Iskrel Equity daily bars. No Alpaca, no Ken-French file drop.

- **Risk:** annual vol, Sharpe, Sortino, max drawdown, historical VaR/CVaR 5%
- **CAPM:** alpha and beta vs the equal-weight universe
- **Z proxy:** Altman-shaped ratio (assets inferred as NI/ROA, retained earnings replaced by ROA). Labeled `proxy`. Manufacturing safe/grey/distress zones are not applied.
- **Books:** equal-weight and inverse-vol. Min-variance and max-Sharpe stay in-sample diagnostics. Beta is versus the equal-weight peer basket.
- **Allocation:** equal, inverse-vol, min-variance, max-Sharpe, Markowitz efficient frontier (long-only SLSQP)

```bash
python -m pipeline.compute.quantropy
```

Surfaced at `/quantropy` and `GET /api/quantropy`. Paper analytics — not a broker, not investment advice.

## Daily Bias (chart + paper ideas)

Annotated tape for a selected name, in the style of a daily-bias card:

- **Chart:** TradingView `lightweight-charts` candlesticks (daily from `prices_daily`, optional live 5m from Yahoo)
- **Levels:** classic floor pivots from the prior session, swing high/low, SMA 20/50, prior high/low, OR high/low when the ORB desk has them
- **Bias:** ANALYZE majority vote (fallback: close vs SMA50 + RSI + MACD)
- **Ideas:** fade S1/R1 and break of prior high/low, stop ≥ 0.75×ATR, skip if R:R &lt; 1.2
- **Range:** last close ± 0.75×ATR, with IF reclaim / IF breakdown scenarios

No GEX, no absorption lots, no MaxSell walls — this book does not have that tape.

```bash
python -m pipeline.compute.daily_bias
```

Surfaced at `/bias`, ticker **CHART** tab, `GET /api/bias`, and `GET /api/chart/[ticker]`. Paper ideas — not live orders, not investment advice.

## Triangle breakout (symmetrical + ascending + descending)

Daily pattern scanner inspired by [pillai-amal/Ascending_Triangle_Breakout_using_Python](https://github.com/pillai-amal/Ascending_Triangle_Breakout_using_Python). **Symmetrical** needs lower highs and higher lows. **Ascending** is flat resistance + rising support. **Descending** is flat support + falling resistance.

A **confirmed breakout** is a close through the trendline **and** volume ≥ 1.5× the prior 20-bar average. Close-through without that volume spike is a `probe_*` (not listed under Breakout). Target is the triangle height projected from the break; stop is the last opposite swing inside the pattern. Setups with R:R under 1.2 keep a lower score. Thresholds live in `pipeline/triangle_scanner/config/triangle_scanner.yaml`.

- **Pipeline:** `python -m pipeline.triangle_scanner.jobs.nightly` (LOOP universe, `triangle_setups` table — migration `029_triangle_scanner.sql`)
- **UI:** `/triangle` — list + **TradingChart** trendlines, measured target, and invalidation
- **API:** `GET /api/triangle` (falls back to live Yahoo scan when DB empty)

Daily charts also plot **floor pivots** (PP/R1/S1) and **swing S/R** from the study bar. Those are the same family of levels as Daily Bias. **PA** hides every indicator so you can read price and draw **MARK** lines; click **PA** again or any study chip to bring indicators back.

Research only — not investment advice.

## TEMA + Carver cash (listed stock, fully funded)

[Iskrel Crypto](https://github.com/atanasvasilevjourney/QMIE) is a **crypto USDT-perp scanner**. It does **not** implement TEMA or Carver. This desk maps those two ideas onto **listed cash equities** at the `prices_daily` close. No Bybit/Binance mark, no funding, no liquidation.

Cash EOD ingest copies QMIE's *ingestion shape* (public REST, provider fallback, drop the in-progress session bar, ~300 daily closes) onto **Yahoo → Stooq**. It does **not** pull USDT-M klines or vendor QMIE's exchange clients.

| Sleeve | Signal | Book | Cash size |
|---|---|---|---|
| **TEMA** (50% of $100k) | Triple EMA **9/99/199**: 9 vs 99 is the trigger, 199 is the regime. **MACD(12,26,9)** is the systematic close. Grade B+ and MACD HOLD to stay in the book. | Ranked 3 long + 3 short, sector cap 2, 2.5 ATR hard stop. | Shares = cash $ / last close, capped at the slot's allocated cash |
| **Carver** (50% of $100k) | EWMAC 16/64 + 32/128, clip ±20 | Vol-target 25%, IDM 1.2. **Drawdown scalar** 1.0 until 10% EW-universe DD, 0 at 25%. **Rotation:** LIVE / REDUCE / CASH | Same fully funded cap. Gross ≤ 1× sleeve equity |

Longs are paper long stock. Shorts are paper shorts of the listed name (no borrow / locate). That is more honest than a synthetic `{TICKER}USDT` perp this host usually cannot reach.

Do **not** vendor QMIE. Do **not** mix this book into LOOP / ORB / BIAS / ROTATE.

```bash
python -m pipeline.compute.perps_desk
```

Surfaced at `/cash` and `GET /api/cash` (`/perps` and `/api/perps` redirect for old links). Stateful paper harness (`paper_cash_*`, `trading_journal` desk `cash`) records EOD fills and a LOOP-style journal after migration `039_paper_cash_harness.sql`. Not investment advice.

```bash
python -m pipeline.compute.sync_cash_journal   # rebuild journal from orders
PYTHONPATH=. python3 -m pipeline.research.cash_desk_backtest  # walk-forward on a 29-name Yahoo panel
```

## Beta rotation (which sectors are trending)

Inspired by [Caltropia's 2026 sector and industry outlook](https://caltropia.substack.com/p/2026-stock-market-sector-and-industry) **structure** and the canary → TEMA-MACD ensemble flow from the Crypto Allocation notebook. Not their published numbers.

**Flow:** macro canary votes → which sectors are trending → drill into that sector's sub-sectors (Energy → Solar / Nuclear / Oil & Gas, …) → TEMA-MACD ensemble in that sleeve → **Carver D-rungs** (HOW MUCH) as discrete DCA partials on the *bigger* sector trend, rotated into the leading sub-sector and its top names (HedgeFund_WiP Strategy 19-lite, isolated from the CASH TEMA/Carver book).

Parent EWMAC unlocks D1–D4 at |forecast| 5 / 10 / 15 / 20. Rungs land only on canary-aligned sectors, the leading sleeve, and names whose own forecast agrees. Losing sleeves stay FLAT so the same risk budget can rotate. Vol-target 25%, 20% name cap, universe drawdown scalar. Paper $100k sleeve — not a live book.

Canaries are equal-weight **basket proxies** (QQQ/SPY ≈ Tech/Universe, XLY/XLP ≈ Discretionary/Staples, XLU/SPY inverted defensives, XLE/SPY, HYG/LQD ≈ Financials/Staples, universe vs 200-SMA). Each print is a 126-day z-score, 10-day causal smooth, then +1/0/−1. TEMA ensemble is a compact Fast/Slow TEMA-MACD grid (hist &gt; 0 = long). The 9/99/199 swing stays a separate column.

For every GICS sector and industry in the universe we also compute:

| Field | Meaning |
|---|---|
| Current breadth | share of names with a positive 20d return |
| Momentum breadth | share with a positive 60d return |
| Value / low-vol breadth | value-score ≥ 50; 20d σ below the universe median |
| Impulse | this week's 5d return minus last week's |
| Stretch | share with 20d return z-score > 2 |
| β 60 | OLS beta of equal-weight group vs equal-weight universe |
| 8W heatmap | weekly equal-weight returns, oldest → newest |
| Label | LEAD / ACCEL / FADE / REPAIR / LAG |
| Regime | RISK-ON if cyclicals lead on 4-week RS, RISK-OFF if defensives do |

```bash
python -m pipeline.compute.sector_rotation
```

Surfaced at `/rotate` and `GET /api/rotate`. Paper diagnostic. Not investment advice.

## Trend diagnostics (nine asset classes)

A daily reading of where trend stands, in the form of the [Quant Rick Trend Diagnostics](https://www.tradingview.com/script/OUgjD1sH-Quant-Rick-Trend-Diagnostics/) script. It does not place orders and it does not claim a backtested edge.

Proxies: SPY, MDY, RSP, IWM, TLT, GLD, DBC, UUP, BTC-USD.

| Column | Rule |
|---|---|
| EWMAC | Fast EMA minus slow EMA, divided by the stdev of daily price changes. Speeds 8/32, 16/64, 32/128, 64/256, averaged after each is scaled |
| Breakout | Close inside its rolling high-low range (20, 40, 80, 160), smoothed, then scaled |
| Accel | Change in the EWMAC forecast over 16, 32, and 64 days |
| Combined | 40% EWMAC, 40% breakout, 20% acceleration |
| Agree | How many of the three rules share Combined's sign |
| State | EWMAC outside ±5 is a trend. Accel outside ±2 is building or fading. Breakout past ±15 adds "+ breakout" or "+ breakdown" |

Each forecast is rescaled on that series alone, using only bars up to the current one, so the average absolute value is 10. The cap is ±20. Crypto lookbacks are stretched by 365/252 in absolute mode (8/32 becomes 12/46) and left alone in relative mode. Relative mode divides each close by SPY. The SPY row is blank there.

The chart shades the 32/128 EMA ribbon (stretched for crypto). Green means the fast average is above the slow one.

Surfaced at `/diagnostics` and `GET /api/diagnostics`. Live Yahoo daily bars. Not investment advice.

The same reading can rotate a paper book across classes. A class in **trend** takes a full slot, **fading** takes a half slot, and a downtrend or a flat tape goes to cash. One live class may use 90% of equity. Two or more share that budget, with no class above 50%, and the book only trades when a weight moves by 5 percentage points. The research sleeve uses six economic classes (SPY, TLT, GLD, DBC, UUP, BTC-USD) so the four US equity rows are not four separate bets. It compares an equal slot split with an inverse-volatility split.

```bash
PYTHONPATH=. python3 -m pipeline.research.class_rotation_backtest
```

The live paper book is a separate module at `/class` and `GET /api/class`. It uses the equal-slot rule on six classes (SPY, TLT, GLD, DBC, UUP, BTC-USD) and the same five-year daily history as `/diagnostics`, including the crypto lookback stretch, so today's posture matches the trend page. CASH stays the stock book. The longer study is `class_rotation_backtest`. Not investment advice.

## Factor Scores

Computed nightly by `pipeline/compute/factor_scores.py`:

| Factor | Weight | Inputs |
|--------|--------|--------|
| Value | 25% | P/E, P/B, EV/EBITDA, earnings yield, FCF yield |
| Quality | 25% | ROE, ROIC, margins, Piotroski F-Score |
| Growth | 20% | Revenue/EPS growth (1y, 3y) |
| Earnings Quality | 15% | Accruals ratio (CFO − NI) / assets |
| Leverage | 15% | Current ratio, D/E, interest coverage |

Each input is cross-sectionally percentile-ranked on its own (0–100, average ranks for ties). Missing inputs stay out of that name's average and out of the peer set. A style score is the mean of its available input ranks. The composite renormalizes the style weights when a style is missing.

## API

All routes under `/api/*` are readable by the UI. External access requires the `x-api-key` header when `API_SECRET` is set.

The UI is recognised by the browser's `Sec-Fetch-Site: same-origin` header on same-site fetches. Any other client without the header receives **HTTP 401** when `API_SECRET` is set in production — this is intentional (see `src/middleware.ts`), not a broken route. Unauthenticated market-report builders must set `x-api-key: $API_SECRET` or call through the public web UI origin.

The gate is a shared secret, not full authentication. In production with no `API_SECRET`, requests that do not look like browser fetches are refused. Put real auth in front of the app if the data must be private.

### Quote freshness on JSON APIs

Screener, fundamentals, and dashboard routes overlay **`prices_daily`** session closes on top of snapshot fields:

| Field | Meaning |
|-------|---------|
| `price` / `dayPct` | Latest ingested EOD close and close-to-close % |
| `priceAsOf` | Session date (`YYYY-MM-DD`) for that quote |
| `quoteStale` | `true` when the bar is more than one NYSE session behind the expected EOD |
| `snapshotPrice` | Vendor value in `fundamentals_snapshot` (may lag) |
| `marketCapImpliedFromPrice` | Market cap recomputed from live price × implied shares |
| `optionsFlowProxy` | `{ value, isProxy: true, definition }` — **price × volume**, not options tape |
| `breadth.onList` / `greens` | Watchlist names (+4% & 2× vol), **not** market advancers |
| `breadth.advancersPct` | Share of universe up on the latest session close |
| `postureBasis` | Always `advancers_pct` — posture equals that percentage (0–100) |
| `sectorBreadth` | Per-sector advancers % and avg session return (tape-based best/worst sectors) |
| `priceVendorMismatch` | Vendor snapshot price differed from `prices_daily` by more than 15% |
