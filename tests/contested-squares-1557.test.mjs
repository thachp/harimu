/** #1557: contested squares on GET /api/world/ownership. Gated by HARIMU_MAP_OVERLAYS_ENABLED and HARIMU_WAR_ENABLED. No new flag. SQLite and PGlite. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { claimSquares } from '../lib/siege.ts';
import { contestedSquares } from '../lib/map-ownership.ts';
import { WORLD_GRID } from '../lib/globe-mapping.ts';
import { localRuntime } from './helpers/local-runtime.mjs';

const byXY = (a, b) => a[0] - b[0] || a[1] - b[1];
const block = (kind, centre) => claimSquares(kind, centre, WORLD_GRID).map(({ x, y }) => [x, y]).sort(byXY);
const union = (...parts) => {
  const seen = new Set(), out = [];
  for (const part of parts) for (const p of part) { const key = `${p[0]},${p[1]}`; if (seen.has(key)) continue; seen.add(key); out.push(p); }
  return out.sort(byXY);
};
const T = 1_700_000_000;
const EDGE = { x: 29, y: 23 }, A = { x: 10, y: 10 }, B = { x: 12, y: 10 };

test('contestedSquares clips to the grid, lists an overlap once, and sorts by x then y', () => {
  const edge = contestedSquares([{ cityKind: 'founded', centre: EDGE }], WORLD_GRID);
  assert.deepEqual(edge, block('founded', EDGE));
  assert.equal(edge.length, 9, 'radius 2 at the far corner clips 25 down to 9');
  assert.ok(edge.every(([x, y]) => x >= 27 && x < WORLD_GRID.width && y >= 21 && y < WORLD_GRID.height));
  const both = contestedSquares([{ cityKind: 'founded', centre: A }, { cityKind: 'founded', centre: B }], WORLD_GRID);
  assert.deepEqual(both, union(block('founded', A), block('founded', B)));
  assert.ok(both.length < block('founded', A).length + block('founded', B).length);
  assert.deepEqual(contestedSquares([{ cityKind: 'outpost', centre: { x: 0, y: 0 } }], WORLD_GRID), [[0, 0]]);
});

for (const backend of ['sqlite', 'postgres']) test(`ownership contested squares (${backend})`, async t => {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  const sql = []; const prepare = r.db.prepare.bind(r.db);
  r.db.prepare = q => { sql.push(q); return prepare(q); };
  const run = (q, ...bind) => r.db.prepare(q).bind(...bind).run();
  const count = async table => Number((await r.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first()).n);
  const keysOf = data => Object.keys(data);

  r.setFixtureEnv('HARIMU_WAR_ENABLED', 'true');
  const hidden = await r.call('world/ownership');
  assert.equal(hidden.status, 404); assert.equal(sql.length, 0, 'ownership flag off opens no database');
  assert.equal(hidden.cache, 'private, no-store');

  r.setMapOverlays(true); r.setFixtureEnv('HARIMU_WAR_ENABLED', 'false'); sql.length = 0;
  const warOff = await r.call('world/ownership');
  assert.equal(warOff.status, 200); assert.equal(warOff.cache, 'public, max-age=60');
  assert.deepEqual(keysOf(warOff.data), ['width', 'height', 'cells', 'totals'], 'war off: no contested key');
  assert.ok(sql.every(q => !/city_sieges/.test(q)), 'war off does not read sieges');
  assert.ok(sql.every(q => /^\s*SELECT/i.test(q)), 'read-only');
  const baseline = JSON.stringify(warOff.data);

  r.setFixtureEnv('HARIMU_WAR_ENABLED', undefined); sql.length = 0;
  const unset = await r.call('world/ownership');
  assert.equal(JSON.stringify(unset.data), baseline, 'unset war flag is byte-identical to war off');
  assert.ok(sql.every(q => !/city_sieges/.test(q)));

  r.setFixtureEnv('HARIMU_WAR_ENABLED', 'true');
  const empty = await r.call('world/ownership');
  assert.equal(empty.cache, 'public, max-age=60');
  assert.deepEqual(keysOf(empty.data), ['width', 'height', 'cells', 'totals', 'contested', 'occupied']);
  assert.deepEqual(empty.data.contested, []);
  assert.deepEqual(empty.data.occupied, []);
  assert.deepEqual(empty.data.cells, warOff.data.cells); assert.deepEqual(empty.data.totals, warOff.data.totals);

  const war = (id, pair, ended) => run('INSERT INTO wars (id,request_id,pair_key,attacker_nation,defender_nation,declared_by,declared_at,mobilization_ends_at,ended_at,end_kind) VALUES (?,?,?,?,?,?,?,?,?,?)', id, `rq-${id}`, pair, 'korund', 'kindle', 'test', T, T + 172800, ended ? T + 10 : null, ended ? 'treaty' : null);
  const siege = (id, warId, key, kind, centre, captured) => run('INSERT INTO city_sieges (id,war_id,city_key,city_kind,center_x,center_y,attacker_nation,defender_nation,created_at,captured_at) VALUES (?,?,?,?,?,?,?,?,?,?)', id, warId, key, kind, centre.x, centre.y, 'korund', 'kindle', T, captured ? T + 20 : null);
  await war('w-open', 'pair-open', false); await war('w-end', 'pair-end', true);
  await siege('s-edge', 'w-open', 'city:edge', 'founded', EDGE, false);
  await run('INSERT INTO siege_assaults (request_id,siege_id,assault_day,assaulted_at) VALUES (?,?,?,?)', 'as-edge', 's-edge', 100, T);
  const open = await r.call('world/ownership');
  assert.deepEqual(open.data.contested, block('founded', EDGE));
  assert.equal(open.cache, 'public, max-age=60');

  await siege('s-out', 'w-open', 'outpost:edge', 'outpost', { x: 0, y: 0 }, false);
  assert.deepEqual((await r.call('world/ownership')).data.contested, union([[0, 0]], block('founded', EDGE)));
  await run('UPDATE city_sieges SET captured_at=? WHERE id=?', T + 20, 's-out');
  await siege('s-ended', 'w-end', 'city:ended', 'founded', A, false);
  const still = await r.call('world/ownership');
  assert.deepEqual(still.data.contested, block('founded', EDGE), 'a captured city and an ended-war siege are not marked');

  // #933: a partial capture leaves captured_at NULL, so the whole claim block stays contested, including the square already moved.
  await run('INSERT INTO city_captures (id,siege_id,war_id,request_id,attacker_nation,defender_nation,squares_transferred,squares_kept_private,captured_at) VALUES (?,?,?,?,?,?,?,?,?)', 'cap-partial', 's-edge', 'w-open', 'rq-partial', 'korund', 'kindle', 1, 0, T + 30);
  await run('INSERT INTO city_capture_squares (capture_id,x,y,from_nation,to_nation) VALUES (?,?,?,?,?)', 'cap-partial', EDGE.x, EDGE.y, 'kindle', 'korund');
  assert.deepEqual((await r.call('world/ownership')).data.contested, block('founded', EDGE), 'partial capture under the weekly cap stays contested');
  await run('UPDATE city_sieges SET captured_at=? WHERE id=?', T + 40, 's-edge');
  assert.deepEqual((await r.call('world/ownership')).data.contested, [], 'full capture is not contested');

  await siege('s-a', 'w-open', 'city:a', 'founded', A, false);
  await siege('s-b', 'w-open', 'city:b', 'founded', B, false);
  const overlapped = union(block('founded', A), block('founded', B));
  assert.deepEqual((await r.call('world/ownership')).data.contested, overlapped);
  assert.ok(overlapped.length < block('founded', A).length + block('founded', B).length);

  const sieges = await count('city_sieges'), assaults = await count('siege_assaults');
  sql.length = 0;
  const first = await r.call('world/ownership'), second = await r.call('world/ownership');
  assert.equal(JSON.stringify(first.data), JSON.stringify(second.data));
  assert.equal(await count('city_sieges'), sieges); assert.equal(await count('siege_assaults'), assaults);
  assert.ok(sql.some(q => /city_sieges/.test(q)));
  assert.ok(sql.every(q => /^\s*SELECT/i.test(q)), `read-only: ${sql.filter(q => !/^\s*SELECT/i.test(q)).join(' | ')}`);

  const squares = (await r.call('world/squares')).data.squares;
  const { korundFogSquares } = await r.importModule('lib/korund-map-fog.ts');
  const visible = new Set(korundFogSquares(squares).map(s => `${s.x},${s.y}`));
  const fogged = overlapped.filter(([x, y]) => visible.has(`${x},${y}`));
  assert.ok(fogged.length > 0 && fogged.length < overlapped.length, 'the overlap straddles the Korund fog');
  await r.db.prepare("UPDATE citizens SET nation_id='korund' WHERE clerk_user_id='alice'").run();
  r.setFixtureEnv('HARIMU_KORUND_MAP_FOG_ENABLED', 'true');
  const korund = await r.call('world/ownership', 'alice');
  const other = await r.call('world/ownership', 'bob');
  assert.equal(korund.cache, 'private, no-store');
  assert.deepEqual(korund.data.contested, fogged);
  assert.deepEqual(other.data.contested, overlapped, 'a non-Korund viewer is unchanged');
  assert.deepEqual(other.data.cells, first.data.cells);
  r.setFixtureEnv('HARIMU_KORUND_MAP_FOG_ENABLED', 'false');
  const fogOff = await r.call('world/ownership', 'alice');
  assert.equal(fogOff.cache, 'public, max-age=60');
  assert.deepEqual(fogOff.data.contested, overlapped);

  const fail = error => { r.db.prepare = q => /city_sieges/.test(q) ? { bind() { return this; }, all: async () => { throw error; } } : prepare(q); };
  fail(new Error('disk I/O error'));
  await assert.rejects(() => r.call('world/ownership'), /disk I\/O/);
  // The Postgres fixture rejects runtime DDL, so a missing siege table is the same error readSiegeSnapshot tolerates.
  for (const error of [new Error('no such table: city_sieges'), Object.assign(new Error('PostgreSQL operation failed (42P01): relation "city_sieges" does not exist.'), { code: '42P01' })]) {
    fail(error);
    const missing = await r.call('world/ownership');
    assert.equal(missing.status, 200, error.message);
    assert.deepEqual(missing.data.contested, []);
    assert.deepEqual(missing.data.cells, warOff.data.cells);
  }
});
