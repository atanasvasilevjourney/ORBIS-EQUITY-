-- ============================================================================
-- Migration 039: CASH desk paper harness (TEMA + Carver sleeves)
-- Stateful book + orders for investor-facing realized / MTM P&L (like LOOP).
-- ============================================================================

CREATE TABLE IF NOT EXISTS paper_cash_runs (
    run_id          TEXT        PRIMARY KEY,
    asof_date       DATE        NOT NULL,
    equity          DOUBLE PRECISION NOT NULL,
    cash_usd        DOUBLE PRECISION NOT NULL,
    realized_pnl    DOUBLE PRECISION NOT NULL DEFAULT 0,
    unrealized_pnl  DOUBLE PRECISION NOT NULL DEFAULT 0,
    deployed_usd    DOUBLE PRECISION,
    names           SMALLINT,
    headline        TEXT,
    config          JSONB,
    computed_at     TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_paper_cash_runs_asof ON paper_cash_runs (asof_date DESC);

CREATE TABLE IF NOT EXISTS paper_cash_book (
    symbol              TEXT        NOT NULL,
    sleeve              TEXT        NOT NULL CHECK (sleeve IN ('tema', 'carver')),
    run_id              TEXT        REFERENCES paper_cash_runs(run_id),
    company_name        TEXT,
    side                TEXT        NOT NULL DEFAULT 'LONG',
    shares              DOUBLE PRECISION NOT NULL,
    entry               DOUBLE PRECISION NOT NULL,
    last                DOUBLE PRECISION,
    stop                DOUBLE PRECISION,
    sector              TEXT,
    reason              TEXT,
    unrealized_pnl_usd  DOUBLE PRECISION,
    days_held           SMALLINT,
    opened_at           DATE,
    updated_at          TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (symbol, sleeve)
);

CREATE TABLE IF NOT EXISTS paper_cash_orders (
    id          TEXT        PRIMARY KEY,
    run_id      TEXT        REFERENCES paper_cash_runs(run_id),
    ticker      TEXT        NOT NULL,
    sleeve      TEXT        NOT NULL CHECK (sleeve IN ('tema', 'carver')),
    action      TEXT        NOT NULL,
    type        TEXT        NOT NULL,
    shares      DOUBLE PRECISION NOT NULL,
    limit_price DOUBLE PRECISION,
    reason      TEXT,
    sector      TEXT,
    created_at  TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_paper_cash_orders_run ON paper_cash_orders (run_id);
CREATE INDEX IF NOT EXISTS idx_paper_cash_orders_created ON paper_cash_orders (created_at DESC);

ALTER TABLE paper_cash_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE paper_cash_book ENABLE ROW LEVEL SECURITY;
ALTER TABLE paper_cash_orders ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
    CREATE POLICY "anon_read" ON paper_cash_runs FOR SELECT TO anon USING (true);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
    CREATE POLICY "anon_read" ON paper_cash_book FOR SELECT TO anon USING (true);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
    CREATE POLICY "anon_read" ON paper_cash_orders FOR SELECT TO anon USING (true);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE POLICY "service_all" ON paper_cash_runs FOR ALL TO service_role USING (true) WITH CHECK (true);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
    CREATE POLICY "service_all" ON paper_cash_book FOR ALL TO service_role USING (true) WITH CHECK (true);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
    CREATE POLICY "service_all" ON paper_cash_orders FOR ALL TO service_role USING (true) WITH CHECK (true);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;