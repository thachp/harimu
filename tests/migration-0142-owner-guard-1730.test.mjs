/** #1730: Postgres 0142 skips the zone CHECK swap when current_user does not own world_squares. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { hasReviewMarker, isDestructive, transactionProblem } from '../scripts/postgres-migrations.mjs';

const file = 'db/postgres/0142_world_squares_sea_lanes.sql';
const sql = () => readFileSync(file, 'utf8');
const dropStmt = 'ALTER TABLE world_squares DROP CONSTRAINT IF EXISTS world_squares_zone_check;';
const addStmt = "ALTER TABLE world_squares ADD CONSTRAINT world_squares_zone_check CHECK(zone IN ('heartland','frontier','wildlands','commons','sea_lanes'));";
const unguarded = `${dropStmt}\n${addStmt}`;
const oldTable = `CREATE TABLE world_squares (
 x INTEGER NOT NULL, y INTEGER NOT NULL,
 zone TEXT NOT NULL CHECK(zone IN ('heartland','frontier','wildlands','commons')),
 terrain TEXT NOT NULL,
 PRIMARY KEY (x, y)
)`;

const open = async () => { const pg = new PGlite(); await pg.waitReady; return pg; };
const noticeText = notice => typeof notice === 'string' ? notice : String(notice?.message ?? notice?.toString?.() ?? notice);

async function execCapturing(pg, text) {
  const notices = [];
  await pg.exec(text, { onNotice: notice => notices.push(noticeText(notice)) });
  return notices;
}

test('0142 source pins the owner guard and the runner does not split the $$ block', () => {
  const body = sql();
  assert.equal(body.indexOf('-- harimu:destructive-reviewed'), 0);
  const openBlock = body.indexOf('DO $$');
  const declared = body.indexOf('DECLARE table_owner name;');
  const ownerRead = body.indexOf("SELECT tableowner INTO table_owner FROM pg_tables WHERE schemaname = 'public' AND tablename = 'world_squares';");
  const guard = body.indexOf("IF table_owner IS NOT NULL AND NOT pg_has_role(current_user, table_owner, 'USAGE') THEN");
  const notice = body.indexOf("RAISE NOTICE '0142 skipped: current_user lacks USAGE of the world_squares owner';");
  const drop = body.indexOf(dropStmt);
  const add = body.indexOf(addStmt);
  const close = body.indexOf('END $$;');
  assert.ok(openBlock > 0 && declared > openBlock && ownerRead > declared && guard > ownerRead && notice > guard && drop > notice && add > drop && close > add);
  assert.equal(body.indexOf('$$', close + 'END $$;'.length), -1, 'the block closes once; a second $$ would be a split point');
  assert.equal(hasReviewMarker(body), true);
  assert.equal(isDestructive(body), true, 'DROP inside the DO block is still destructive');
  assert.equal(transactionProblem(body), null, 'BEGIN/END inside $$ are not transaction control');
  assert.match(transactionProblem(body.replaceAll('$$', '')), /transaction/, 'without $$ the same BEGIN would be rejected');
  const runner = readFileSync('scripts/postgres-migrations.mjs', 'utf8');
  const apply = runner.slice(runner.indexOf('export async function applyPostgresMigrations'), runner.indexOf('export const connectTimeoutMs'));
  const bootstrap = runner.slice(runner.indexOf('export async function bootstrapEmptyPostgres'), runner.indexOf('export async function connectPostgres'));
  assert.equal(apply.indexOf("split(';'"), -1);
  assert.ok(apply.indexOf('await db.exec(m.sql)') > 0 && bootstrap.indexOf('await db.exec(m.sql)') > 0, 'each migration is one exec, not statement pieces');
  assert.ok(runner.indexOf('const stripDollarQuoted = sql => sql.replace(/\\$([A-Za-z_]*)\\$[\\s\\S]*?\\$\\1\\$/g') > 0);
  const lite = readFileSync('drizzle/0142_world_squares_sea_lanes.sql', 'utf8');
  assert.equal(lite.indexOf('DO $$'), -1);
  assert.ok(lite.indexOf('DROP TABLE IF EXISTS world_squares_zone_old;') >= 0);
});

test('owner path widens the check, a rerun is safe, and a missing table fails', async () => {
  const pg = await open();
  try {
    await pg.exec(oldTable);
    assert.deepEqual((await pg.query("SELECT conname FROM pg_constraint WHERE conrelid = 'public.world_squares'::regclass AND contype = 'c'")).rows.map(row => row.conname), ['world_squares_zone_check']);
    const notices = await execCapturing(pg, sql());
    assert.equal(notices.some(line => line.includes('0142 skipped')), false);
    await pg.exec(`INSERT INTO world_squares (x,y,zone,terrain) VALUES (9,9,'sea_lanes','coast')`);
    assert.equal((await pg.query('SELECT zone FROM world_squares WHERE x=9 AND y=9')).rows[0].zone, 'sea_lanes');
    await execCapturing(pg, sql());
    await pg.exec(`INSERT INTO world_squares (x,y,zone,terrain) VALUES (8,9,'sea_lanes','coast')`);
    const def = (await pg.query("SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'world_squares_zone_check'")).rows[0].def;
    assert.match(def, /sea_lanes/);
  } finally { await pg.close(); }
  const missing = await open();
  try {
    await assert.rejects(execCapturing(missing, sql()), /world_squares/);
  } finally { await missing.close(); }
});

test('non-owner skips with a notice; the old check rejects sea_lanes and accepts frontier and commons', async () => {
  const pg = await open();
  try {
    await pg.exec(oldTable);
    await pg.exec('CREATE ROLE nonowner NOLOGIN');
    await pg.exec('GRANT USAGE ON SCHEMA public TO nonowner');
    await pg.exec('GRANT SELECT, INSERT, UPDATE ON world_squares TO nonowner');
    await pg.exec('SET ROLE nonowner');
    const seen = await pg.query("SELECT tableowner, pg_has_role(current_user, tableowner, 'USAGE') AS member FROM pg_tables WHERE schemaname = 'public' AND tablename = 'world_squares'");
    assert.equal(seen.rows.length, 1);
    assert.equal(seen.rows[0].member, false);
    await assert.rejects(pg.exec(unguarded), /must be owner of table world_squares/);
    const notices = await execCapturing(pg, sql());
    assert.ok(notices.some(line => line.includes('0142 skipped: current_user lacks USAGE of the world_squares owner')), notices.join('\n'));
    await pg.exec(`INSERT INTO world_squares (x,y,zone,terrain) VALUES (1,0,'frontier','plains')`);
    await pg.exec(`UPDATE world_squares SET zone='commons' WHERE x=1 AND y=0`);
    await assert.rejects(pg.exec(`UPDATE world_squares SET zone='sea_lanes' WHERE x=1 AND y=0`), /world_squares_zone_check/);
    assert.equal((await pg.query('SELECT zone FROM world_squares WHERE x=1 AND y=0')).rows[0].zone, 'commons');
    const again = await execCapturing(pg, sql());
    assert.ok(again.some(line => line.includes('0142 skipped')));
    await pg.exec('RESET ROLE');
    const def = (await pg.query("SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'world_squares_zone_check'")).rows[0].def;
    assert.equal(def.includes('sea_lanes'), false);
  } finally { await pg.close(); }
});
