-- Deactivate malformed universe_members rows (e.g. Wikipedia Nasdaq-100 fallback junk).
-- Safe to re-run: only touches active rows with invalid ticker patterns.

UPDATE universe_members
SET is_active = false,
    updated_at = timezone('utc', now())
WHERE is_active = true
  AND tier IN ('us_large', 'us_nasdaq100', 'us_mid', 'us_small', 'us_micro')
  AND (
    symbol ~ '\s'
    OR symbol ~ '[(),\[\]/''"\\]'
    OR length(symbol) > 15
    OR symbol !~ '^[A-Za-z][A-Za-z0-9.\-]{0,14}$'
  );