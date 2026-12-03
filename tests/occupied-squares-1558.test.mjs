/** #1558: occupied squares on GET /api/world/ownership. Gated by HARIMU_MAP_OVERLAYS_ENABLED and HARIMU_WAR_ENABLED. No new flag. SQLite and PGlite. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { occupiedSquares } from '../lib/map-ownership.ts';
import { localRuntime } from './helpers/local-runtime.mjs';

const T = 1_700_000_000;
const IN_A = [21, 4], IN_B = [15, 7], OUT = [2, 20], KEPT = [18, 4], BACK = [6, 4];
const held = [OUT, IN_B, IN_A];

test('occupiedSquares keeps a square the capturer still owns, once, sorted by x then y', () => {
  const squares = [
    { x: 21, y: 4, owner: 'kindle' }, { x: 2, y: 20, owner: 'kindle' }, { x: 15, y: 7, owner: 'aurelle' },
    { x: 18, y: 4, owner: 'korund' }, { x: 6, y: 4, owner: 'kindle' },
  ];
  const transfers = [
    { x: 21, y: 4, toNation: 'kindle' }, { x: 21, y: 4, toNation: 'aurelle' }, { x: 2, y: 20, toNation: 'kindle' },
    { x: 15, y: 7, toNation: 'kindle' }, { x: 15, y: 7, toNation: 'aurelle' }, { x: 0, y: 0, toNation: 'kindle' },
    { x: 18, y: 4, toNation: 'korund' }, { x: 6, y: 4, toNation: 'korund' },
  ];
  assert.deepEqual(occupiedSquares(transfers, squares), [[2, 20], [15, 7], [18, 4], [21, 4]]);
});

for (const backend of ['sqlite', 'postgres']) test(`ownership occupied squares (${backend})`, async t => {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  const sql = []; const prepare = r.db.prepare.bind(r.db);
  r.db.prepare = q => { sql.push(q); return prepare(q); };
  const run = (q, ...bind) => r.db.prepare(q).bind(...bind).run();
  const count = async table => Number((await r.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first()).n);
  const keysOf = data => Object.keys(data);
  const occupied = async () => (await r.call('world/ownership')).data.occupied;

  r.setFixtureEnv('HARIMU_WAR_ENABLED', 'true');
  const hidden = await r.call('world/ownership');
  assert.equal(hidden.status, 404); assert.equal(sql.length, 0, 'ownership flag off opens no database');
  assert.equal(hidden.cache, 'private, no-store');
  assert.equal('occupied' in hidden.data, false);

  r.setMapOverlays(true); r.setFixtureEnv('HARIMU_WAR_ENABLED', 'false'); sql.length = 0;
  const warOff = await r.call('world/ownership');
  assert.equal(warOff.status, 200); assert.equal(warOff.cache, 'public, max-age=60');
  assert.deepEqual(keysOf(warOff.data), ['width', 'height', 'cells', 'totals'], 'war off: no occupied key');
  assert.ok(sql.every(q => !/city_capture_squares|war_frontier_transfers/.test(q)), 'war off does not read transfers');
  assert.ok(sql.every(q => /^\s*SELECT/i.test(q)), 'read-only');
  const baseline = JSON.stringify(warOff.data);

  r.setFixtureEnv('HARIMU_WAR_ENABLED', undefined); sql.length = 0;
  const unset = await r.call('world/ownership');
  assert.equal(JSON.stringify(unset.data), baseline, 'unset war flag is byte-identical to war off');
  assert.ok(sql.every(q => !/city_capture_squares|war_frontier_transfers/.test(q)));

  r.setFixtureEnv('HARIMU_WAR_ENABLED', 'true');
  const empty = await r.call('world/ownership');
  assert.equal(empty.cache, 'public, max-age=60');
  assert.deepEqual(keysOf(empty.data), ['width', 'height', 'cells', 'totals', 'contested', 'occupied']);
  assert.deepEqual(empty.data.occupied, []); assert.deepEqual(empty.data.contested, []);
  assert.deepEqual(empty.data.cells, warOff.data.cells); assert.deepEqual(empty.data.totals, warOff.data.totals);

  const war = (id, pair, ended) => run('INSERT INTO wars (id,request_id,pair_key,attacker_nation,defender_nation,declared_by,declared_at,mobilization_ends_at,ended_at,end_kind) VALUES (?,?,?,?,?,?,?,?,?,?)', id, `rq-${id}`, pair, 'kindle', 'korund', 'test', T, T + 172800, ended ? T + 10 : null, ended ? 'treaty' : null);
  const siege = (id, warId, key, centre, attacker, defender) => run('INSERT INTO city_sieges (id,war_id,city_key,city_kind,center_x,center_y,attacker_nation,defender_nation,created_at,captured_at) VALUES (?,?,?,?,?,?,?,?,?,?)', id, warId, key, 'founded', centre[0], centre[1], attacker, defender, T, T + 20);
  const capture = (id, siegeId, warId, attacker, defender, n) => run('INSERT INTO city_captures (id,siege_id,war_id,request_id,attacker_nation,defender_nation,squares_transferred,squares_kept_private,captured_at) VALUES (?,?,?,?,?,?,?,?,?)', id, siegeId, warId, `rq-${id}`, attacker, defender, n, 0, T + 20);
  const moved = (id, x, y, from, to) => run('INSERT INTO city_capture_squares (capture_id,x,y,from_nation,to_nation) VALUES (?,?,?,?,?)', id, x, y, from, to);
  const battle = (id, warId, x, y, from, to) => run('INSERT INTO war_frontier_transfers (id,war_id,battle_key,request_id,x,y,from_nation,to_nation,transferred_at) VALUES (?,?,?,?,?,?,?,?,?)', id, warId, `bk-${id}`, `rq-${id}`, x, y, from, to, T + 21);
  const own = (x, y, nation) => run('UPDATE world_squares SET owner=? WHERE x=? AND y=?', nation, x, y);

  await war('w-open', 'pair-open', false);
  await siege('s-open', 'w-open', 'city:open', IN_A, 'kindle', 'korund');
  await capture('cap-open', 's-open', 'w-open', 'kindle', 'korund', 2);
  await moved('cap-open', IN_A[0], IN_A[1], 'korund', 'kindle');
  await moved('cap-open', IN_B[0], IN_B[1], 'korund', 'kindle');
  await own(IN_A[0], IN_A[1], 'kindle'); await own(IN_B[0], IN_B[1], 'kindle');
  assert.deepEqual(await occupied(), [IN_B, IN_A], 'a city capture during an open war is occupied');

  await battle('wft-dup', 'w-open', IN_A[0], IN_A[1], 'korund', 'kindle');
  await battle('wft-out', 'w-open', OUT[0], OUT[1], 'aurelle', 'kindle');
  await own(OUT[0], OUT[1], 'kindle');
  assert.deepEqual(await occupied(), held, 'both tables, each square once, sorted by x then y');

  await own(IN_B[0], IN_B[1], 'aurelle');
  assert.deepEqual(await occupied(), [OUT, IN_A], 'a square later re-owned by someone else is not occupied');
  await own(IN_B[0], IN_B[1], 'kindle');
  assert.deepEqual(await occupied(), held);

  await war('w-end', 'pair-end', true);
  await siege('s-kept', 'w-end', 'city:kept', KEPT, 'korund', 'kindle');
  await capture('cap-kept', 's-kept', 'w-end', 'korund', 'kindle', 1);
  await moved('cap-kept', KEPT[0], KEPT[1], 'kindle', 'korund');
  await battle('wft-back', 'w-end', BACK[0], BACK[1], 'kindle', 'korund');
  assert.deepEqual(await occupied(), held, 'an ended war contributes nothing: a retained square and a reverted square stay out');

  const captures = await count('city_capture_squares'), battles = await count('war_frontier_transfers'), wars = await count('wars'), squares = await count('world_squares');
  sql.length = 0;
  const first = await r.call('world/ownership'), second = await r.call('world/ownership');
  assert.equal(JSON.stringify(first.data), JSON.stringify(second.data));
  assert.deepEqual(first.data.occupied, held);
  assert.equal(await count('city_capture_squares'), captures); assert.equal(await count('war_frontier_transfers'), battles);
  assert.equal(await count('wars'), wars); assert.equal(await count('world_squares'), squares);
  assert.ok(sql.some(q => /city_capture_squares/.test(q)) && sql.some(q => /war_frontier_transfers/.test(q)));
  assert.ok(sql.every(q => /^\s*SELECT/i.test(q)), `read-only: ${sql.filter(q => !/^\s*SELECT/i.test(q)).join(' | ')}`);
  assert.equal(first.cache, 'public, max-age=60');

  const map = (await r.call('world/squares')).data.squares;
  const { korundFogSquares } = await r.importModule('lib/korund-map-fog.ts');
  const visible = new Set(korundFogSquares(map).map(s => `${s.x},${s.y}`));
  const fogged = held.filter(([x, y]) => visible.has(`${x},${y}`));
  assert.deepEqual(fogged, [IN_B, IN_A], 'the far square sits outside the Korund fog');
  assert.ok(fogged.length > 0 && fogged.length < held.length);
  await r.db.prepare("UPDATE citizens SET nation_id='korund' WHERE clerk_user_id='alice'").run();
  r.setFixtureEnv('HARIMU_KORUND_MAP_FOG_ENABLED', 'true');
  const korund = await r.call('world/ownership', 'alice');
  const other = await r.call('world/ownership', 'bob');
  assert.equal(korund.cache, 'private, no-store');
  assert.deepEqual(korund.data.occupied, fogged);
  assert.deepEqual(other.data.occupied, held, 'a non-Korund viewer is unchanged');
  r.setFixtureEnv('HARIMU_KORUND_MAP_FOG_ENABLED', 'false');
  const fogOff = await r.call('world/ownership', 'alice');
  assert.equal(fogOff.cache, 'public, max-age=60');
  assert.deepEqual(fogOff.data.occupied, held);

  const fail = (pattern, error) => { r.db.prepare = q => pattern.test(q) ? { bind() { return this; }, all: async () => { throw error; } } : prepare(q); };
  const missing = name => [new Error(`no such table: ${name}`), Object.assign(new Error(`PostgreSQL operation failed (42P01): relation "${name}" does not exist.`), { code: '42P01' })];
  fail(/city_capture_squares/, new Error('disk I/O error'));
  await assert.rejects(() => r.call('world/ownership'), /disk I\/O/);
  fail(/war_frontier_transfers/, new Error('disk I/O error'));
  await assert.rejects(() => r.call('world/ownership'), /disk I\/O/);
  for (const error of missing('city_capture_squares')) {
    fail(/city_capture_squares/, error);
    const body = await r.call('world/ownership');
    assert.equal(body.status, 200, error.message);
    assert.deepEqual(body.data.occupied, [OUT, IN_A], 'a missing capture table still returns battle transfers');
  }
  for (const error of missing('war_frontier_transfers')) {
    fail(/war_frontier_transfers/, error);
    const body = await r.call('world/ownership');
    assert.equal(body.status, 200, error.message);
    assert.deepEqual(body.data.occupied, [IN_B, IN_A]);
  }
  for (const error of missing('city_capture_squares')) {
    fail(/city_capture_squares|war_frontier_transfers/, error);
    const body = await r.call('world/ownership');
    assert.equal(body.status, 200, error.message);
    assert.deepEqual(body.data.occupied, []);
    assert.deepEqual(body.data.cells, first.data.cells);
  }
  r.db.prepare = prepare;

  await run('UPDATE wars SET ended_at=?, end_kind=? WHERE id=?', T + 50, 'treaty', 'w-open');
  assert.deepEqual(await occupied(), [], 'squares the capturer still holds are not occupied once the war has ended');
  await own(IN_A[0], IN_A[1], null);
  assert.deepEqual(await occupied(), [], 'a peace-reverted square stays unoccupied');
});
