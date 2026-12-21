-- ============================================================================
-- Migration 040: Safe class rotation paper ledger (durable on serverless)
-- Single JSON document for the conservative profile book state.
-- ============================================================================

CREATE TABLE IF NOT EXISTS paper_class_ledger (
    profile     TEXT        PRIMARY KEY CHECK (profile IN ('conservative')),
    version     INTEGER     NOT NULL,
    payload     JSONB       NOT NULL,
    saved_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE paper_class_ledger ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
    CREATE POLICY "anon_read" ON paper_class_ledger FOR SELECT TO anon USING (true);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE POLICY "service_all" ON paper_class_ledger FOR ALL TO service_role USING (true) WITH CHECK (true);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;