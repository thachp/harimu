-- harimu:destructive-reviewed
-- #1675: widen world_squares.zone for sea_lanes. The only DROP is world_squares_zone_check, re-added widened.
-- Existing rows still satisfy it. No row is rewritten or inserted.
-- #1730: preview's migration role is not the owner ("must be owner of table world_squares").
-- Skip the swap unless current_user has USAGE of pg_tables.tableowner. A missing table still hits ALTER and fails.
-- DROP IF EXISTS makes an owner rerun safe. The destructive scan still sees the DROP inside this block.
DO $$
DECLARE table_owner name;
BEGIN
  SELECT tableowner INTO table_owner FROM pg_tables WHERE schemaname = 'public' AND tablename = 'world_squares';
  IF table_owner IS NOT NULL AND NOT pg_has_role(current_user, table_owner, 'USAGE') THEN
    RAISE NOTICE '0142 skipped: current_user lacks USAGE of the world_squares owner';
  ELSE
    ALTER TABLE world_squares DROP CONSTRAINT IF EXISTS world_squares_zone_check;
    ALTER TABLE world_squares ADD CONSTRAINT world_squares_zone_check CHECK(zone IN ('heartland','frontier','wildlands','commons','sea_lanes'));
  END IF;
END $$;
