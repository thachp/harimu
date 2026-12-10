/** #1730 (hotfix, Tier L): Postgres 0142 widens world_squares_zone_check only when the migration role owns world_squares (or is a member of its owner role).
 *  Otherwise it RAISEs a NOTICE and skips, so preview (a non-owner role, "must be owner of table world_squares") still applies it. PGlite stands in for
 *  Postgres: SET ROLE to a role that does not own the table is the non-owner case. Nothing in the app writes zone='sea_lanes', so the skipped swap strands no write.
 *  Text pins use indexOf. Mutants run in mutantTree() copies only. The baseline accepts Node 22's "# pass N" and Node 24's "ℹ pass N". */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';

const PG0142 = 'db/postgres/0142_world_squares_sea_lanes.sql';
const sql0142 = readFileSync(PG0142, 'utf8');
const checkDef = async (pg) => (await pg.query("SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conname='world_squares_zone_check' AND conrelid='world_squares'::regclass")).rows.map((r) => r.d);
const widened = (defs) => defs.length === 1 && defs[0].indexOf("'sea_lanes'") !== -1;
const fresh = async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const pg = new PGlite(); await pg.waitReady;
  await pg.exec(readFileSync('db/postgres/0011_world_squares.sql', 'utf8'));
  return pg;
};
/** Runs 0142 as `role` (null = the table owner) and returns the NOTICE messages. */
const apply = async (pg, role = null) => {
  const notices = [];
  if (role) await pg.exec(`SET ROLE ${role}`);
  try { await pg.exec(sql0142, { onNotice: (n) => notices.push(n.message) }); } finally { if (role) await pg.exec('RESET ROLE'); }
  return notices;
};
const nonOwner = async (pg) => { await pg.exec('CREATE ROLE preview_migrator NOLOGIN; GRANT ALL ON world_squares TO preview_migrator; GRANT USAGE ON SCHEMA public TO preview_migrator'); return 'preview_migrator'; };

test('owner path: the owning role swaps the CHECK to include sea_lanes, no NOTICE, and a rerun is safe', async () => {
  const pg = await fresh();
  assert.equal(widened(await checkDef(pg)), false, 'fixture: the old four-zone CHECK');
  assert.deepEqual(await apply(pg), [], 'no skip NOTICE for the owner');
  assert.equal(widened(await checkDef(pg)), true);
  await pg.exec(`INSERT INTO world_squares (x,y,zone,terrain) VALUES (99,99,'sea_lanes','coast')`);
  await assert.rejects(pg.exec(`INSERT INTO world_squares (x,y,zone,terrain) VALUES (98,99,'ocean','coast')`));
  assert.deepEqual(await apply(pg), [], 'rerun');
  assert.equal(widened(await checkDef(pg)), true, 'rerun keeps exactly one widened CHECK');
  await pg.close();
});

test('owner path: a member of the owner role also swaps (ALTER TABLE accepts role membership)', async () => {
  const pg = await fresh();
  await pg.exec('CREATE ROLE table_owner NOLOGIN; ALTER TABLE world_squares OWNER TO table_owner; CREATE ROLE migrator_member NOLOGIN; GRANT table_owner TO migrator_member; GRANT USAGE ON SCHEMA public TO migrator_member');
  assert.deepEqual(await apply(pg, 'migrator_member'), []);
  assert.equal(widened(await checkDef(pg)), true);
  await pg.close();
});

test('non-owner path: the old SQL fails, the guarded SQL NOTICEs and skips without erroring, and reruns too', async () => {
  const pg = await fresh();
  const role = await nonOwner(pg);
  await pg.exec(`SET ROLE ${role}`);
  await assert.rejects(pg.exec("ALTER TABLE world_squares DROP CONSTRAINT IF EXISTS world_squares_zone_check"), /must be owner of table world_squares/, 'fixture: this is the preview failure');
  await pg.exec('RESET ROLE');
  const before = await checkDef(pg);
  for (const run of [1, 2]) {
    const notices = await apply(pg, role);
    assert.equal(notices.length, 1, `run ${run}: one NOTICE`);
    assert.ok(notices[0].indexOf('0142 skipped') !== -1 && notices[0].indexOf(role) !== -1 && notices[0].indexOf('does not own world_squares') !== -1, notices[0]);
  }
  assert.deepEqual(await checkDef(pg), before, 'the CHECK is untouched');
  assert.equal(widened(await checkDef(pg)), false);
  await apply(pg);
  assert.equal(widened(await checkDef(pg)), true, 'the owner applying it later widens for real');
  await pg.close();
});

test('sea_lanes writes: every write the code does is valid under the old CHECK, and no code path writes sea_lanes', async () => {
  // lib/map-zones.ts has extensionless imports, so it loads through the local-runtime bundle like sea-lanes-1675 does.
  const runtime = await localRuntime({ backend: 'sqlite' });
  const { nationSquaresUpsertSql, rareNodesSql, seedWorldSquares, worldSquaresSeedSql } = await runtime.importModule('lib/map-zones.ts');
  await runtime.close();
  const pg = await fresh();
  const role = await nonOwner(pg);
  await apply(pg, role);
  assert.equal(widened(await checkDef(pg)), false);
  await pg.exec(`SET ROLE ${role}`);
  // The seed, the per-nation upsert, the rare-node update and a purchase/founding-style update (zone='frontier') all still run under the four-zone CHECK.
  for (const statement of worldSquaresSeedSql(100, 'postgres')) await pg.exec(statement);
  for (const statement of nationSquaresUpsertSql('kindle')) await pg.exec(statement);
  for (const statement of rareNodesSql()) await pg.exec(statement);
  const wild = (await pg.query("SELECT x,y FROM world_squares WHERE zone='wildlands' AND owner IS NULL ORDER BY y,x LIMIT 1")).rows[0];
  assert.ok(wild, 'fixture: a wildlands square');
  await pg.exec(`UPDATE world_squares SET owner='kindle', zone='frontier' WHERE x=${wild.x} AND y=${wild.y}`);
  assert.equal((await pg.query(`SELECT zone FROM world_squares WHERE x=${wild.x} AND y=${wild.y}`)).rows[0].zone, 'frontier');
  // Under the old CHECK a sea_lanes write is rejected cleanly (a constraint violation), and nothing the app does attempts one.
  await assert.rejects(pg.exec(`UPDATE world_squares SET zone='sea_lanes' WHERE x=${wild.x} AND y=${wild.y}`), /world_squares_zone_check/);
  await pg.exec('RESET ROLE');
  assert.equal(seedWorldSquares().some((s) => s.zone === 'sea_lanes'), false, 'the seed has no sea_lanes square');
  assert.equal(worldSquaresSeedSql(100, 'postgres').concat(nationSquaresUpsertSql('kindle'), rareNodesSql()).some((s) => s.indexOf('sea_lanes') !== -1), false, 'no seed statement mentions sea_lanes');
  const walk = (dir) => readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : /\.(ts|tsx|mjs)$/.test(name) ? [path] : [];
  });
  const mentions = ['lib', 'app', 'worker', 'scripts'].flatMap(walk).filter((path) => readFileSync(path, 'utf8').indexOf('sea_lanes') !== -1).sort();
  assert.deepEqual(mentions, ['app/api/world/squares/route.ts', 'app/world-zones.tsx', 'lib/land-copy.ts', 'lib/map-zone-labels.ts', 'lib/map-zones.ts', 'lib/world-registry.ts'], 'only reads, labels, refusals and the widened boot DDL');
  for (const path of mentions) assert.equal(/zone\s*=\s*'sea_lanes'|'sea_lanes'\s*\)?\s*,\s*NULL|SET[^;`]*sea_lanes/i.test(readFileSync(path, 'utf8')), false, `${path} writes no sea_lanes zone`);
  await pg.close();
});

test('text pins: the swap sits in a DO block behind the owner check, the SQLite file is unchanged', () => {
  const at = (text, from = 0) => { const i = sql0142.indexOf(text, from); assert.notEqual(i, -1, text); return i; };
  assert.equal(sql0142.split('\n')[0], '-- harimu:destructive-reviewed', 'the review marker stays on line 1');
  const open = at('DO $$'), owner = at("FROM pg_tables t WHERE t.schemaname = 'public' AND t.tablename = 'world_squares'", open);
  const guard = at("IF table_owner IS NOT NULL AND NOT pg_has_role(current_user, table_owner, 'USAGE') THEN", owner);
  const notice = at("RAISE NOTICE '0142 skipped:", guard), other = at('ELSE', notice);
  const drop = at('DROP CONSTRAINT IF EXISTS world_squares_zone_check', other), add = at("ADD CONSTRAINT world_squares_zone_check CHECK(zone IN ('heartland','frontier','wildlands','commons','sea_lanes'))", drop);
  assert.ok(add < at('END IF;', add) && at('END IF;', add) < at('$$;', add), 'the swap is closed inside the block');
  assert.equal(sql0142.indexOf('DROP CONSTRAINT'), drop, 'the only DROP CONSTRAINT is the guarded one');
  assert.equal(sql0142.lastIndexOf('ADD CONSTRAINT'), add);
  const lite = readFileSync('drizzle/0142_world_squares_sea_lanes.sql', 'utf8');
  assert.equal(lite.indexOf('DO $$'), -1);
  assert.notEqual(lite.indexOf("CHECK(zone IN ('heartland','frontier','wildlands','commons','sea_lanes'))"), -1, 'SQLite still rebuilds the table');
});

test('mutants die: dropped owner check, inverted check, no NOTICE branch, unguarded SQL (mutantTree copies only, never db/)', () => {
  const unit = 'tests/migration-0142-owner-guard-1730.test.mjs';
  const guard = "IF table_owner IS NOT NULL AND NOT pg_has_role(current_user, table_owner, 'USAGE') THEN";
  const notice = /  {4}RAISE NOTICE '0142 skipped:[^\n]*\n/;
  const cases = [
    { find: guard, replace: 'IF false THEN', pattern: 'non-owner path' },
    { find: guard, replace: "IF table_owner IS NOT NULL AND pg_has_role(current_user, table_owner, 'USAGE') THEN", pattern: 'owner path: the owning role' },
    { find: guard, replace: "IF table_owner IS NOT NULL AND pg_has_role(current_user, table_owner, 'USAGE') THEN", pattern: 'non-owner path' },
    { find: "NOT pg_has_role(current_user, table_owner, 'USAGE')", replace: "current_user <> table_owner", pattern: 'owner path: a member' },
    { find: guard, replace: 'IF true THEN', pattern: 'non-owner path' },
    { find: "RAISE NOTICE '0142 skipped:", replace: "RAISE DEBUG '0142 skipped:", pattern: 'non-owner path' },
    { find: 'ALTER TABLE world_squares DROP CONSTRAINT IF EXISTS world_squares_zone_check;\n    ALTER TABLE world_squares ADD', replace: 'ALTER TABLE world_squares ADD', pattern: 'owner path: the owning role' },
    { whole: true, replace: "ALTER TABLE world_squares DROP CONSTRAINT IF EXISTS world_squares_zone_check;\nALTER TABLE world_squares ADD CONSTRAINT world_squares_zone_check CHECK(zone IN ('heartland','frontier','wildlands','commons','sea_lanes'));\n", pattern: 'non-owner path' },
  ];
  const previous = process.env.HARIMU_MUTANT_BACKENDS;
  process.env.HARIMU_MUTANT_BACKENDS = 'sqlite';
  const tree = mutantTree();
  let killed = 0;
  try {
    for (const pattern of new Set(cases.map((c) => c.pattern))) {
      const base = tree.run([unit], pattern);
      assert.equal(base.status, 0, `baseline for "${pattern}" must pass:\n${base.stdout}\n${base.stderr}`);
      assert.match(base.stdout, /^(?:ℹ|#) pass [1-9]/m, `baseline for "${pattern}" must run at least one test`);
    }
    for (const c of cases) {
      const restore = c.whole ? tree.mutate(PG0142, sql0142, `-- harimu:destructive-reviewed\n${c.replace}`) : tree.mutate(PG0142, c.find, c.replace);
      try {
        const result = tree.run([unit], c.pattern);
        assert.notEqual(result.status, 0, `mutant survived (${c.find ?? 'unguarded SQL'} => ${c.replace}):\n${result.stdout}\n${result.stderr}`);
        killed += 1;
      } finally { restore(); }
    }
    // The NOTICE line removed outright (the skip branch does nothing visible).
    const text = sql0142.match(notice);
    assert.ok(text, 'fixture: the NOTICE line');
    const restore = tree.mutate(PG0142, text[0], '    NULL;\n');
    try {
      const result = tree.run([unit], 'non-owner path');
      assert.notEqual(result.status, 0, `mutant survived (NOTICE removed):\n${result.stdout}\n${result.stderr}`);
      killed += 1;
    } finally { restore(); }
  } finally {
    tree.close();
    if (previous === undefined) delete process.env.HARIMU_MUTANT_BACKENDS;
    else process.env.HARIMU_MUTANT_BACKENDS = previous;
  }
  assert.equal(killed, cases.length + 1);
});
