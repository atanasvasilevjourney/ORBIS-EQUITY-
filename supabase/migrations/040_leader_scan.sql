-- Ten-session leader book (paper). Signal at the close, fill at the next open.

CREATE TABLE IF NOT EXISTS leader_scan_runs (
    run_id          TEXT        PRIMARY KEY,
    asof_date       DATE        NOT NULL,
    names_held      SMALLINT,
    names_queued    SMALLINT,
    headline        TEXT,
    computed_at     TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_leader_scan_runs_asof ON leader_scan_runs (asof_date DESC);

CREATE TABLE IF NOT EXISTS leader_scan_book (
    symbol          TEXT        PRIMARY KEY,
    run_id          TEXT        REFERENCES leader_scan_runs(run_id),
    status          TEXT        NOT NULL CHECK (status IN ('HELD', 'QUEUED')),
    company_name    TEXT,
    sector          TEXT,
    etf             TEXT,
    entry_date      DATE,
    entry_px        DOUBLE PRECISION,
    last_px         DOUBLE PRECISION,
    ret_pct         DOUBLE PRECISION,
    ret20_pct       DOUBLE PRECISION,
    ext_pct         DOUBLE PRECISION,
    session_n       SMALLINT,
    rank            SMALLINT,
    computed_at     TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE leader_scan_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE leader_scan_book ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
    CREATE POLICY "anon_read" ON leader_scan_runs FOR SELECT TO anon USING (true);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
    CREATE POLICY "anon_read" ON leader_scan_book FOR SELECT TO anon USING (true);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
    CREATE POLICY "service_all" ON leader_scan_runs FOR ALL TO service_role USING (true) WITH CHECK (true);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
    CREATE POLICY "service_all" ON leader_scan_book FOR ALL TO service_role USING (true) WITH CHECK (true);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
