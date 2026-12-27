-- 9/20 EMA intraday pullback scanner (optional snapshot cache; live API is primary).

CREATE TABLE IF NOT EXISTS strategy_920_scan_runs (
    session_date    DATE PRIMARY KEY,
    names           INTEGER,
    headline        TEXT,
    computed_at     TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS strategy_920_setups (
    symbol              TEXT NOT NULL,
    session_date        DATE NOT NULL,
    side                TEXT NOT NULL CHECK (side IN ('long', 'short')),
    phase               TEXT NOT NULL,
    score               NUMERIC,
    close               NUMERIC,
    ema9                NUMERIC,
    ema20               NUMERIC,
    vwap                NUMERIC,
    advance_pct         NUMERIC,
    dist_to_ema20_pct   NUMERIC,
    hod                 NUMERIC,
    lod                 NUMERIC,
    stop                NUMERIC,
    partial_target      NUMERIC,
    extension_target    NUMERIC,
    flags               JSONB,
    spark               JSONB,
    computed_at         TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (symbol, session_date, side)
);

CREATE INDEX IF NOT EXISTS idx_strategy_920_setups_session_score
    ON strategy_920_setups (session_date DESC, score DESC);

ALTER TABLE strategy_920_scan_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE strategy_920_setups ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
    CREATE POLICY "anon_read" ON strategy_920_scan_runs FOR SELECT TO anon USING (true);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
    CREATE POLICY "anon_read" ON strategy_920_setups FOR SELECT TO anon USING (true);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;