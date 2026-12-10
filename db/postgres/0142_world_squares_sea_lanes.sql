-- harimu:destructive-reviewed
-- #1675: widen world_squares.zone for sea_lanes. The only DROP is world_squares_zone_check, re-added widened.
-- Existing rows still satisfy it. No row is rewritten or inserted.
-- #1730 hotfix: the preview migration role does not own world_squares ("must be owner of table world_squares", same gap as 0123 / #1347), so the swap runs
-- only when the current role owns the table or is a member of its owner role (pg_has_role USAGE, which ALTER TABLE accepts). Otherwise it RAISEs a NOTICE and
-- skips: the migration succeeds either way and the old four-zone CHECK stays until the owner applies it. Nothing in the app writes zone='sea_lanes'. Safe to rerun.
DO $$
DECLARE
  table_owner name;
BEGIN
  SELECT t.tableowner INTO table_owner FROM pg_tables t WHERE t.schemaname = 'public' AND t.tablename = 'world_squares';
  IF table_owner IS NOT NULL AND NOT pg_has_role(current_user, table_owner, 'USAGE') THEN
    RAISE NOTICE '0142 skipped: % does not own world_squares (owner %), so world_squares_zone_check was not widened for sea_lanes', current_user, table_owner;
  ELSE
    ALTER TABLE world_squares DROP CONSTRAINT IF EXISTS world_squares_zone_check;
    ALTER TABLE world_squares ADD CONSTRAINT world_squares_zone_check CHECK(zone IN ('heartland','frontier','wildlands','commons','sea_lanes'));
  END IF;
END
$$;
