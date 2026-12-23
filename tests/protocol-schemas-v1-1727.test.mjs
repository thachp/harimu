/** #1727: v1 JSON Schemas (protocol/schemas/v1) checked against the live builders. No flag, no runtime change.
 *  Spec: harimu-docs client-protocol-spec §7.2. Mismatches are listed in the PR, not papered over here. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { buildEnvelope, errorEnvelope } from '../lib/protocol-envelope.ts';
import { localRuntime } from './helpers/local-runtime.mjs';

const names = ['hello', 'error', 'pong', 'world.snapshot', 'world.headline', 'city.presence', 'subscribe', 'unsubscribe', 'ping'];
const schemas = Object.fromEntries(names.map(name => [name, JSON.parse(readFileSync(new URL(`../protocol/schemas/v1/${name}.json`, import.meta.url), 'utf8'))]));

const typeOk = (type, value) => {
  if (type === 'object') return value !== null && typeof value === 'object' && !Array.isArray(value);
  if (type === 'array') return Array.isArray(value);
  if (type === 'integer') return typeof value === 'number' && Number.isInteger(value);
  if (type === 'number') return typeof value === 'number' && Number.isFinite(value);
  if (type === 'null') return value === null;
  return typeof value === type;
};

/** The keywords these schemas use. Unknown keywords ($schema, description) are ignored. No new dependency. */
function problems(schema, value, path = '$') {
  const errors = [];
  if ('const' in schema && value !== schema.const) errors.push(`${path} const`);
  if (schema.enum && !schema.enum.includes(value)) errors.push(`${path} enum`);
  const types = schema.type === undefined ? null : (Array.isArray(schema.type) ? schema.type : [schema.type]);
  if (types && !types.some(type => typeOk(type, value))) errors.push(`${path} type`);
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) errors.push(`${path} minimum`);
    if (schema.maximum !== undefined && value > schema.maximum) errors.push(`${path} maximum`);
  }
  if (typeof value === 'string' && schema.pattern && !new RegExp(schema.pattern).test(value)) errors.push(`${path} pattern`);
  if (value !== null && typeof value === 'object' && !Array.isArray(value) && (schema.properties || schema.required || schema.additionalProperties === false)) {
    for (const key of schema.required ?? []) if (!(key in value)) errors.push(`${path}.${key} required`);
    if (schema.additionalProperties === false) for (const key of Object.keys(value)) if (!schema.properties?.[key]) errors.push(`${path}.${key} unexpected`);
    for (const [key, sub] of Object.entries(schema.properties ?? {})) if (key in value) errors.push(...problems(sub, value[key], `${path}.${key}`));
  }
  if (Array.isArray(value) && (schema.items || schema.minItems !== undefined || schema.maxItems !== undefined)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push(`${path} minItems`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push(`${path} maxItems`);
    if (schema.items) value.forEach((item, i) => errors.push(...problems(schema.items, item, `${path}[${i}]`)));
  }
  return errors;
}

function ok(schema, value) {
  const found = problems(schema, value);
  assert.deepEqual(found, [], `${found.join('; ')} ${JSON.stringify(value).slice(0, 280)}`);
}

test('schema files are the nine v1 envelopes and the checker rejects a closed-schema miss', () => {
  for (const name of names) {
    assert.equal(schemas[name].$schema, 'https://json-schema.org/draft/2020-12/schema');
    assert.equal(schemas[name].properties.type.const, name);
    assert.equal(schemas[name].additionalProperties, false);
  }
  assert.deepEqual(problems(schemas.ping, { v: 1, type: 'ping' }), []);
  assert.ok(problems(schemas.ping, { v: 1, type: 'ping', seq: 1 }).includes('$.seq unexpected'));
  assert.ok(problems(schemas.ping, { type: 'ping' }).includes('$.v required'));
  assert.ok(problems(schemas.subscribe, { v: 1, type: 'subscribe', topic: 'world' }).length > 0);
  assert.equal(schemas.subscribe.properties.topics.items.pattern, '^(world|player:me|chat:city|city:[a-z0-9-]{1,64}|region:[a-z0-9_-]+(?::[A-Za-z0-9_.-]+)*|nation:(kindle|korund|aurelle|fulmara|meridian|confluence|ilmar|hoarvale|veldwood|varkand))$');
  assert.deepEqual(problems(schemas.subscribe, { v: 1, type: 'subscribe', topics: ['nation:kindle'] }), []);
  assert.ok(problems(schemas.subscribe, { v: 1, type: 'subscribe', topics: ['nation:KINDLE'] }).length > 0);
  assert.ok(problems(schemas.subscribe, { v: 1, type: 'subscribe', topics: ['nation:atlantis'] }).length > 0);
  assert.equal(schemas.unsubscribe.properties.topics.items.pattern, '^(world|city:[a-z0-9-]{1,64}|nation:(kindle|korund|aurelle|fulmara|meridian|confluence|ilmar|hoarvale|veldwood|varkand))$');
  assert.deepEqual(problems(schemas.unsubscribe, { v: 1, type: 'unsubscribe', topics: ['nation:kindle'] }), []);
  assert.ok(problems(schemas.unsubscribe, { v: 1, type: 'unsubscribe', topics: ['nation:KINDLE'] }).length > 0);
  assert.ok(problems(schemas.unsubscribe, { v: 1, type: 'unsubscribe', topics: ['nation:atlantis'] }).length > 0);
  assert.ok(problems(schemas.error, { v: 1, type: 'error', seq: 1, at: 1, data: { error: 'x', status: 99 } }).length > 0);
  assert.ok(problems(schemas['world.headline'], { v: 1, type: 'world.headline', topic: 'world', seq: 0, at: 1, data: {} }).length > 0);
});

for (const backend of ['sqlite', 'postgres']) test(`${backend}: live builders match hello, error, pong, world.snapshot and world.headline; client envelopes match`, async t => {
  const r = await localRuntime({ backend });
  t.after(() => r.close());
  const mod = await r.importModule('lib/realtime-world.ts');
  const now = Math.floor(r.now / 1000);
  const moon = '1969-07-20T20:17:40Z', moonUnix = -14182940;
  await r.db.prepare("INSERT INTO world_events (kind, headline, detail, location, occurred_at, sort_order) VALUES ('wire', 'Tranquility', 'A pre-1970 wire.', 'Moon', ?, 50)").bind(moon).run();
  const envs = [{}, { HARIMU_WORLD_NUMERIC_FIELDS_ENABLED: 'true', HARIMU_CITY_ID_SUMMARY_ENABLED: 'true' }];
  for (const env of envs) {
    const sent = [];
    const accept = data => {
      const message = JSON.parse(data);
      assert.ok(schemas[message.type], message.type);
      ok(schemas[message.type], message);
      sent.push(message);
    };
    const session = mod.attachRealtimeWorld({ accept() {}, send: accept }, { env, db: r.db, now });
    ok(schemas.hello, sent[0]);
    assert.equal('topic' in sent[0], false);
    assert.ok(problems(schemas.hello, { ...sent[0], topic: 'world' }).includes('$.topic unexpected'));
    assert.ok(problems(schemas.hello, { ...sent[0], seq: 0 }).length > 0);
    await session.onMessage('ping');
    ok(schemas.pong, sent.at(-1));
    assert.equal('topic' in sent.at(-1), false);
    const ping = { v: 1, type: 'ping' };
    ok(schemas.ping, ping);
    await session.onMessage(JSON.stringify(ping));
    ok(schemas.pong, sent.at(-1));
    assert.ok(problems(schemas.ping, { type: 'ping' }).length > 0, 'a ping without v is not the schema');
    await session.onMessage(JSON.stringify({ type: 'ping' }));
    ok(schemas.pong, sent.at(-1));
    const unsubscribe = { v: 1, type: 'unsubscribe', topics: ['world'] };
    ok(schemas.unsubscribe, unsubscribe);
    const skipped = sent.length;
    await session.onMessage(JSON.stringify(unsubscribe));
    assert.equal(sent.length, skipped, 'unsubscribe is skip-unknown on the world producer');
    const subscribe = { v: 1, type: 'subscribe', topics: ['city:forgehaven', 'world', 'chat:city'] };
    ok(schemas.subscribe, subscribe);
    const from = sent.length;
    await session.onMessage(JSON.stringify(subscribe));
    const round = sent.slice(from);
    assert.deepEqual(round.map(m => m.type).filter((type, i, all) => all.indexOf(type) === i).sort(), ['error', 'world.headline', 'world.snapshot']);
    const snap = round.find(m => m.type === 'world.snapshot');
    assert.equal(snap.topic, 'world');
    assert.equal(snap.seq, 1);
    const heads = round.filter(m => m.type === 'world.headline');
    assert.ok(heads.length >= 1);
    assert.equal(heads[0].seq, 2);
    assert.deepEqual(heads.map(m => m.data), snap.data.news);
    const { occurredAt, ...withoutAt } = heads[0].data;
    assert.equal(typeof occurredAt, 'string');
    assert.ok(problems(schemas['world.headline'], { ...heads[0], data: withoutAt }).some(e => e.includes('occurredAt')));
    const numeric = env.HARIMU_WORLD_NUMERIC_FIELDS_ENABLED === 'true';
    for (const item of snap.data.news) assert.equal('occurredAtUnix' in item, numeric);
    const moonItem = snap.data.news.find(item => item.occurredAt === moon);
    const moonHead = heads.find(message => message.data.occurredAt === moon);
    assert.ok(moonItem && moonHead, 'the pre-1970 world event is on the snapshot and a headline');
    if (numeric) {
      assert.equal(moonItem.occurredAtUnix, moonUnix);
      assert.equal(moonHead.data.occurredAtUnix, moonUnix);
      ok(schemas['world.snapshot'], snap);
      ok(schemas['world.headline'], moonHead);
    }
    for (const nation of snap.data.nations) assert.equal('capitalCityId' in nation, env.HARIMU_CITY_ID_SUMMARY_ENABLED === 'true');
    const korund = snap.data.nations.find(n => n.id === 'korund');
    assert.equal(korund.fogged, true);
    assert.equal('stability' in korund, false);
    const loose = { type: 'subscribe', topic: 'world' };
    assert.ok(problems(schemas.subscribe, loose).length > 0, 'singular topic without v is not §7.2');
    const looseFrom = sent.length;
    await session.onMessage(JSON.stringify(loose));
    assert.equal(sent[looseFrom].type, 'world.snapshot');
    assert.equal(sent[looseFrom].seq, 1);
  }
  const city = await r.importModule('lib/realtime-city.ts');
  const presence = await r.importModule('lib/city-presence.ts');
  const roster = members => presence.presenceRoster('kindle:forgehaven', members);
  const frame = (seq, members) => JSON.parse(city.cityPresenceFrame({ topic: 'city:forgehaven', cityId: 'forgehaven', seq }, 'kindle:forgehaven', roster(members), now));
  const plain = frame(0, [{ id: 'a', name: 'Ash', nationId: 'kindle' }]);
  ok(schemas['city.presence'], plain);
  assert.deepEqual([plain.seq, plain.data], [1, { cityId: 'forgehaven', presenceKey: 'kindle:forgehaven', count: 1, members: [{ name: 'Ash', nationId: 'kindle' }], truncated: false }]);
  const cut = frame(1, Array.from({ length: presence.presenceRosterCap + 1 }, (_, i) => ({ id: `m${i}`, name: `N${String(i).padStart(2, '0')}`, nationId: 'kindle' })));
  ok(schemas['city.presence'], cut);
  assert.deepEqual([cut.seq, cut.data.truncated, cut.data.count, cut.data.members.length], [2, true, presence.presenceRosterCap + 1, presence.presenceRosterCap]);
  assert.ok(problems(schemas['city.presence'], buildEnvelope('city.presence', {}, { topic: 'city:forgehaven', seq: 1, at: now })).some(e => e.includes('required')));
  ok(schemas.error, errorEnvelope({ error: 'Not found.', reason: 'not_found', status: 404 }, { seq: 3, at: now, topic: 'player:me' }));
  ok(schemas.error, errorEnvelope({ error: 'Sign in.' }, { seq: 4, at: now }));
  const liveError = (await (async () => {
    const sent = [];
    const session = mod.attachRealtimeWorld({ accept() {}, send(data) { sent.push(JSON.parse(data)); } }, { env: {}, db: r.db, now });
    await session.onMessage('{');
    return sent.at(-1);
  })());
  ok(schemas.error, liveError);
  assert.equal('topic' in liveError, false);
  assert.equal(liveError.data.reason, 'malformed');
});

test('ARC 7995394852 (a): error.json topic accepts any valid envelope topic, including an unknown one from /api/realtime, and still rejects invalid topics', async () => {
  const r = await localRuntime({ backend: 'sqlite' });
  try {
    const mod = await r.importModule('lib/realtime-world.ts');
    const envelope = await r.importModule('lib/protocol-envelope.ts');
    const now = 1_800_000_000;
    const live = async (env, raw) => {
      const sent = [];
      const session = mod.attachRealtimeWorld({ accept() {}, send(data) { sent.push(data); } }, { env, db: r.db, now });
      await session.onMessage(raw);
      return sent.at(-1);
    };
    const ON = { HARIMU_REALTIME_ERROR_TOPIC_ENABLED: 'true' };
    // the live unknown_topic error frame, flag on: carries topic foo:bar and validates
    for (const raw of [JSON.stringify({ v: 1, type: 'subscribe', topics: ['foo:bar'] }), JSON.stringify({ v: 1, type: 'resync', topic: 'foo:bar' }), JSON.stringify({ v: 1, type: 'unsubscribe', topics: ['foo:bar'] })]) {
      const frame = JSON.parse(await live(ON, raw));
      assert.deepEqual([frame.type, frame.topic, frame.data], ['error', 'foo:bar', { error: 'Unknown topic.', reason: 'bad_topic' }]);
      ok(schemas.error, frame);
      assert.equal(envelope.isProtocolTopic(frame.topic), true);
      const off = JSON.parse(await live({}, raw));
      assert.equal('topic' in off, false, 'flag off omits topic');
      ok(schemas.error, off);
    }
    // the schema pattern is exactly the envelope builder's topic rule
    assert.equal(schemas.error.properties.topic.pattern, '^[a-z][a-z0-9_-]*(:[A-Za-z0-9_.-]+)*$');
    for (const topic of ['world', 'city:forgehaven', 'nation:kindle', 'foo:bar', 'chat:city', 'region:a:B.c-d_e', 'player:me']) {
      assert.equal(envelope.isProtocolTopic(topic), true, topic);
      ok(schemas.error, { v: 1, type: 'error', topic, seq: 2, at: now, data: { error: 'Unknown topic.', reason: 'bad_topic' } });
    }
    // both sides: invalid topics are still rejected by error.json (and by the envelope rule)
    for (const topic of ['nation:', 'city:', 'World', 'foo bar', '', 'FOO:bar', 'foo:', ':foo', 'foo:b ar', 7, null]) {
      assert.equal(envelope.isProtocolTopic(topic), false, JSON.stringify(topic));
      assert.ok(problems(schemas.error, { v: 1, type: 'error', topic, seq: 2, at: now, data: { error: 'x' } }).length > 0, `error.json must reject ${JSON.stringify(topic)}`);
    }
    // an error frame without topic still passes
    ok(schemas.error, { v: 1, type: 'error', seq: 2, at: now, data: { error: 'A topic is required.', reason: 'bad_topic' } });
  } finally { await r.close(); }
});
