-- Split watchlist relative volume from Carver EWMAC on trend_radar.
ALTER TABLE trend_radar ADD COLUMN IF NOT EXISTS rel_volume REAL;