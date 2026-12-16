/** #1727 ARC item (c), from #1747 item 6: occurredAtUnix (Unix seconds, null for display labels) next to occurredAt on snapshot news[] and
 *  GET /api/world worldEvents[], behind HARIMU_WORLD_NUMERIC_FIELDS_ENABLED (GRAY 139, dense index 138). Flag off: byte-identical. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { FLAG_PACKS, expandFlagPacks } from '../lib/flag-pack.mjs';
import { localRuntime } from './helpers/local-runtime.mjs';
import { occurredAtUnix, withOccurredAtUnix } from '../lib/world-numeric.ts';

const FLAG = 'HARIMU_WORLD_NUMERIC_FIELDS_ENABLED';
const read = f => readFile(new URL(`../${f}`, import.meta.url), 'utf8');
const strip = text => JSON.parse(text.replace(/^\s*\/\/.*$/gm, ''));
const writePattern = /^\s*(INSERT|UPDATE|DELETE|REPLACE|CREATE|DROP|ALTER)\b/i;
function spy(r) {
  const reads = [], writes = [], prepare = r.db.prepare.bind(r.db), batch = r.db.batch.bind(r.db);
  r.db.prepare = sql => { (writePattern.test(sql) ? writes : reads).push(sql); return prepare(sql); };
  r.db.batch = statements => { writes.push(`batch(${statements.length})`); return batch(statements); };
  return { reads, writes, restore() { r.db.prepare = prepare; r.db.batch = batch; } };
}
const headersOf = res => [...res.headers].sort().map(([k, v]) => `${k}: ${v}`).join('\n');
async function snapshot(r) {
  const route = await r.importModule('app/api/world/snapshot/route.ts'), probe = spy(r);
  try { const res = await route.GET(); return { status: res.status, headers: headersOf(res), text: await res.text(), reads: probe.reads.length, writes: probe.writes }; }
  finally { probe.restore(); }
}
async function world(r) { const res = await r.call('world'); return { status: res.status, cache: res.cache, text: JSON.stringify(res.data), data: res.data }; }
const maxTick = async r => Number((await r.db.prepare('SELECT COALESCE(MAX(tick),0) AS t FROM world_ticks').first()).t);
const dropUnix = items => items.map(item => Object.fromEntries(Object.entries(item).filter(([k]) => k !== 'occurredAtUnix')));
async function seedIsoEvent(r, iso) {
  await r.db.prepare("INSERT INTO world_events (kind, headline, detail, location, occurred_at, sort_order) VALUES ('directorate-alert', 'Alert', 'Alert Level raised.', 'Varkand', ?, -1)").bind(iso).run();
}

test('flags: GRAY 139 at dense index 138, preview "true", production "false"; module registered in local-runtime', async () => {
  const gray = FLAG_PACKS.HARIMU_GRAY_PACK;
  assert.equal(gray.indexOf(FLAG), 138); assert.equal(gray.indexOf('HARIMU_KINDLE_BRIEF_ASSEMBLY_BALLOT_ENABLED'), 137);
  const preview = expandFlagPacks(strip(await read('wrangler.jsonc')).vars), prod = expandFlagPacks(strip(await read('wrangler.prod.jsonc')).vars);
  assert.equal(preview[FLAG], 'true'); assert.equal(prod[FLAG], 'false');
  assert.ok((await read('tests/helpers/local-runtime.mjs')).includes("'lib/world-numeric.ts'"));
});

test('withOccurredAtUnix puts occurredAtUnix directly after occurredAt even when other keys follow; flag off returns the same array', () => {
  const items = [{ occurredAt: '2026-12-16T20:51:00Z', trailing: 'x', nested: { a: 1 } }, { occurredAt: 'Today · 20:00', trailing: 2 }];
  const on = withOccurredAtUnix(items, { HARIMU_WORLD_NUMERIC_FIELDS_ENABLED: 'true' });
  assert.deepEqual(on.map(i => Object.keys(i)), [['occurredAt', 'occurredAtUnix', 'trailing', 'nested'], ['occurredAt', 'occurredAtUnix', 'trailing']]);
  assert.deepEqual(on.map(i => i.occurredAtUnix), [Date.UTC(2026, 11, 16, 20, 51, 0) / 1000, null]);
  assert.deepEqual(on[0].nested, { a: 1 });
  for (const env of [{}, { HARIMU_WORLD_NUMERIC_FIELDS_ENABLED: 'false' }]) assert.equal(withOccurredAtUnix(items, env), items);
});

test('occurredAtUnix: strict ISO-8601 UTC gives Unix seconds; display labels and loose formats give null', () => {
  assert.equal(occurredAtUnix('2026-12-16T20:51:00.000Z'), Date.UTC(2026, 11, 16, 20, 51, 0) / 1000);
  assert.equal(occurredAtUnix('2026-12-16T20:51:07Z'), Date.UTC(2026, 11, 16, 20, 51, 7) / 1000);
  assert.equal(occurredAtUnix('1970-01-01T00:00:00.000Z'), 0);
  for (const v of ['Today · 20:00', 'Day 43 · 09:00', 'Day 45 · 18:00', '', '2026-02-30T00:00:00Z', '2026-13-01T00:00:00Z', '2026-12-16T24:00:00Z',
    '2026-12-16T20:51:00+00:00', '2026-12-16 20:51:00Z', '2026-12-16', null, undefined, 1765920000, {}]) assert.equal(occurredAtUnix(v), null, JSON.stringify(v));
});

for (const backend of ['sqlite', 'postgres']) test(`${backend}: flag off is byte-identical on the snapshot and GET /api/world`, async t => {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  r.setFixtureEnv('HARIMU_WORLD_SNAPSHOT_ENABLED', 'true');
  assert.equal((await r.call('world')).status, 200);
  await seedIsoEvent(r, '2026-12-16T20:51:00.000Z');
  const base = { s: await snapshot(r), w: await world(r) };
  r.setFixtureEnv(FLAG, 'false');
  const off = { s: await snapshot(r), w: await world(r) };
  assert.deepEqual(off.s, base.s); assert.equal(off.w.text, base.w.text); assert.equal(off.w.cache, base.w.cache);
  for (const item of [...JSON.parse(base.s.text).news, ...base.w.data.worldEvents]) assert.equal('occurredAtUnix' in item, false);
  r.setFixtureEnv(FLAG, 'TRUE'); assert.equal('occurredAtUnix' in JSON.parse((await snapshot(r)).text).news[0], false, 'only the exact string "true" enables it');
});

for (const backend of ['sqlite', 'postgres']) test(`${backend}: flag on adds occurredAtUnix next to occurredAt and changes nothing else; snapshot stays a pure read`, async t => {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  r.setFixtureEnv('HARIMU_WORLD_SNAPSHOT_ENABLED', 'true');
  assert.equal((await r.call('world')).status, 200);
  await seedIsoEvent(r, '2026-12-16T20:51:00.000Z');
  r.setNow(r.now + 3 * 7200 * 1000); // ticks due: a read that advanced the world would process them
  const s0 = await snapshot(r);
  r.setFixtureEnv(FLAG, 'true');
  const s1 = await snapshot(r);
  r.setFixtureEnv(FLAG, 'false');
  const w0 = await world(r);
  r.setFixtureEnv(FLAG, 'true');
  const before = await maxTick(r);
  assert.equal(s1.status, 200); assert.deepEqual(s1.writes, []); assert.equal(await maxTick(r), before, 'snapshot: due ticks stay due');
  assert.equal(s1.reads, s0.reads, 'snapshot: no extra query'); assert.equal(s1.headers, s0.headers);
  const w1 = await world(r);
  const snap0 = JSON.parse(s0.text), snap1 = JSON.parse(s1.text);
  assert.deepEqual({ ...snap1, news: dropUnix(snap1.news) }, snap0, 'snapshot: only occurredAtUnix is added');
  assert.deepEqual({ ...w1.data, worldEvents: dropUnix(w1.data.worldEvents) }, w0.data, 'GET /api/world: only occurredAtUnix is added');
  for (const items of [snap1.news, w1.data.worldEvents]) {
    const labels = items.filter(i => /^(Today|Day \d+) · /.test(i.occurredAt));
    assert.ok(labels.length >= 3, 'seed display labels present');
    for (const i of labels) assert.equal(i.occurredAtUnix, null, i.occurredAt);
    const iso = items.find(i => i.occurredAt === '2026-12-16T20:51:00.000Z');
    assert.ok(iso, 'ISO event present'); assert.equal(iso.occurredAtUnix, Date.UTC(2026, 11, 16, 20, 51, 0) / 1000);
    for (const i of items) { const keys = Object.keys(i); assert.equal(keys[keys.indexOf('occurredAt') + 1], 'occurredAtUnix', 'sibling sits right after occurredAt'); }
  }
  const korund = snap1.nations.find(n => n.id === 'korund');
  assert.equal(korund.fogged, true); assert.equal('stability' in korund, false, 'Korund fog unchanged');
  assert.doesNotMatch(s1.text, /stabilityUnix|populationCount|citizensApprox/);
});

test('source: the numeric helper never reads the DB, advances the world or touches stability', async () => {
  const code = (await read('lib/world-numeric.ts')).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  assert.doesNotMatch(code, /prepare|advanceWorld|stability|fogged|population/i);
});

/** Realtime world.headline frames from #1760's producer, as raw strings so byte identity can be compared. */
async function headlines(r, env) {
  const mod = await r.importModule('lib/realtime-world.ts');
  const raw = [], probe = spy(r);
  try {
    const socket = { accept() {}, send(data) { raw.push(String(data)); } };
    const session = mod.attachRealtimeWorld(socket, { env, db: r.db, now: Math.floor(r.now / 1000) });
    await session.onMessage(JSON.stringify({ v: 1, type: 'subscribe', topics: ['world'] }));
  } finally { probe.restore(); }
  return { raw, frames: raw.map(text => JSON.parse(text)), writes: probe.writes };
}

for (const backend of ['sqlite', 'postgres']) test(`${backend}: realtime world.headline gains occurredAtUnix next to occurredAt only when the numeric flag is on`, async t => {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  await seedIsoEvent(r, '2026-12-16T20:51:00.000Z');
  const rt = { HARIMU_REALTIME_WORLD_ENABLED: 'true' };
  const base = await headlines(r, rt);
  const off = await headlines(r, { ...rt, [FLAG]: 'false' });
  assert.deepEqual(off.raw, base.raw, 'numeric flag "false": every frame byte-identical');
  const upper = await headlines(r, { ...rt, [FLAG]: 'TRUE' });
  assert.deepEqual(upper.raw, base.raw, 'only the exact string "true" enables it');
  const baseHeads = base.frames.filter(m => m.type === 'world.headline');
  assert.ok(baseHeads.length >= 4, 'seed labels plus the ISO event');
  for (const m of base.frames) assert.equal(JSON.stringify(m).includes('occurredAtUnix'), false, `${m.type}: no occurredAtUnix with the flag off`);

  const on = await headlines(r, { ...rt, [FLAG]: 'true' });
  assert.deepEqual(on.writes, [], 'subscribe does not write');
  assert.deepEqual(on.frames.filter(m => m.type === 'hello'), base.frames.filter(m => m.type === 'hello'), 'hello unchanged');
  const onSnap = on.frames.find(m => m.type === 'world.snapshot'), baseSnap = base.frames.find(m => m.type === 'world.snapshot');
  assert.deepEqual({ ...onSnap, data: { ...onSnap.data, news: dropUnix(onSnap.data.news) } }, baseSnap, 'world.snapshot: only occurredAtUnix on news[] is added (same as GET /api/world/snapshot)');
  const onHeads = on.frames.filter(m => m.type === 'world.headline');
  assert.equal(onHeads.length, baseHeads.length);
  assert.deepEqual(onHeads.map(m => [m.seq, m.topic, m.at]), baseHeads.map(m => [m.seq, m.topic, m.at]), 'seq, topic and at unchanged');
  const items = onHeads.map(m => m.data);
  assert.deepEqual(dropUnix(items), baseHeads.map(m => m.data), 'only occurredAtUnix is added');
  r.setFixtureEnv('HARIMU_WORLD_SNAPSHOT_ENABLED', 'true'); r.setFixtureEnv(FLAG, 'true');
  const httpNews = JSON.parse((await snapshot(r)).text).news;
  assert.deepEqual(items, httpNews, 'world.headline data matches the flag-on snapshot news[]');
  assert.deepEqual(onSnap.data.news, httpNews, 'world.snapshot news[] matches GET /api/world/snapshot');
  const labels = items.filter(i => /^(Today|Day \d+) · /.test(i.occurredAt));
  assert.ok(labels.length >= 3, 'seed display labels present');
  for (const i of labels) assert.equal(i.occurredAtUnix, null, i.occurredAt);
  const iso = items.find(i => i.occurredAt === '2026-12-16T20:51:00.000Z');
  assert.ok(iso, 'ISO event present'); assert.equal(iso.occurredAtUnix, Date.UTC(2026, 11, 16, 20, 51, 0) / 1000);
  for (const i of items) { const keys = Object.keys(i); assert.equal(keys[keys.indexOf('occurredAt') + 1], 'occurredAtUnix', 'sibling sits right after occurredAt'); }
});
