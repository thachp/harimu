/** #1727: /api/realtime error frames scoped to a topic carry that topic (top-level) behind HARIMU_REALTIME_ERROR_TOPIC_ENABLED
 *  (GRAY 143, dense index 142). Both sides of each pair on SQLite with a SQL spy and fakes for the DO state: flag off omits topic
 *  (byte-identical) vs flag on includes it for topic-scoped errors; non-topic errors omit it even when on; a city auth error on one
 *  topic leaves the socket's world and nation subscriptions intact. */
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { FLAG_PACKS } from '../lib/flag-pack.mjs';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';

const FLAG = 'HARIMU_REALTIME_ERROR_TOPIC_ENABLED', USER = 'user_errtopic_1727', iso = '2026-12-16T00:00:00.000Z';
const NOW = 1_800_000_000_000;
const writePattern = /^\s*(INSERT|UPDATE|DELETE|REPLACE|CREATE|DROP|ALTER)\b/i;
const r = await localRuntime({ backend: 'sqlite' });
after(() => r.close());
const [mod, location, cities, rt, header, envelope] = await Promise.all(['lib/world-realtime-do.ts', 'lib/city-location.ts', 'lib/cities.ts', 'lib/realtime-world.ts', 'lib/protocol-header.ts', 'lib/protocol-envelope.ts'].map(f => r.importModule(f)));
await r.db.prepare("INSERT INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at) VALUES (?,'kindle','ErrTopic 1727',18,0,'Good standing',?,?)").bind(USER, iso, iso).run();
const OTHER_CITY = cities.citiesForNation('kindle').find(c => !c.capital).id;
const basePrepare = r.db.prepare.bind(r.db);
let spy = { reads: 0, writes: [] };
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

function rig({ on = false, userId = null } = {}) {
  spy = { reads: 0, writes: [] };
  const CITY_PRESENCE = { idFromName: name => name, get: id => ({ fetch: async () => Response.json({ type: 'presence', cityKey: id, count: 1, members: [], truncated: false }) }) };
  const env = { CITY_PRESENCE, HARIMU_REALTIME_CITY_ENABLED: 'true', HARIMU_REALTIME_NATION_ENABLED: 'true', ...(on ? { [FLAG]: 'true' } : {}) };
  const sockets = [];
  const state = { acceptWebSocket: ws => sockets.push(ws), getWebSockets: () => sockets, setWebSocketAutoResponse() {}, getWebSocketAutoResponseTimestamp: () => null,
    storage: { getAlarm: async () => 1, setAlarm: async () => {} } };
  const core = new mod.WorldRealtimeCore(state, env, { getDatabase: async () => r.db, nowMs: () => NOW,
    authenticatedUserId: async () => userId, readCityLocation: location.readCityLocation });
  const connect = async () => { await core.fetch(new Request('https://fixture.invalid/api/realtime', { headers: { Upgrade: 'websocket', Origin: 'https://fixture.invalid' } })); return sockets.at(-1); };
  const say = (ws, body) => core.webSocketMessage(ws, typeof body === 'string' ? body : JSON.stringify({ v: 1, ...body }));
  return { core, connect, say, env };
}
/** Sends one message and returns the raw frames it produced. */
async function reply(g, ws, body) { const from = ws.sent.length; await g.say(ws, body); return ws.sent.slice(from); }

const sub = topic => ({ type: 'subscribe', topics: [topic] });
const TOPIC_ERRORS = [
  // [label, signed-in user, message, expected reason]
  ['city subscribe signed out', null, sub('city:forgehaven'), 'unauthorized'],
  ['city resync signed out', null, { type: 'resync', topic: 'city:forgehaven' }, 'unauthorized'],
  ['city subscribe wrong city', USER, sub('city:' + OTHER_CITY), 'forbidden'],
  ['city resync wrong city', USER, { type: 'resync', topic: 'city:' + OTHER_CITY }, 'forbidden'],
  ['city subscribe unknown city', USER, sub('city:atlantis'), 'bad_topic'],
  ['city resync unknown city', USER, { type: 'resync', topic: 'city:atlantis' }, 'bad_topic'],
  ['city unsubscribe unknown city', USER, { type: 'unsubscribe', topics: ['city:atlantis'] }, 'bad_topic'],
  ['nation subscribe unknown slug', null, sub('nation:atlantis'), 'bad_topic'],
  ['nation resync unknown slug', null, { type: 'resync', topic: 'nation:atlantis' }, 'bad_topic'],
  ['nation unsubscribe unknown slug', null, { type: 'unsubscribe', topics: ['nation:atlantis'] }, 'bad_topic'],
  ['unknown topic subscribe', null, sub('foo:bar'), 'bad_topic'],
  ['unknown topic resync', null, { type: 'resync', topic: 'foo:bar' }, 'bad_topic'],
  ['unknown topic unsubscribe', null, { type: 'unsubscribe', topics: ['foo:bar'] }, 'bad_topic'],
  ['unknown topic unsubscribe (single topic field)', null, { type: 'unsubscribe', topic: 'chat:city' }, 'bad_topic'],
];
const requested = body => body.topics ? body.topics[0] : body.topic;

test('flags: GRAY 143 at dense index 142, appended after GRAY 142', () => {
  const gray = FLAG_PACKS.HARIMU_GRAY_PACK;
  assert.deepEqual([gray.indexOf(FLAG), gray.indexOf('HARIMU_REALTIME_NATION_ENABLED') + 1, gray.length], [142, 142, 144]);
  assert.equal(rt.realtimeErrorTopicEnabled({}), false);
  assert.equal(rt.realtimeErrorTopicEnabled({ HARIMU_GRAY_PACK_2: JSON.stringify({ [FLAG]: 'true' }) }), true);
});

test('topic-scoped errors: flag off omits topic vs flag on includes the requested topic, otherwise byte-identical', async () => {
  for (const [label, userId, body, reason] of TOPIC_ERRORS) {
    const outs = [];
    for (const on of [false, true]) {
      const g = rig({ on, userId });
      const ws = await g.connect();
      const out = await reply(g, ws, body);
      assert.equal(out.length, 1, label);
      const f = JSON.parse(out[0]);
      assert.deepEqual([f.type, f.data.reason], ['error', reason], label);
      if (on) {
        assert.equal(f.topic, requested(body), label + ': flag on carries the requested topic');
        assert.deepEqual(Object.keys(f), ['v', 'type', 'topic', 'seq', 'at', 'data'], label);
        assert.equal('topic' in f.data, false, label + ': topic is top-level, not in data');
      } else {
        assert.equal('topic' in f, false, label + ': flag off omits topic');
        assert.deepEqual(Object.keys(f), ['v', 'type', 'seq', 'at', 'data'], label);
      }
      outs.push([out[0], f]);
    }
    const [[offText, off], [onText, on]] = outs;
    const { topic, ...rest } = on;
    assert.deepEqual(rest, off, label + ': same fields apart from topic');
    assert.equal(onText.replace(`"topic":${JSON.stringify(topic)},`, ''), offText, label + ': byte-identical once topic is removed');
    assert.equal(envelope.envelopeProblem(on), null, label);
  }
});

test('non-topic errors omit topic even when the flag is on; non-string, empty or invalid topic strings are omitted', async () => {
  const cases = [
    ['malformed JSON', '{', 'malformed'],
    ['JSON array', '[]', 'malformed'],
    ['subscribe missing topics', { type: 'subscribe' }, 'bad_topic'],
    ['subscribe empty topics', { type: 'subscribe', topics: [] }, 'bad_topic'],
    ['resync missing topic', { type: 'resync' }, 'bad_topic'],
    ['unsubscribe missing topics', { type: 'unsubscribe' }, 'bad_topic'],
    ['unsubscribe empty topics', { type: 'unsubscribe', topics: [] }, 'bad_topic'],
    ['subscribe empty string topic', sub(''), 'bad_topic'],
    ['resync empty string topic', { type: 'resync', topic: '' }, 'bad_topic'],
    ['subscribe non-string topic (number)', sub(7), 'bad_topic'],
    ['subscribe non-string topic (null)', sub(null), 'bad_topic'],
    ['subscribe non-string topic (object)', sub({ topic: 'world' }), 'bad_topic'],
    ['resync non-string topic (array)', { type: 'resync', topic: ['world'] }, 'bad_topic'],
    ['subscribe invalid topic string (spaces)', sub('city: forge haven'), 'bad_topic'],
    ['nation subscribe malformed slug', sub('nation:'), 'bad_topic'],
    ['city resync malformed slug', { type: 'resync', topic: 'city:' }, 'bad_topic'],
    ['subscribe invalid topic string (upper-case start)', sub('World'), 'bad_topic'],
  ];
  for (const [label, body, reason] of cases) {
    const texts = [];
    for (const on of [false, true]) {
      const g = rig({ on, userId: USER });
      const ws = await g.connect();
      const out = await reply(g, ws, body);
      assert.equal(out.length, 1, label);
      const f = JSON.parse(out[0]);
      assert.deepEqual([f.type, f.data.reason, 'topic' in f], ['error', reason, false], label + (on ? ' (on)' : ' (off)'));
      texts.push(out[0]);
    }
    assert.equal(texts[0], texts[1], label + ': byte-identical flag off and on');
  }
  // unknown message type: skip-unknown, no frame at all
  const g = rig({ on: true });
  const ws = await g.connect();
  assert.deepEqual(await reply(g, ws, { type: 'frobnicate', topic: 'world' }), []);
});

test('a multi-topic subscribe tags each failing topic with its own topic', async () => {
  const g = rig({ on: true, userId: null });
  const ws = await g.connect();
  const out = await reply(g, ws, { type: 'subscribe', topics: ['world', 'city:forgehaven', 'nation:atlantis', 'nation:kindle'] });
  const frames = out.map(t => JSON.parse(t));
  assert.deepEqual(frames.filter(f => f.type === 'error').map(f => [f.data.reason, f.topic]), [['unauthorized', 'city:forgehaven'], ['bad_topic', 'nation:atlantis']]);
  assert.ok(frames.some(f => f.type === 'world.snapshot'));
  assert.ok(frames.some(f => f.type === 'nation.snapshot' && f.topic === 'nation:kindle'));
});

test('multi-topic isolation: a city auth error is tagged city:<slug> while world and nation:kindle stay subscribed', async () => {
  for (const [userId, cityTopic, reason] of [[null, 'city:forgehaven', 'unauthorized'], [USER, 'city:' + OTHER_CITY, 'forbidden']]) {
    const g = rig({ on: true, userId });
    const ws = await g.connect();
    await g.say(ws, { type: 'subscribe', topics: ['world', 'nation:kindle'] });
    const before = structuredClone(ws.att);
    const out = (await reply(g, ws, sub(cityTopic))).map(t => JSON.parse(t));
    assert.deepEqual(out.map(f => [f.type, f.topic, f.data.reason]), [['error', cityTopic, reason]]);
    assert.deepEqual([ws.att.topic, ws.att.subscribed, ws.att.nations], [before.topic, before.subscribed, before.nations], 'world and nation state untouched');
    assert.equal(ws.att.nations.kindle.subscribed, undefined, 'nation:kindle still live');
    const resyncWorld = (await reply(g, ws, { type: 'resync', topic: 'world' })).map(t => JSON.parse(t));
    assert.deepEqual(resyncWorld.map(f => [f.type, f.topic]), [['world.snapshot', 'world']]);
    const resyncNation = (await reply(g, ws, { type: 'resync', topic: 'nation:kindle' })).map(t => JSON.parse(t));
    assert.deepEqual(resyncNation.map(f => [f.type, f.topic]), [['nation.snapshot', 'nation:kindle']]);
    const push = await g.core.fetch(new Request('https://world-realtime' + rt.HEADLINE_FANOUT_PATH, { method: 'POST', body: JSON.stringify({ items: [{ kind: 'wire', headline: 'Tick', detail: 'New', location: null, occurredAt: iso }] }) }));
    assert.equal(push.status, 204);
    assert.deepEqual([ws.frames.at(-1).type, ws.frames.at(-1).topic], ['world.headline', 'world'], 'world fan-out still reaches the socket');
    const writes = spy.writes.length; spy.writes = [];
    const off = rig({ on: false, userId });
    const ows = await off.connect();
    await off.say(ows, { type: 'subscribe', topics: ['world', 'nation:kindle'] });
    await off.say(ows, sub(cityTopic));
    assert.equal(spy.writes.length, writes, 'SQL spy: flag on writes no more than flag off (only the existing city location upsert)');
  }
});

test('realtimeErrorTopic capability: listed when GRAY 143 is on, omitted when off', () => {
  assert.equal(header.PROTOCOL_CAPABILITIES.realtimeErrorTopic, FLAG);
  for (const env of [{ [FLAG]: 'true' }, { HARIMU_GRAY_PACK_2: JSON.stringify({ [FLAG]: 'true' }) }]) assert.equal(header.protocolFeatures(env).realtimeErrorTopic, true);
  for (const env of [{}, { [FLAG]: 'false' }, { [FLAG]: 'TRUE' }, { HARIMU_GRAY_PACK_2: JSON.stringify({ [FLAG]: 'false' }) }]) assert.equal(Object.hasOwn(header.protocolFeatures(env), 'realtimeErrorTopic'), false);
  assert.equal(Object.keys(header.protocolFeatures({ [FLAG]: 'true' })).at(-1), 'realtimeErrorTopic');
});

test('mutants: dropping the flag gate, dropping topic on city auth errors, or tagging non-topic errors is caught', () => {
  const tree = mutantTree();
  try {
    for (const [file, from, to] of [
      ['lib/realtime-world.ts', 'const errorTopic = realtimeErrorTopicEnabled(deps.env);', 'const errorTopic = true;'],
      ['lib/realtime-world.ts', 'const scoped = (topic: unknown) => (error: string, reason?: string) => fail(error, reason, topic);', 'const scoped = (_topic: unknown) => fail;'],
      ['lib/realtime-world.ts', "fail('Unknown topic.', 'bad_topic', topic); continue;", "fail('Unknown topic.'); continue;"],
      ['lib/realtime-world.ts', "{ seq: connSeq(), at: stamp(), ...(errorTopic && isProtocolTopic(topic) ? { topic } : {}) }", "{ seq: connSeq(), at: stamp(), ...(errorTopic ? { topic: typeof topic === 'string' && topic ? topic : 'world' } : {}) }"],
    ]) {
      const restore = tree.mutate(file, from, to);
      try { assert.notEqual(tree.run(['tests/realtime-error-topic-1727.test.mjs'], '.').status, 0, `mutant survived: ${to}`); } finally { restore(); }
    }
  } finally { tree.close(); }
});
