-- EMA200 edge rules: quality bundle + 8/21 structure state (nullable extensions)

ALTER TABLE ema200_features
    ADD COLUMN IF NOT EXISTS crossover_retest BOOLEAN,
    ADD COLUMN IF NOT EXISTS confirm_quality BOOLEAN,
    ADD COLUMN IF NOT EXISTS ema_structure_state TEXT,
    ADD COLUMN IF NOT EXISTS swing_low NUMERIC;

NOTIFY pgrst, 'reload schema';