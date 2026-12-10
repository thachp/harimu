-- harimu:destructive-reviewed
-- #1675: widen world_squares.zone for sea_lanes. The only DROP is world_squares_zone_check, re-added widened.
-- Existing rows still satisfy it. No row is rewritten or inserted.
ALTER TABLE world_squares DROP CONSTRAINT IF EXISTS world_squares_zone_check;
ALTER TABLE world_squares ADD CONSTRAINT world_squares_zone_check CHECK(zone IN ('heartland','frontier','wildlands','commons','sea_lanes'));
