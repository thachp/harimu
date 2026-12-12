/** #679: GET /api/world must not queue its database round trips. Every statement is delayed by D ms (as a slow Hyperdrive round trip would be), so
 *  (elapsed - time inside the real calls) / D is the number of sequential round trips on the request's critical path. Preview flag set from wrangler.jsonc, PGlite. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';

const D = 60;
let busy = 0; // ms spent inside the real database calls; subtracted so CI speed does not count as round trips
const timed = async (call) => { const at = performance.now(); try { return await call(); } finally { busy += performance.now() - at; } };
const previewFlags = [...readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8').matchAll(/"(HARIMU_[A-Z_]+)": *"true"/g)].map(m => m[1]);
const sleep = () => new Promise(resolve => setTimeout(resolve, D));
const slow = (statement) => new Proxy(statement, { get(target, key) {
  const value = target[key]; if (typeof value !== 'function') return value;
  if (key === 'bind') return (...args) => slow(value.apply(target, args));
  if (['first', 'all', 'run', 'raw'].includes(key)) return async (...args) => { await sleep(); return timed(() => value.apply(target, args)); };
  return value.bind(target);
} });

async function roundTrips(t, hoursLater) {
  const r = await localRuntime({ backend: 'postgres' }); t.after(() => r.close());
  for (const flag of previewFlags) r.setFixtureEnv(flag, 'true');
  r.setFixtureEnv('HARIMU_SCHEDULED_WORLD_TICK_ENABLED', 'false'); // #1733: pin flag-off. This budget is the request-driven 3-tick catch-up.
  assert.equal((await r.call('world')).status, 200); // first call sets the world clock
  const prepare = r.db.prepare.bind(r.db), batch = r.db.batch.bind(r.db);
  r.db.prepare = sql => slow(prepare(sql)); r.db.batch = async statements => { await sleep(); return timed(() => batch(statements)); };
  try {
    r.setNow(r.now + hoursLater * 3600000);
    busy = 0; const started = performance.now(), response = await r.call('world');
    assert.equal(response.status, 200);
    return { trips: (performance.now() - started - busy) / D, clock: response.data.simulation.clock };
  } finally { r.db.prepare = prepare; r.db.batch = batch; }
}

test('with the preview flags on, a GET with no tick due waits for at most 12 sequential round trips (measured ~10.0, ~11.9 before the #679 slice-3 reads, ~12.5 before the #679 slice-2 reads; ~17.7 after #680, ~38 before)', async t => {
  assert.ok(previewFlags.length >= 20, 'the preview flag set is on');
  const { trips, clock } = await roundTrips(t, 0);
  assert.equal(clock.pendingTicks, 0);
  assert.ok(trips <= 12, `critical path ~${trips.toFixed(1)} round trips`);
});

test('with three ticks to catch up, the GET waits for at most 32 sequential round trips (measured ~30.3 after #1220 and #1240; ~29.4 before the #679 slice-3 reads, ~31 before the #679 slice-2 reads; ~38.4 before the NPC farm reads were batched, ~95 before #680)', async t => {
  const { trips, clock } = await roundTrips(t, 30);
  assert.equal(clock.latestTick, 3, 'flag off: the catch-up still processes three ticks');
  assert.equal(clock.pendingTicks, 12, 'flag off: fifteen due, three processed');
  assert.ok(trips <= 32, `critical path ~${trips.toFixed(1)} round trips`);
});

test('#1733 flag on: GET /api/world is read-only, writes nothing, and stays inside a bounded read path while pendingTicks reports the lag', async t => {
  const r = await localRuntime({ backend: 'postgres' }); t.after(() => r.close());
  for (const flag of previewFlags) r.setFixtureEnv(flag, 'true');
  r.setFixtureEnv('HARIMU_SCHEDULED_WORLD_TICK_ENABLED', 'false');
  assert.equal((await r.call('world')).status, 200); // the clock exists; the flag-on path does not insert it
  r.setFixtureEnv('HARIMU_SCHEDULED_WORLD_TICK_ENABLED', 'true');
  const prepare = r.db.prepare.bind(r.db), batch = r.db.batch.bind(r.db), writes = [];
  const note = sql => { if (/^\s*(INSERT|UPDATE|DELETE|REPLACE)\b/i.test(sql)) writes.push(sql.trim().slice(0, 40)); };
  r.db.prepare = sql => { note(sql); return slow(prepare(sql)); };
  r.db.batch = async statements => { writes.push('batch'); await sleep(); return timed(() => batch(statements)); };
  try {
    r.setNow(r.now + 30 * 3600000);
    busy = 0; const started = performance.now(), response = await r.call('world');
    const trips = (performance.now() - started - busy) / D;
    assert.equal(response.status, 200);
    assert.equal(response.cache, 'private, no-store');
    assert.equal(response.data.simulation.clock.mode, 'request-driven durable simulation');
    assert.equal(response.data.simulation.clock.latestTick, 0, 'flag on: a read processes no tick');
    assert.equal(response.data.simulation.clock.pendingTicks, 15, 'flag on: pendingTicks is the whole lag');
    assert.deepEqual(writes, [], 'flag on: zero writes');
    assert.ok(trips <= 16, `flag-on critical path ~${trips.toFixed(1)} round trips`);
  } finally { r.db.prepare = prepare; r.db.batch = batch; }
});
