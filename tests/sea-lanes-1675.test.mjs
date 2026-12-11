/** #1675: sea_lanes zone. CHECK widening (0142) is ungated. The legend and GET /api/world/squares zones/rules list it only when UI_PACK index 84 is "true". */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { FLAG_PACKS } from '../lib/flag-pack.mjs';
import { SEA_LANES_FLAG, listedZoneOrder, seaLanesListed, zoneOrder } from '../lib/map-zone-labels.ts';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';

const four = ['heartland', 'frontier', 'wildlands', 'commons'];
const five = [...four, 'sea_lanes'];
const cols = ['x', 'y', 'zone', 'owner', 'terrain', 'resource', 'feature'];
const lite0142 = () => readFileSync('drizzle/0142_world_squares_sea_lanes.sql', 'utf8');
const splitSql = sql => sql.replace(/^\s*--.*$/gm, '').split(';').map(s => s.trim()).filter(Boolean);

class D1Statement {
  constructor(db, sql, params = []) { this.db = db; this.sql = sql; this.params = params; }
  bind(...params) { return new D1Statement(this.db, this.sql, params); }
  async run() { const result = this.db.sqlite.prepare(this.sql).run(...this.params); return { success: true, meta: { changes: result.changes } }; }
}
/** D1-style: one prepare per statement, applied together in a batch, as LocalD1 does. */
class D1 {
  constructor(sqlite) { this.sqlite = sqlite; }
  prepare(sql) { return new D1Statement(this, sql); }
  async batch(statements) {
    this.sqlite.exec('BEGIN IMMEDIATE');
    try { const results = []; for (const statement of statements) results.push(await statement.run()); this.sqlite.exec('COMMIT'); return results; }
    catch (error) { this.sqlite.exec('ROLLBACK'); throw error; }
  }
}
const d1Exec = async (sqlite, sql) => { const db = new D1(sqlite); await db.batch(splitSql(sql).map(statement => db.prepare(statement))); };

function bootSchema() {
  const src = readFileSync('lib/map-zones.ts', 'utf8');
  const ddl = src.match(/const worldSquaresDdl = \(zones: string\) => (`[\s\S]*?`);/)[1];
  const zones0011 = eval(src.match(/const zones0011 = ("[^"]*");/)[1]);
  const arg = src.match(/export const worldSquaresSchema = worldSquaresDdl\(([\s\S]*?)\);/)[1];
  return new Function('zones0011', `const worldSquaresDdl = zones => ${ddl};\nreturn worldSquaresDdl(${arg});`)(zones0011);
}

const tableCols = db => db.prepare('PRAGMA table_info(world_squares)').all().map(c => c.name);
const tableRows = db => db.prepare(`SELECT ${cols.join(',')} FROM world_squares ORDER BY y,x`).all().map(row => ({ ...row }));

async function rebuilt(apply) {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync('drizzle/0011_world_squares.sql', 'utf8'));
  db.exec(`UPDATE world_squares SET zone='frontier', owner='kindle', terrain='coast', resource='ore', feature='capital' WHERE x=0 AND y=0`);
  const beforeCols = tableCols(db), before = tableRows(db);
  assert.deepEqual(beforeCols, cols);
  assert.ok(before.length > 100);
  assert.ok(before.some(row => row.owner === null && row.resource === null && row.feature === null));
  assert.deepEqual(before.find(row => row.x === 0 && row.y === 0), { x: 0, y: 0, zone: 'frontier', owner: 'kindle', terrain: 'coast', resource: 'ore', feature: 'capital' });
  await apply(db, lite0142());
  assert.deepEqual(tableCols(db), beforeCols, 'every column survives the rebuild');
  assert.deepEqual(tableRows(db), before, 'every row survives the rebuild');
  assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='world_squares_zone_old'").get(), undefined);
  await apply(db, `INSERT INTO world_squares (x,y,zone,terrain) VALUES (99,99,'sea_lanes','coast')`);
  await assert.rejects(async () => { await apply(db, `INSERT INTO world_squares (x,y,zone,terrain) VALUES (98,99,'ocean','coast')`); });
  assert.equal(db.prepare('SELECT zone FROM world_squares WHERE x=99 AND y=99').get().zone, 'sea_lanes');
  db.close();
}

test('sqlite rebuild keeps every column and CHECK accepts sea_lanes', () => rebuilt((db, sql) => db.exec(sql)));
test('d1-style rebuild keeps every column and CHECK accepts sea_lanes', () => rebuilt((db, sql) => d1Exec(db, sql)));

test('pglite CHECK accepts sea_lanes and keeps every column', async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const pg = new PGlite(); await pg.waitReady;
  await pg.exec(readFileSync('db/postgres/0011_world_squares.sql', 'utf8'));
  await pg.exec(`UPDATE world_squares SET zone='frontier', owner='kindle', terrain='coast', resource='ore', feature='capital' WHERE x=0 AND y=0`);
  const dump = async () => (await pg.query(`SELECT ${cols.join(',')} FROM world_squares ORDER BY y,x`)).rows;
  const names = async () => (await pg.query("SELECT column_name FROM information_schema.columns WHERE table_name='world_squares' ORDER BY ordinal_position")).rows.map(row => row.column_name);
  const before = await dump(), beforeCols = await names();
  assert.deepEqual(beforeCols, cols);
  assert.ok(before.some(row => row.owner === null && row.resource === null && row.feature === null));
  await pg.exec(readFileSync('db/postgres/0142_world_squares_sea_lanes.sql', 'utf8'));
  assert.deepEqual(await names(), beforeCols);
  assert.deepEqual(await dump(), before);
  await pg.exec(`INSERT INTO world_squares (x,y,zone,terrain) VALUES (99,99,'sea_lanes','coast')`);
  await assert.rejects(pg.exec(`INSERT INTO world_squares (x,y,zone,terrain) VALUES (98,99,'ocean','coast')`));
  assert.equal((await pg.query('SELECT zone FROM world_squares WHERE x=99 AND y=99')).rows[0].zone, 'sea_lanes');
  await pg.close();
});

test('boot schema CHECK accepts sea_lanes', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(bootSchema());
  db.exec(`INSERT INTO world_squares (x,y,zone,terrain) VALUES (0,0,'sea_lanes','coast')`);
  assert.throws(() => db.exec(`INSERT INTO world_squares (x,y,zone,terrain) VALUES (1,0,'ocean','coast')`));
  db.close();
});

test('flag is UI_PACK index 84 by indexOf; five zones with it on, four with it off', () => {
  assert.equal(SEA_LANES_FLAG, 'NEXT_PUBLIC_HARIMU_SEA_LANES');
  assert.equal(FLAG_PACKS.HARIMU_UI_PACK.indexOf(SEA_LANES_FLAG), 84);
  assert.equal(FLAG_PACKS.HARIMU_UI_PACK.indexOf('NEXT_PUBLIC_HARIMU_CLIMATE_BIOME'), 83);
  assert.equal(FLAG_PACKS.HARIMU_UI_PACK.length, 86);
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.includes(SEA_LANES_FLAG), false);
  for (const value of [undefined, '', 'false', 'TRUE', '1']) assert.equal(seaLanesListed(value), false);
  assert.equal(seaLanesListed('true'), true);
  assert.deepEqual(listedZoneOrder(true), five);
  assert.deepEqual([...zoneOrder], five);
  assert.deepEqual(listedZoneOrder(false), four);
  const colors = Object.fromEntries([...readFileSync('app/world-zones.tsx', 'utf8').match(/export const zoneColors[^{]*\{([^}]+)\}/)[1].matchAll(/(\w+): '([^']+)'/g)].map(m => [m[1], m[2]]));
  const fill = readFileSync('app/world-zones.tsx', 'utf8').match(/export const unknownLandFill = '([^']+)'/)[1];
  for (const z of zoneOrder) { assert.equal(typeof colors[z], 'string', z); assert.notEqual(colors[z], fill, z); }
  assert.equal(colors.sea_lanes, '#4a7fa8');
  assert.equal(new Set(Object.values(colors)).size, zoneOrder.length);
});

test('flag off listing is four zones and byte-identical; purchase and founding on sea_lanes are refused', async () => {
  const r = await localRuntime();
  try {
    const unset = await r.call('world/squares');
    r.setFixtureEnv(SEA_LANES_FLAG, 'false');
    const off = await r.call('world/squares');
    assert.equal(JSON.stringify(off.data), JSON.stringify(unset.data), 'flag false is byte-identical to flag unset');
    assert.deepEqual(Object.keys(off.data.zones), four);
    assert.deepEqual(Object.keys(off.data.rules), four);
    r.setFixtureEnv(SEA_LANES_FLAG, 'true');
    const on = await r.call('world/squares');
    assert.deepEqual(Object.keys(on.data.zones), five);
    assert.deepEqual(Object.keys(on.data.rules), five);
    assert.equal(on.data.zones.sea_lanes, 'Sea lanes');
    assert.equal(on.data.rules.sea_lanes, 'Not ownable');
    const withoutListing = data => { const rest = { ...data }; delete rest.zones; delete rest.rules; return rest; };
    assert.deepEqual(withoutListing(on.data), withoutListing(off.data), 'flag on does not change squares');
    assert.equal(on.data.squares.some(s => s.zone === 'sea_lanes'), false, 'no seeded sea_lanes square');
    const zonesMod = await r.importModule('lib/map-zones.ts');
    assert.equal(zonesMod.seedWorldSquares().some(s => s.zone === 'sea_lanes'), false);
    await r.db.prepare(`UPDATE world_squares SET zone='sea_lanes', owner=NULL WHERE x=9 AND y=8`).run();
    r.setSquarePurchase(true);
    const buy = await r.call('world/registry', 'alice', { action: 'buy-square', x: 9, y: 8, requestId: 'sea-lanes-buy-01' });
    assert.equal(buy.status, 409);
    assert.equal(buy.data.error, 'Not ownable');
    assert.equal(buy.data.reason, 'sea_lanes');
    assert.equal((await r.db.prepare('SELECT owner FROM world_squares WHERE x=9 AND y=8').first()).owner, null);
    r.setCityFounding(true);
    await r.db.prepare(`UPDATE world_squares SET zone='sea_lanes', owner=NULL, feature=NULL WHERE x=21 AND y=13`).run();
    const found = await r.call('world/found-city', 'alice', { action: 'kindle-charter', x: 21, y: 13, name: 'Emberford', requestId: 'sea-lanes-found1' });
    assert.equal(found.status, 409);
    assert.equal(found.data.error, 'Cities can only be founded on Wildlands.');
    assert.equal(Number((await r.db.prepare('SELECT COUNT(*) AS n FROM world_cities').first()).n), 0);
  } finally { await r.close(); }
});

test('mutants: CHECK missing sea_lanes, zoneColors missing it, and a flag-off leak are caught', () => {
  const tree = mutantTree();
  const cases = [
    { file: 'drizzle/0142_world_squares_sea_lanes.sql', find: "'commons','sea_lanes'", replace: "'commons'", pattern: 'sqlite rebuild keeps every column' },
    { file: 'db/postgres/0142_world_squares_sea_lanes.sql', find: "'commons','sea_lanes'", replace: "'commons'", pattern: 'pglite CHECK accepts sea_lanes' },
    { file: 'lib/map-zones.ts', find: "worldSquaresDdl(`${zones0011},'sea_lanes'`)", replace: 'worldSquaresDdl(zones0011)', pattern: 'boot schema CHECK accepts sea_lanes' },
    { file: 'app/world-zones.tsx', find: ", sea_lanes: '#4a7fa8'", replace: '', pattern: 'five zones with it on, four with it off' },
    { file: 'app/api/world/squares/route.ts', find: 'flagOn(env, SEA_LANES_FLAG)', replace: 'true', pattern: 'flag off listing is four zones' },
    { file: 'app/world-zones.tsx', find: 'listedZoneOrder(seaLanes)', replace: 'zoneOrder', pattern: 'four zones with their', tests: 'tests/zone-legend-1017.test.mjs' },
    { file: 'app/world-zones.tsx', find: 'listedZoneOrder(seaLanes)', replace: 'listedZoneOrder(false)', pattern: 'sea lanes flag on', tests: 'tests/zone-legend-1017.test.mjs' },
  ];
  try {
    for (const c of cases) {
      const restore = tree.mutate(c.file, c.find, c.replace);
      try {
        const result = tree.run([c.tests ?? 'tests/sea-lanes-1675.test.mjs'], c.pattern);
        assert.notEqual(result.status, 0, `mutant survived (${c.file} ${c.find}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
  } finally { tree.close(); }
});
