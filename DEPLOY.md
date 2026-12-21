# Deploy Iskrel Equity (online)

Goal: **Next.js app on Vercel**, **Python data pipeline on Render Cron**, **data in Supabase**.

```text
Browser → Vercel (Next.js) → Supabase
Render Cron (pipeline) ─────→ Supabase
```

---

## 0. Prerequisites

| Account | Why |
|---------|-----|
| [Supabase](https://supabase.com) | Database (tables from `supabase/migrations`) |
| [Vercel](https://vercel.com) | Host the terminal UI |
| [Render](https://render.com) | Run weekday data jobs |
| GitHub repo connected to both | This repository |

Apply migrations in Supabase SQL editor (or CLI) if the project is empty: run **all** files in `supabase/migrations/` in filename order through the latest (`040_…` as of this repo). Do not stop at `005` — cloud desk modules need `006`+.

**Sunday research (required for GitHub Actions):** apply at least:

1. `supabase/migrations/027_research_weekly.sql` — `research_weekly_runs` / `research_weekly_setups`
2. `supabase/migrations/035_research_weekly_horizons.sql` — `horizon` / `confidence` on setups

Migrations are **not** applied by Vercel or GitHub Actions merges; run them in the Supabase SQL editor (or `supabase db push` against production). Until `027` is applied, `Sunday Research Email` and `Sunday Research Pack` fail with PostgREST `PGRST205`.

After deploying migration `028_trading_journal.sql`, backfill closed LOOP trades once:

`python -m pipeline.compute.sync_loop_journal`

After deploying migration `039_paper_cash_harness.sql`, the nightly `perps_desk` job records CASH paper orders and journal rows automatically. To rebuild the investor journal from orders only:

`python -m pipeline.compute.sync_cash_journal`

After deploying migration `040_paper_class_ledger.sql`, the **Safe** class rotation profile (`GET /api/class` / `profiles.conservative`) persists its paper state in Supabase instead of ephemeral serverless disk. Until `040` is applied, Vercel falls back to `data/class-book-ledger.json` when present (local/dev only).

If Supabase emailed `rls_disabled_in_public`, run `supabase/migrations/021_rls_lockdown.sql` in the SQL editor immediately. A git deploy does not enable RLS.

---

## 1. Supabase env values

In Supabase → Project Settings → API:

- **Project URL** → `SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_URL`
- **service_role** key (secret) → `SUPABASE_SERVICE_KEY`
- **anon** key → `NEXT_PUBLIC_SUPABASE_ANON_KEY`

Optional: LSE key → `LSE_API_KEY` (production fundamentals/US prices). Without it, use **bootstrap** (yfinance S&P 500) first.

---

## 2. Deploy app → Vercel

1. Open https://vercel.com/new → **Import** this GitHub repo.
2. Framework preset: **Next.js** (auto). Root: `.`
3. **Environment Variables** (Production + Preview):

| Name | Value |
|------|--------|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | anon key |
| `SUPABASE_URL` | same project URL |
| `SUPABASE_SERVICE_KEY` | service_role key |
| `ALLOWED_ORIGIN` | your Vercel domain, e.g. `orbis-equity.vercel.app` |
| `API_SECRET` | random string (enables `x-api-key` on `/api/*`; leave empty only for open demo) |
| `RESEND_API_KEY` | optional — EOD GREEN_FLIP alert digest |
| `ALERT_EMAIL` / `ALERT_EMAIL_FROM` | optional — digest recipients |
| `APP_BASE_URL` | optional — deep links in alert emails |

4. Deploy. Open `https://<project>.vercel.app`.
5. After first deploy, set `ALLOWED_ORIGIN` to that host and redeploy if Server Actions warn.

`vercel.json` is already in the repo.

---

## 3. Deploy pipeline → Render

1. Open https://dashboard.render.com/blueprints → **New Blueprint Instance**.
2. Connect the same repo. Render reads `render.yaml`.
3. Create/fill env group **`orbis-equity-pipeline`**:

| Name | Required |
|------|----------|
| `SUPABASE_URL` | yes |
| `SUPABASE_SERVICE_KEY` | yes |
| `LSE_API_KEY` | recommended for LSE path |
| `LSE_API_URL` / `LSE_DATA_API_URL` | prefilled |

4. Approve services:
   - `orbis-equity-bootstrap` (manual)
   - `orbis-equity-weekly` (Mon **21:00 UTC** — weekly ingest + full daily chain)
   - `orbis-equity-daily` (Tue–Fri **21:00 UTC** — full daily chain)

   **Dual schedulers (recommended):** keep **GitHub Actions** (`nightly-pipeline.yml`, **19:30 UTC** Mon–Fri) as primary and **Render** at **21:00 UTC** as backup. Both write the same Supabase tables (idempotent upserts). Stagger avoids two heavy price ingests at once.

5. **Critical first run:** Render → `orbis-equity-bootstrap` → **Manual Trigger**.  
   Wait until it finishes (S&P history + radar). Without this, daily jobs lack ≥148 price days and radar stays empty.

6. Optionally trigger `orbis-equity-daily` once to verify.

Scripts:

- `pipeline/scripts/run_bootstrap.sh`
- `pipeline/scripts/run_weekly.sh`
- `pipeline/scripts/run_daily.sh`

---

## 4. GitHub Actions (primary cron)

Repo → Settings → Secrets and variables → Actions — add:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_KEY`
- `LSE_API_KEY`
- `LSE_DATA_API_URL` (optional)
- `RESEND_API_KEY`, `ALERT_EMAIL`, `ALERT_EMAIL_FROM` (optional — EOD digest + **Sunday research email**)
- `APP_BASE_URL` (optional — reserved for future email deep links)

Schedule (already in repo):

- **Mon–Fri 19:30 UTC** — `.github/workflows/nightly-pipeline.yml` (nightly pipeline + EOD watchlist digest). **Monday** `universe-sync` also runs `us_index_universe` + `nasdaq_listed` (NDAQ ALL) before LSE `universe`.
- **Sunday 05:00 UTC** — `.github/workflows/sunday-research-pack.yml` (persist weekly pack + commit JSON artifact)
- **Sunday 08:00 UTC** — `.github/workflows/sunday-research-email.yml` (digest email to `ALERT_EMAIL`; regenerates inline if no run yet)

Manual test:

```bash
python -m pipeline.notify.research_weekly_digest --dry-run
python -m pipeline.notify.research_weekly_digest   # sends if RESEND_API_KEY + ALERT_EMAIL set
```

Use **Render + GitHub together** per section 3 (primary + backup). Shell entrypoints:

- `pipeline/scripts/run_daily.sh` — ingest + `run_compute_signals.sh` + earnings/news
- `pipeline/scripts/run_monday.sh` — `run_weekly.sh` + deep `cash_eod` + `run_daily.sh`
- `pipeline/scripts/run_compute_signals.sh` — desk compute (keep aligned with the workflow file)

---

## 5. Trust checklist after go-live

In Supabase Table Editor (or SQL):

```sql
select count(*) from universe_members;
select max(date) from prices_daily;
select count(*), max(computed_at) from trend_radar;
select max(asof_date) from daily_brief;
```

Expect after bootstrap + one daily:

- hundreds of `universe_members`
- `prices_daily` max date ≈ last trading day
- `trend_radar` rows for names with enough history
- `daily_brief.asof_date` today/yesterday

In the live site, `DataHonestyBar` should show a real **DATA AS OF** date (not `—`) and not STALE after a weekday run.

---

## 6. Local smoke (optional)

```bash
cp .env.example .env.local   # fill values
npm i && npm run build && npm start

# pipeline
pip install -r pipeline/requirements.txt
export $(grep -v '^#' .env.local | xargs)
bash pipeline/scripts/run_bootstrap.sh
```

---

## Architecture reminder

| Layer | Host | Role |
|-------|------|------|
| UI + `/api/*` | Vercel | Read Supabase, serve terminal |
| Ingest/compute | Render Cron | Write Supabase on schedule |
| DB | Supabase | Source of truth |

Do **not** run the heavy Python pipeline inside Vercel serverless — use Render (or Actions) for that.
