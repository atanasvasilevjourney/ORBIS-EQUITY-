# Charting Engine Implementation Plan

> **For agentic workers:** Implement phase-by-phase; each phase should ship a working `/chart` experience before starting the next. Use branch `cursor/charting-engine-2b62`.

**Goal:** One **Charting Engine** route where a sidebar picks the module (scan, analysis, bias, ORB, Loop views); a shared list drives a central `ChartPane`; optional actions add symbols to focus universe, portfolio, or deep-link to Loop.

**Architecture:** Introduce a small **module adapter** layer (`ChartingModule` + `useChartingListSource`) that owns fetch, filters, table columns, and chart overlays. Reuse `DeskSplitLayout`, `ChartPane`, `TradingChart`, and `useWatchlistKeyboard`. Refactor `WatchlistChartsWorkspace` into the first adapter rather than duplicating. Keep heavy Loop harness (sector grid, journal, log) on `/loop` with “open full terminal” links until Phase 5+.

**Tech stack:** Next.js app router, existing desk APIs (`/api/screener`, `/api/summary`, `/api/analysis`, `/api/bias`, `/api/orb`, `/api/loop`, `/api/chart/[symbol]`), Playwright e2e, Vitest for pure mappers.

## Global constraints

- Paper / scan copy: no live broker order entry on chart in v1; ORB/Loop remain read-only context + deep links unless explicit write APIs are added later.
- Preserve focus universe (`symbols=` query + `useFocusUniverse`) on screener-backed modules.
- Branch names: `cursor/<name>-2b62`.
- Do not remove old routes until redirects and e2e pass.

---

## File map (new / touched)

| Path | Responsibility |
|------|----------------|
| `src/app/chart/page.tsx` | Engine shell page; reads `?module=` from URL |
| `src/components/charting-engine/ChartingEngineShell.tsx` | Sidebar + header + `DeskSplitLayout` |
| `src/components/charting-engine/types.ts` | `ChartingModuleId`, adapter interfaces |
| `src/components/charting-engine/modules.ts` | Registry (label, group, default interval) |
| `src/components/charting-engine/usePersistedSelection.ts` | Selected symbol per module (sessionStorage) |
| `src/components/charting-engine/ChartingActionsBar.tsx` | Focus · Portfolio · Loop (v1) |
| `src/components/charting-engine/sources/ScreenerSource.tsx` | Extracted from `WatchlistChartsWorkspace` |
| `src/components/charting-engine/sources/BiasSource.tsx` | List + `ideaLevels` overlay |
| `src/components/charting-engine/sources/AnalysisSource.tsx` | List; full chart replaces sparkline-only UX |
| `src/components/charting-engine/sources/OrbSource.tsx` | List + OR levels; orders dock |
| `src/components/charting-engine/sources/LoopBookSource.tsx` | Book rows + entry/stop levels |
| `src/components/charting-engine/overlays/orbLevels.ts` | Pure: OR high/low, entry, stop, TP → `ChartLevel[]` |
| `src/components/charting-engine/overlays/loopLevels.ts` | Pure: book row → levels |
| `src/components/desk/WatchlistChartsWorkspace.tsx` | Thin: render engine with `module=screener-tc2000\|tos` OR deprecate |
| `src/app/trade/page.tsx`, `src/app/screener/page.tsx` | Redirect to `/chart?module=…` |
| `src/components/nav/Nav.tsx` | Single **CHART** nav item (optional: keep legacy labels as aliases) |
| `docs/CHARTING_ENGINE.md` | User-facing module map |
| `e2e/charting-engine.spec.ts` | Sidebar switch + chart load |
| `src/lib/__tests__/chartingOverlays.test.ts` | orb/loop level mappers |

---

## Phase 1 — Shell + screener (MVP)

**Deliverable:** `/chart` works like today’s screener + trade, selectable via sidebar or query param.

- [ ] **1.1** Add `types.ts`: `ChartingListRow` (min: `symbol`, `companyName?`), `ChartingModuleContext` (filters UI, table body, summary slot), `ChartOverlays` (`levels`, `segments`, `defaultInterval`, `showQuoteStrip`, `quoteRow`).
- [ ] **1.2** Add `ChartingEngineShell`: left sidebar (groups: **Scan**, later **Research**, **Intraday**, **Paper**), main column with `FocusUniverseModuleBanner`, compact module title, `DeskSplitLayout`, `ChartingActionsBar` stub.
- [ ] **1.3** Extract `ScreenerSource` from `WatchlistChartsWorkspace` (fetch `/api/screener` + `/api/summary`, filters, `ScoreboardRow`, sort, keyboard when `moduleId === 'screener-tos'`).
- [ ] **1.4** Register two modules: `screener-tc2000`, `screener-tos` (same source,不同的 `DeskSplitLayout` variant + keyboard + quote strip).
- [ ] **1.5** `src/app/chart/page.tsx` — `?module=` default `screener-tc2000`; sync module to URL on sidebar click.
- [ ] **1.6** E2e: copy/adapt `e2e/screener-desk-layout.spec.ts` → hit `/chart` instead of `/screener`.
- [ ] **1.7** Docs: `docs/CHARTING_ENGINE.md` section “Phase 1”.

**Commit:** `feat(chart): add charting engine shell with screener modules`

---

## Phase 2 — Daily bias adapter

**Deliverable:** Sidebar **Daily bias**; chart shows levels + ideas like `/bias`.

- [ ] **2.1** `BiasSource`: fetch `/api/bias`, LONG/ALL filter, reuse row shape from `bias/page.tsx`.
- [ ] **2.2** Move/share `ideaLevels()` → `src/components/charting-engine/overlays/biasLevels.ts` (import from bias page or re-export to avoid drift).
- [ ] **2.3** Wire `ChartPane` with `levels={ideaLevels(selected)}`, interval toggle 1d/5m.
- [ ] **2.4** Optional right-rail panel: trade ideas + scenarios for selected name (collapsible on mobile).
- [ ] **2.5** Vitest: `biasLevels` smoke test with fixture row.

**Commit:** `feat(chart): daily bias module in charting engine`

---

## Phase 3 — Stock analysis adapter

**Deliverable:** Sidebar **Stock analysis**; selecting a row opens full chart (sparklines remain optional in table or drop for v1).

- [ ] **3.1** `AnalysisSource`: fetch `/api/analysis`, search/ticker filter if present on legacy page.
- [ ] **3.2** Table columns: vote, composite, key codes; click row → `ChartPane` 1d default.
- [ ] **3.3** Link “detail” to `/ticker/[symbol]` in actions bar.

**Commit:** `feat(chart): stock analysis module in charting engine`

---

## Phase 4 — ORB adapter

**Deliverable:** Sidebar **Opening range**; 5m chart with OR bracket levels; orders table in bottom dock.

- [ ] **4.1** `orbLevels.ts` unit tests + implementation from `WatchRow` fields.
- [ ] **4.2** `OrbSource`: fetch `/api/orb`, status colors, keep `RangeTape` in list column or drop after chart validates.
- [ ] **4.3** Default interval **5m**; session headline + metric strip in module header.
- [ ] **4.4** Bottom `ModulePanel`: paper `orders[]` for session (filter highlight when symbol selected).

**Commit:** `feat(chart): ORB module with intraday overlays`

---

## Phase 5 — Loop adapters (chart context only)

**Deliverable:** Sidebar group **Loop** with sub-items: **Positions**, **Orders**, **Signals**; chart shows entry/stop for positions.

- [ ] **5.1** `LoopBookSource`: `book[]` (+ sleeve toggle Donchian/XS); `loopLevels.ts` for entry/stop.
- [ ] **5.2** `LoopOrdersSource`: `orders[]` list; chart for limit context.
- [ ] **5.3** `LoopSignalsSource`: merge `strategy.donchianVwap.entryCandidates` + `exitHints` into one sortable list.
- [ ] **5.4** Actions bar: **Open Loop terminal** → `/loop` with hash or query `?symbol=` if added.
- [ ] **5.5** Do **not** port sector harness / journal / log into engine in this phase.

**Commit:** `feat(chart): loop position and signal modules`

---

## Phase 6 — Actions, redirects, nav

**Deliverable:** Old URLs redirect; users can add to focus list from chart.

- [ ] **6.1** `ChartingActionsBar`: `addFocusSymbol(symbol)`, link Portfolio Studio with query hint if feasible, Loop link.
- [ ] **6.2** `/trade` → `/chart?module=screener-tos`, `/screener` → `/chart?module=screener-tc2000` (Next `redirect()`).
- [ ] **6.3** Update `Nav.tsx`, `CommandPalette`, home page module cards → primary href `/chart?module=…`.
- [ ] **6.4** Update `docs/TOS_WORKSPACE.md` to point at `/chart?module=screener-tos`.

**Commit:** `feat(chart): actions bar and route redirects`

---

## Phase 7 — Polish

- [ ] **7.1** Mobile: sidebar → drawer; default layout `list` on narrow viewports.
- [ ] **7.2** `usePersistedSelection`: remember last symbol per `moduleId` in sessionStorage.
- [ ] **7.3** Loading/error empty states consistent with `EmptyState`.
- [ ] **7.4** Full e2e: switch module bias → orb → loop book without crash; chart request includes symbol.
- [ ] **7.5** README blurb + dashboard card subtitle.

**Commit:** `chore(chart): mobile polish and e2e coverage`

---

## Testing matrix

| Area | Automated | Manual |
|------|-----------|--------|
| Screener modules | Playwright layout + mock APIs | Keyboard ↑↓ D 5 on tos module |
| Bias levels | Vitest `biasLevels` | Select LONG name, verify horizontal levels |
| ORB | Vitest `orbLevels` | 5m chart, OR lines vs table |
| Loop book | Vitest `loopLevels` | Entry/stop on chart vs book row |
| Redirects | Playwright `/screener` → `/chart` | — |

---

## Rollout / risk

| Risk | Mitigation |
|------|------------|
| Large bias/analysis payloads | Fetch only when module active; cancel in-flight on switch |
| ORB empty off-session | Show module copy + link to pipeline docs (existing ORB empty state) |
| Duplication with `/bias`, `/analysis` pages | Keep pages as deep links until parity; then optional redirect |
| Loop scope creep | Explicitly exclude harness/journal from engine v1 |

---

## Suggested PR sequence

1. PR1: Phase 1 only (engine + screener) — reviewable, shippable.
2. PR2: Phases 2–3 (bias + analysis).
3. PR3: Phases 4–5 (ORB + Loop).
4. PR4: Phases 6–7 (redirects, polish).

Alternatively one PR if CI is fast and reviewer prefers single diff.

---

## Out of scope (later)

- Live/paper order submission from chart UI.
- Unifying `/ticker/[ticker]` into engine (could become “symbol-first” mode).
- Triangle, EMA200, fundamentals scanners as additional adapters (same pattern).