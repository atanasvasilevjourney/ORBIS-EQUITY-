-- Unified 200 EMA watchlist: WATCH / CONFIRMED context columns (pipeline + API)

ALTER TABLE ema200_features
    ADD COLUMN IF NOT EXISTS above60 NUMERIC,
    ADD COLUMN IF NOT EXISTS confirm_reversal BOOLEAN,
    ADD COLUMN IF NOT EXISTS weekly_above BOOLEAN;

NOTIFY pgrst, 'reload schema';