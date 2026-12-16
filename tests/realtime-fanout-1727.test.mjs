/** #1727 (ARC ruling 7788465869, Tier S): the scheduled world tick pushes new world_events rows as world.headline
 *  to WorldRealtime subscribers behind HARIMU_REALTIME_WORLD_ENABLED (GRAY 137, dense index 136). occurredAtUnix
 *  rides along only when HARIMU_WORLD_NUMERIC_FIELDS_ENABLED (GRAY 139, dense index 138) is on. Flag off: no
 *  world_events read and no DO call. A DO failure does not fail the tick or roll back its writes. SQLite and PGlite. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { FLAG_PACKS } from '../lib/flag-pack.mjs';
import { localRuntime } from './helpers/local-runtime.mjs';

const FLAG = 'HARIMU_REALTIME_WORLD_ENABLED';
const NUMERIC = 'HARIMU_WORLD_NUMERIC_FIELDS_ENABLED';
const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const ISO = '2026-12-16T20:51:00.000Z';
const LABEL = 'Day 43 · 09:00';

test('flags: GRAY 137 at index 136 and GRAY 139 at index 138; flag-off returns before any fan-out', () => {
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf(FLAG), 136);
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf(NUMERIC), 138);
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_SCHEDULED_WORLD_TICK_ENABLED'), 131);
  const cron = read('lib/world-tick-cron.ts');
  const off = cron.indexOf('if (!realtimeWorldEnabled(env)) return advanceWorld(db, now, worldTickCronOptions(env));');
  const fan = cron.indexOf('fanoutWorldTickHeadlines(db, env, watermark, now)');
  assert.ok(off >= 0 && fan > off, 'flag off is the advanceWorld call; fan-out is only reached after it');
  assert.ok(read('worker/entry.ts').indexOf('runWorldTickCron(await getDatabase(), Math.floor(controller.scheduledTime / 1000), env)') >= 0);
  assert.equal(read('worker/entry.ts').indexOf('HEADLINE_FANOUT'), -1, 'the scheduled handler stays the GRAY 132 gate');
});

function socket(topic) {
  const ws = {
    sent: [], att: { conn: 1, topic, lastActive: 5 },
    send(data) { this.sent.push(String(data)); },
    close() {},
    serializeAttachment(value) { this.att = structuredClone(value); },
    deserializeAttachment() { return structuredClone(this.att); },
  };
  Object.defineProperty(ws, 'frames', { get() { return this.sent.map(text => JSON.parse(text)); } });
  return ws;
}

/** Inserts rows on the tick's first batch, after the watermark read (flag on) and before fan-out. */
function plant(r, rows) {
  const base = r.db.prepare.bind(r.db), batch = r.db.batch.bind(r.db), sqls = [];
  let planted = false;
  r.db.prepare = sql => { sqls.push(sql); return base(sql); };
  r.db.batch = async statements => {
    if (!planted && rows.length) {
      planted = true;
      for (const row of rows) await base('INSERT INTO world_events (kind, headline, detail, location, occurred_at, sort_order) VALUES (?, ?, ?, ?, ?, ?)').bind(row.kind, row.headline, row.detail, row.location, row.at, row.sort).run();
    }
    return batch(statements);
  };
  return { sqls, restore() { r.db.prepare = base; r.db.batch = batch; } };
}

function bind(core, calls) {
  return {
    idFromName(name) { calls.push(name); return { name }; },
    get(id) { if (id.name !== 'world') throw new Error('wrong id'); return { fetch: request => { calls.push(new URL(request.url).pathname); return core.fetch(request); } }; },
  };
}

for (const backend of ['sqlite', 'postgres']) test(`${backend}: new rows are pushed; occurredAtUnix follows GRAY 139; flag off and a dead DO stay out of the tick`, async t => {
  const r = await localRuntime({ backend });
  t.after(() => r.close());
  const [cron, mod, world, rt] = await Promise.all(['lib/world-tick-cron.ts', 'lib/world-realtime-do.ts', 'lib/world-snapshot.ts', 'lib/realtime-world.ts'].map(f => r.importModule(f)));
  const now = Math.floor(r.now / 1000);
  const count = async () => Number((await r.db.prepare('SELECT COUNT(*) AS n FROM world_events').first()).n);
  assert.equal(rt.realtimeWorldEnabled({}), false);
  assert.equal(rt.realtimeWorldEnabled({ [FLAG]: 'false' }), false);
  assert.equal(rt.realtimeWorldEnabled({ HARIMU_GRAY_PACK_2: JSON.stringify({ [FLAG]: 'false' }) }), false);

  const trap = [];
  const offHook = plant(r, [{ kind: 'wire', headline: 'Flag-off row', detail: 'Quiet', location: 'Kindle', at: ISO, sort: 910 }]);
  const before = await count();
  let offState;
  try {
    offState = await cron.runWorldTickCron(r.db, now, { [FLAG]: 'false', WORLD_REALTIME: { idFromName() { trap.push('name'); }, get() { trap.push('get'); } } });
  } finally { offHook.restore(); }
  assert.equal(typeof offState.clock.latestTick, 'number');
  assert.equal(trap.length, 0, 'flag off does not touch WORLD_REALTIME');
  assert.equal(offHook.sqls.findIndex(sql => sql.indexOf('COALESCE(MAX(id)') >= 0), -1, 'flag off does not read world_events');
  assert.equal(offHook.sqls.findIndex(sql => sql.indexOf('WHERE id >') >= 0), -1);
  assert.equal(await count(), before + 1, 'flag off still commits the tick write');

  const quiet = plant(r, []);
  const quietCalls = [];
  try {
    await cron.runWorldTickCron(r.db, now, { [FLAG]: 'true', WORLD_REALTIME: bind(null, quietCalls) });
  } finally { quiet.restore(); }
  assert.equal(quietCalls.length, 0, 'no new rows: the DO is not called');
  assert.ok(quiet.sqls.findIndex(sql => sql.indexOf('COALESCE(MAX(id)') >= 0) >= 0);

  async function push(env, rows) {
    const early = socket(1), later = socket(5), idle = socket(0), boom = socket(2);
    boom.send = () => { throw new Error('closed'); };
    const calls = [];
    const core = new mod.WorldRealtimeCore({
      sockets: [boom, early, later, idle], acceptWebSocket() {}, getWebSockets: () => [boom, early, later, idle],
      setWebSocketAutoResponse() {}, getWebSocketAutoResponseTimestamp: () => null,
      storage: { async getAlarm() { return null; }, async setAlarm() {} },
    }, env, { getDatabase: async () => { throw new Error('fan-out must not read'); } });
    const hook = plant(r, rows);
    try { await cron.runWorldTickCron(r.db, now, { ...env, WORLD_REALTIME: bind(core, calls) }); }
    finally { hook.restore(); }
    const snap = await world.readWorldSnapshot(r.db, env, now);
    return { early, later, idle, calls, snap };
  }

  const plain = await push({ [FLAG]: 'true' }, [{ kind: 'wire', headline: 'Plain headline', detail: 'No unix', location: null, at: LABEL, sort: 911 }]);
  assert.deepEqual(plain.calls, ['world', rt.HEADLINE_FANOUT_PATH]);
  assert.deepEqual(plain.early.frames.map(frame => [frame.type, frame.topic, frame.seq, frame.at]), [['world.headline', 'world', 2, now]]);
  assert.equal(Object.keys(plain.early.frames[0].data).indexOf('occurredAtUnix'), -1);
  assert.deepEqual(plain.early.frames[0].data, plain.snap.news.find(item => item.headline === 'Plain headline'));
  assert.equal(plain.early.att.topic, 2);
  assert.equal(plain.later.frames[0].seq, 6, 'each subscriber keeps its own seq');
  assert.equal(plain.idle.sent.length, 0, 'a socket that has not subscribed does not take seq 1');
  assert.equal(plain.idle.att.lastActive, 5, 'fan-out does not refresh the idle timer');

  const unix = await push({ [FLAG]: 'true', [NUMERIC]: 'true' }, [
    { kind: 'wire', headline: 'Iso headline', detail: 'Stamped', location: 'Kindle', at: ISO, sort: 912 },
    { kind: 'wire', headline: 'Label headline', detail: 'A label', location: 'Varkand', at: LABEL, sort: 913 },
  ]);
  assert.deepEqual(unix.early.frames.map(frame => frame.seq), [2, 3]);
  assert.deepEqual(unix.early.frames.map(frame => frame.data), unix.snap.news.filter(item => item.headline === 'Iso headline' || item.headline === 'Label headline'));
  for (const frame of unix.early.frames) {
    const keys = Object.keys(frame.data);
    assert.equal(keys[keys.indexOf('occurredAt') + 1], 'occurredAtUnix');
  }
  assert.equal(unix.early.frames[0].data.occurredAtUnix, Date.UTC(2026, 11, 16, 20, 51, 0) / 1000);
  assert.equal(unix.early.frames[1].data.occurredAtUnix, null);
  assert.equal(unix.early.att.topic, 3);

  const doomed = 'Doomed headline';
  const failHook = plant(r, [{ kind: 'wire', headline: doomed, detail: 'Kept', location: 'Aurelle', at: ISO, sort: 914 }]);
  const warns = [], orig = console.warn;
  console.warn = (...args) => warns.push(args);
  const boom = Object.assign(new Error('SECRET_MESSAGE'), { name: 'DoDown' });
  let failed;
  try {
    failed = await cron.runWorldTickCron(r.db, now, { [FLAG]: 'true', WORLD_REALTIME: { idFromName: () => 'world', get: () => ({ fetch: async () => { throw boom; } }) } });
  } finally { console.warn = orig; failHook.restore(); }
  assert.equal(typeof failed.clock.latestTick, 'number');
  assert.equal((await r.db.prepare('SELECT headline FROM world_events WHERE headline = ?').bind(doomed).first()).headline, doomed);
  const fanWarn = warns.filter(args => args[0] === '[world] headline fan-out failed');
  assert.equal(fanWarn.length, 1);
  assert.equal(fanWarn[0][1], 'DoDown');
  assert.equal(JSON.stringify(warns).indexOf('SECRET_MESSAGE'), -1);
});
