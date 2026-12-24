-- Optional display name on fundamentals_snapshot (denormalized from universe_members).
ALTER TABLE fundamentals_snapshot
    ADD COLUMN IF NOT EXISTS company_name TEXT;

UPDATE fundamentals_snapshot AS f
SET company_name = u.company_name
FROM universe_members AS u
WHERE f.symbol = u.symbol
  AND f.company_name IS NULL
  AND u.company_name IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_fundamentals_company_name
    ON fundamentals_snapshot (company_name);