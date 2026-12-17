/** #1727 (ARC ruling 7790508737, Tier S): client resync and unsubscribe on GET /api/realtime topic world, behind the existing
 *  HARIMU_REALTIME_WORLD_ENABLED flag (GRAY 137, dense index 136). No new flag. Resync re-sends world.snapshot and continues
 *  that socket's topic seq. Unsubscribe drops the socket from live world.headline fan-out. Flag off is the unchanged entry gate. */
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { FLAG_PACKS } from '../lib/flag-pack.mjs';
import { localRuntime } from './helpers/local-runtime.mjs';

const FLAG = 'HARIMU_REALTIME_WORLD_ENABLED';
const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const writePattern = /^\s*(INSERT|UPDATE|DELETE|REPLACE|CREATE|DROP|ALTER)\b/i;
const ITEM = { kind: 'wire', headline: 'Live after', detail: 'd', location: null, occurredAt: '2026-12-16T00:00:00.000Z' };
const r = await localRuntime({ backend: 'sqlite' });
after(() => r.close());
const [rt, mod, world] = await Promise.all(['lib/realtime-world.ts', 'lib/world-realtime-do.ts', 'lib/world-snapshot.ts'].map(f => r.importModule(f)));
const basePrepare = r.db.prepare.bind(r.db);
const spy = { opens: 0, reads: 0, writes: [] };
r.db.prepare = sql => { spy.reads++; if (writePattern.test(sql)) spy.writes.push(sql); return basePrepare(sql); };

class FakeWs {
  sent = []; att = null;
  send(data) { this.sent.push(String(data)); }
  close() {}
  serializeAttachment(value) { this.att = structuredClone(value); }
  deserializeAttachment() { return structuredClone(this.att); }
  get frames() { return this.sent.map(text => JSON.parse(text)); }
}
globalThis.WebSocketPair = class { constructor() { this[0] = {}; this[1] = new FakeWs(); } };

function rig() {
  const clock = { t: 1_800_000_000_000 }, env = {};
  const state = {
    sockets: [], alarm: null,
    acceptWebSocket: ws => state.sockets.push(ws), getWebSockets: () => state.sockets,
    setWebSocketAutoResponse() {}, getWebSocketAutoResponseTimestamp: () => null,
    storage: { getAlarm: async () => state.alarm, setAlarm: async at => { state.alarm = at; } },
  };
  const wake = () => new mod.WorldRealtimeCore(state, env, { getDatabase: async () => { spy.opens++; return r.db; }, nowMs: () => clock.t });
  const connect = async () => { await wake().fetch(new Request('https://fixture.invalid/api/realtime', { headers: { Upgrade: 'websocket' } })); return state.sockets.at(-1); };
  const push = () => wake().fetch(new Request(`https://world.invalid${rt.HEADLINE_FANOUT_PATH}`, { method: 'POST', body: JSON.stringify({ items: [ITEM], at: Math.floor(clock.t / 1000) }) }));
  return { env, wake, connect, push, at: () => Math.floor(clock.t / 1000) };
}

test('flag off: GRAY 137 stays at index 136 and the entry gate is unchanged', () => {
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf(FLAG), 136);
  const entry = read('worker/entry.ts');
  const gate = 'if (url.pathname === REALTIME_PATH && realtimeWorldEnabled(env)) return realtimeUpgrade(request, env);';
  assert.ok(entry.indexOf(gate) > entry.indexOf('presenceSocketPath'));
  assert.equal(entry.indexOf('resync'), -1);
  assert.equal(entry.indexOf('unsubscribe'), -1);
  const src = read('lib/realtime-world.ts');
  const branch = src.slice(src.indexOf("msg.type === 'resync'"), src.indexOf("msg.type !== 'subscribe'"));
  assert.ok(branch.indexOf('++counters.topic') > 0);
  assert.equal(branch.indexOf('topic = 0'), -1, 'resync does not reset the topic seq');
  const fan = read('lib/world-realtime-do.ts');
  assert.ok(fan.indexOf('next.topic < 1 || next.subscribed === false') > fan.indexOf('deliverHeadlines'));
  assert.equal(rt.realtimeWorldEnabled({}), false);
  assert.equal(rt.realtimeWorldEnabled({ [FLAG]: 'false' }), false);
  assert.equal(rt.realtimeWorldEnabled({ HARIMU_GRAY_PACK_2: JSON.stringify({ [FLAG]: 'false' }) }), false);
  assert.equal(rt.realtimeWorldEnabled({ HARIMU_GRAY_PACK_2: JSON.stringify({ [FLAG]: 'true' }), [FLAG]: 'false' }), false, 'a direct string wins');
  assert.equal(rt.realtimeWorldEnabled({ [FLAG]: 'true' }), true);
});

test('resync continues seq and a bad topic is an error with no topic; unsubscribe stops fan-out; re-subscribe starts at seq 1', async () => {
  const { env, wake, connect, push, at } = rig();
  const ws = await connect(), other = await connect();
  const quiet = { reads: spy.reads, opens: spy.opens };
  for (const body of [{ v: 1, type: 'resync' }, { v: 1, type: 'resync', topic: '' }, { v: 1, type: 'resync', topic: 'city:kindle' }]) await wake().webSocketMessage(ws, JSON.stringify(body));
  assert.deepEqual({ reads: spy.reads, opens: spy.opens }, quiet, 'a bad resync does not read');
  assert.deepEqual(ws.frames.filter(frame => frame.type === 'error').map(frame => [frame.seq, frame.data.error, frame.data.reason]), [
    [2, 'A topic is required.', 'bad_topic'], [3, 'Unknown topic.', 'bad_topic'], [4, 'Unknown topic.', 'bad_topic'],
  ]);
  for (const text of ws.sent.slice(1, 4)) {
    assert.ok(text.indexOf('"reason":"bad_topic"') > 0);
    assert.equal(text.indexOf('"topic"'), -1);
    assert.deepEqual(Object.keys(JSON.parse(text)), ['v', 'type', 'seq', 'at', 'data']);
  }
  assert.equal(ws.att.topic, 0);

  const fromFirst = ws.sent.length;
  spy.reads = 0;
  const opens = spy.opens;
  await wake().webSocketMessage(ws, JSON.stringify({ v: 1, type: 'resync', topic: 'world' }));
  const firstReads = spy.reads;
  spy.reads = 0;
  const first = await world.readWorldSnapshot(r.db, env, at());
  assert.equal(firstReads, spy.reads, 'resync reads exactly one snapshot');
  assert.equal(spy.opens, opens + 1);
  assert.deepEqual(ws.frames.slice(fromFirst).map(frame => [frame.type, frame.topic, frame.seq, frame.data]), [['world.snapshot', 'world', 1, first]]);
  assert.equal(ws.att.subscribed, false, 'resync does not join fan-out');
  const held = [ws.sent.length, other.sent.length];
  await push();
  assert.deepEqual([ws.sent.length, other.sent.length, ws.att.topic], [held[0], held[1], 1], 'neither a resync-only socket nor topic 0 is live');

  await wake().webSocketMessage(ws, JSON.stringify({ v: 1, type: 'subscribe', topics: ['world'] }));
  await wake().webSocketMessage(other, JSON.stringify({ v: 1, type: 'subscribe', topics: ['world'] }));
  assert.equal('subscribed' in ws.att, false);
  assert.ok(ws.att.topic >= 2, 'subscribe restarted at seq 1 and then emitted headlines');
  const liveTopic = ws.att.topic;
  const otherBefore = other.sent.length;
  const fromLive = ws.sent.length;
  spy.reads = 0;
  await wake().webSocketMessage(ws, JSON.stringify({ v: 1, type: 'resync', topic: 'world' }));
  const liveReads = spy.reads;
  spy.reads = 0;
  const liveSnap = await world.readWorldSnapshot(r.db, env, at());
  assert.equal(liveReads, spy.reads);
  const liveFrames = ws.frames.slice(fromLive);
  assert.equal(liveFrames.length, 1, 'resync re-sends the snapshot only');
  assert.deepEqual([liveFrames[0].type, liveFrames[0].topic, liveFrames[0].seq, liveFrames[0].data], ['world.snapshot', 'world', liveTopic + 1, liveSnap]);
  assert.notEqual(liveFrames[0].seq, 1);
  assert.equal(other.sent.length, otherBefore, 'resync is per socket');
  assert.equal('subscribed' in ws.att, false, 'a live socket stays live');
  const after = ws.att.topic, otherAfter = other.att.topic;
  await push();
  assert.deepEqual([ws.frames.at(-1).type, ws.frames.at(-1).seq, ws.frames.at(-1).topic, ws.frames.at(-1).data], ['world.headline', after + 1, 'world', ITEM]);
  assert.equal(other.frames.at(-1).seq, otherAfter + 1);

  const kept = ws.att.topic, sent = ws.sent.length, reads = spy.reads;
  for (const body of [{ v: 1, type: 'unsubscribe' }, { v: 1, type: 'unsubscribe', topics: [] }, { v: 1, type: 'unsubscribe', topics: ['city:kindle'] }]) await wake().webSocketMessage(ws, JSON.stringify(body));
  const bad = ws.frames.slice(sent);
  assert.deepEqual(bad.map(frame => frame.data), [
    { error: 'A topic is required.', reason: 'bad_topic' }, { error: 'A topic is required.', reason: 'bad_topic' }, { error: 'Unknown topic.', reason: 'bad_topic' },
  ]);
  for (const text of ws.sent.slice(sent)) { assert.ok(text.indexOf('"reason":"bad_topic"') > 0); assert.equal(text.indexOf('"topic"'), -1); }
  assert.deepEqual([ws.att.topic, 'subscribed' in ws.att, spy.reads], [kept, false, reads], 'a bad unsubscribe does not drop world or read');
  await push();
  assert.equal(ws.frames.at(-1).type, 'world.headline', 'still subscribed after a bad topic');

  const seq = ws.att.topic, quietLen = ws.sent.length, otherLen = other.sent.length;
  await wake().webSocketMessage(ws, JSON.stringify({ v: 1, type: 'unsubscribe', topics: ['world'] }));
  assert.deepEqual([ws.sent.length, ws.att.topic, ws.att.subscribed], [quietLen, seq, false], 'unsubscribe of world sends no frame and keeps the seq');
  await push();
  assert.deepEqual([ws.sent.length, ws.att.topic, other.sent.length], [quietLen, seq, otherLen + 1], 'fan-out skips the unsubscribed socket and still reaches the other');
  assert.equal(other.frames.at(-1).type, 'world.headline');

  await wake().webSocketMessage(ws, JSON.stringify({ v: 1, type: 'resync', topic: 'world' }));
  assert.deepEqual([ws.frames.at(-1).type, ws.frames.at(-1).topic, ws.frames.at(-1).seq, ws.att.subscribed], ['world.snapshot', 'world', seq + 1, false]);
  assert.notEqual(ws.frames.at(-1).seq, 1, 'resync after unsubscribe still continues upward');
  const stayed = ws.sent.length;
  await push();
  assert.equal(ws.sent.length, stayed, 'resync does not rejoin fan-out');

  const restart = ws.sent.length;
  await wake().webSocketMessage(ws, JSON.stringify({ v: 1, type: 'subscribe', topic: 'world' }));
  const again = ws.frames.slice(restart);
  const expected = await world.readWorldSnapshot(r.db, env, at());
  assert.equal(again[0].type, 'world.snapshot');
  assert.deepEqual([again[0].seq, again[0].topic, again[0].data], [1, 'world', expected]);
  assert.deepEqual(again.slice(1).map(frame => [frame.type, frame.topic, frame.seq, frame.data]), expected.news.map((item, i) => ['world.headline', 'world', i + 2, item]));
  assert.equal('subscribed' in ws.att, false);
  const resumed = ws.att.topic;
  await push();
  assert.deepEqual([ws.frames.at(-1).type, ws.frames.at(-1).seq], ['world.headline', resumed + 1], 're-subscribe receives live headlines again');

  const mixFrom = ws.sent.length, mixTopic = ws.att.topic;
  await wake().webSocketMessage(ws, JSON.stringify({ v: 1, type: 'unsubscribe', topics: ['nope', 'world'] }));
  assert.deepEqual(ws.frames.slice(mixFrom).map(frame => [frame.type, frame.data.error, frame.data.reason, 'topic' in frame]), [['error', 'Unknown topic.', 'bad_topic', false]]);
  assert.equal(ws.att.subscribed, false);
  assert.equal(ws.att.topic, mixTopic, 'the bad topic does not rewind seq; world in the same list still unsubscribes');
  const dropped = ws.sent.length;
  await push();
  assert.equal(ws.sent.length, dropped);
  assert.equal(other.frames.at(-1).type, 'world.headline');

  await wake().webSocketMessage(ws, JSON.stringify({ v: 1, type: 'subscribe', topics: ['world'] }));
  const skip = ws.sent.length;
  await wake().webSocketMessage(ws, JSON.stringify({ v: 1, type: 'later' }));
  assert.equal(ws.sent.length, skip, 'an unknown client type is still skipped');
  await wake().webSocketMessage(ws, JSON.stringify({ v: 1, type: 'unsubscribe', topic: 'world' }));
  assert.equal(ws.sent.length, skip, 'a single topic field unsubscribes with no frame');
  assert.equal(ws.att.subscribed, false);
  const alone = ws.sent.length;
  await push();
  assert.equal(ws.sent.length, alone);
  assert.deepEqual(spy.writes, []);
});

test('resync with topics and no topic is rejected', async () => {
  const { wake, connect } = rig();
  const ws = await connect();
  const before = { reads: spy.reads, opens: spy.opens, topic: ws.att.topic, sent: ws.sent.length };
  await wake().webSocketMessage(ws, JSON.stringify({ v: 1, type: 'resync', topics: ['world'] }));
  const text = ws.sent.at(-1), frame = JSON.parse(text);
  assert.equal(ws.sent.length, before.sent + 1);
  assert.deepEqual([frame.type, frame.data.error, frame.data.reason, 'topic' in frame], ['error', 'A topic is required.', 'bad_topic', false]);
  assert.ok(text.indexOf('"reason":"bad_topic"') > 0);
  assert.equal(text.indexOf('"topic"'), -1);
  assert.equal(ws.att.topic, before.topic, 'a topics-only resync does not move the topic seq');
  assert.deepEqual({ reads: spy.reads, opens: spy.opens }, { reads: before.reads, opens: before.opens }, 'a topics-only resync does not read');
});

test('world unsubscribe, subscribe, and resync each keep attachment.cities', async () => {
  const { wake, connect } = rig();
  const ws = await connect();
  const cities = { 'kindle:forgehaven': { topic: 'city:forgehaven', cityId: 'forgehaven', seq: 4 } };
  ws.att = { ...ws.att, cities };
  await wake().webSocketMessage(ws, JSON.stringify({ v: 1, type: 'unsubscribe', topics: ['world'] }));
  assert.equal(ws.att.subscribed, false);
  assert.deepEqual(ws.att.cities, cities, 'unsubscribe keeps cities');
  const from = ws.sent.length;
  await wake().webSocketMessage(ws, JSON.stringify({ v: 1, type: 'subscribe', topics: ['world'] }));
  assert.deepEqual([ws.frames[from].type, ws.frames[from].seq, ws.frames[from].topic], ['world.snapshot', 1, 'world']);
  assert.equal('subscribed' in ws.att, false);
  assert.deepEqual(ws.att.cities, cities, 'subscribe keeps cities');
  const seq = ws.att.topic;
  await wake().webSocketMessage(ws, JSON.stringify({ v: 1, type: 'resync', topic: 'world' }));
  assert.deepEqual([ws.frames.at(-1).type, ws.frames.at(-1).seq, ws.frames.at(-1).topic], ['world.snapshot', seq + 1, 'world']);
  assert.deepEqual(ws.att.cities, cities, 'resync keeps cities');
});
