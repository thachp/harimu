-- #1675: widen world_squares.zone for sea_lanes. SQLite cannot alter a CHECK, so the table is rebuilt (0138 pattern).
-- Every existing row and column is copied. No secondary indexes. No row is rewritten or inserted.
DROP TABLE IF EXISTS world_squares_zone_old;
ALTER TABLE world_squares RENAME TO world_squares_zone_old;
CREATE TABLE world_squares (
 x INTEGER NOT NULL, y INTEGER NOT NULL,
 zone TEXT NOT NULL CHECK(zone IN ('heartland','frontier','wildlands','commons','sea_lanes')),
 owner TEXT, terrain TEXT NOT NULL, resource TEXT, feature TEXT,
 PRIMARY KEY (x, y)
);
INSERT INTO world_squares (x,y,zone,owner,terrain,resource,feature)
 SELECT x,y,zone,owner,terrain,resource,feature FROM world_squares_zone_old;
DROP TABLE world_squares_zone_old;
