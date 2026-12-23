/** #1727: JSON Schema for the v1 nation.snapshot frame on topic nation:<slug> (#1785, GRAY 142), checked against the live WorldRealtimeCore.
 *  subscribe and resync frames match protocol/schemas/v1/nation.snapshot.json; unsubscribe sends no frame; unknown slugs and flag-off frames
 *  are the existing error frame. Invalid frames fail validation. No flag and no runtime change. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';

const schema = JSON.parse(readFileSync(new URL('../protocol/schemas/v1/nation.snapshot.json', import.meta.url), 'utf8'));
const errorSchema = JSON.parse(readFileSync(new URL('../protocol/schemas/v1/error.json', import.meta.url), 'utf8'));

const typeOk = (type, value) => {
  if (type === 'object') return value !== null && typeof value === 'object' && !Array.isArray(value);
  if (type === 'array') return Array.isArray(value);
  if (type === 'integer') return typeof value === 'number' && Number.isInteger(value);
  if (type === 'number') return typeof value === 'number' && Number.isFinite(value);
  if (type === 'null') return value === null;
  return typeof value === type;
};
/** The #1771 JSON Schema subset plus anyOf (data.nation is the world-snapshot nation entry or null). */
function problems(s, value, path = '$') {
  const errors = [];
  if (s.anyOf) { if (!s.anyOf.some(sub => problems(sub, value, path).length === 0)) errors.push(`${path} anyOf`); return errors; }
  if ('const' in s && value !== s.const) errors.push(`${path} const`);
  if (s.enum && !s.enum.includes(value)) errors.push(`${path} enum`);
  const types = s.type === undefined ? null : (Array.isArray(s.type) ? s.type : [s.type]);
  if (types && !types.some(type => typeOk(type, value))) errors.push(`${path} type`);
  if (typeof value === 'number' && s.minimum !== undefined && value < s.minimum) errors.push(`${path} minimum`);
  if (typeof value === 'string' && s.pattern && !new RegExp(s.pattern).test(value)) errors.push(`${path} pattern`);
  if (value !== null && typeof value === 'object' && !Array.isArray(value) && (s.properties || s.required || s.additionalProperties === false)) {
    for (const key of s.required ?? []) if (!(key in value)) errors.push(`${path}.${key} required`);
    if (s.additionalProperties === false) for (const key of Object.keys(value)) if (!s.properties?.[key]) errors.push(`${path}.${key} unexpected`);
    for (const [key, sub] of Object.entries(s.properties ?? {})) if (key in value) errors.push(...problems(sub, value[key], `${path}.${key}`));
  }
  if (Array.isArray(value) && s.items) value.forEach((item, i) => errors.push(...problems(s.items, item, `${path}[${i}]`)));
  if (Array.isArray(value)) {
    if (s.minItems !== undefined && value.length < s.minItems) errors.push(`${path} minItems`);
    if (s.maxItems !== undefined && value.length > s.maxItems) errors.push(`${path} maxItems`);
  }
  return errors;
}
const ok = (s, value) => { const found = problems(s, value); assert.deepEqual(found, [], `${found.join('; ')} ${JSON.stringify(value).slice(0, 280)}`); };


const FLAG = 'HARIMU_REALTIME_NATION_ENABLED', CITY = 'HARIMU_REALTIME_CITY_ENABLED', USER = 'user_nation_1727', iso = '2026-12-16T00:00:00.000Z';
const NOW = 1_800_000_000_000;
const writePattern = /^\s*(INSERT|UPDATE|DELETE|REPLACE|CREATE|DROP|ALTER)\b/i;
const r = await localRuntime({ backend: 'sqlite' });
after(() => r.close());
const [nation, mod, location] = await Promise.all(['lib/realtime-nation.ts', 'lib/world-realtime-do.ts', 'lib/city-location.ts'].map(f => r.importModule(f)));
await r.db.prepare("INSERT INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at) VALUES (?,'kindle','Nation 1727',18,0,'Good standing',?,?)").bind(USER, iso, iso).run();

// Two-nation fixture: wars and treaties that involve kindle, and ones between korund and aurelle that do not.
const t0 = Math.floor(NOW / 1000) - 10 * 86400;
const war = (id, a, d, ended = null) => r.db.prepare("INSERT INTO wars (id,request_id,pair_key,attacker_nation,defender_nation,declared_by,declared_at,mobilization_ends_at,ended_at,end_kind) VALUES (?,?,?,?,?,?,?,?,?,?)")
  .bind(id, 'req-' + id, [a, d].sort().join(':'), a, d, 'AI', t0, t0 + 172800, ended, ended === null ? null : 'other').run();
const treaty = (id, kind, p, o, status) => r.db.prepare("INSERT INTO treaties (id,request_id,pair_key,kind,proposer_nation,other_nation,proposed_by,proposed_at,status,decided_at,ratified_at,ends_at) VALUES (?,?,?,?,?,?,'AI',1,?,1,?,?)")
  .bind(id, 'req-' + id, [p, o].sort().join(':'), kind, p, o, status, status === 'in_force' ? 1 : null, status === 'in_force' ? NOW / 1000 + 86400 * 30 : null).run();
await war('w-kk', 'kindle', 'korund');
await war('w-ak', 'aurelle', 'kindle', t0 + 86400 * 3); // ended: not active
await war('w-ka', 'korund', 'aurelle');
await treaty('t-kk', 'trade', 'kindle', 'korund', 'in_force');
await treaty('t-ak', 'non-aggression', 'aurelle', 'kindle', 'proposed'); // not in force
await treaty('t-ka', 'trade', 'korund', 'aurelle', 'in_force');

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

function rig({ on = true, city = false, userId = null } = {}) {
  spy = { reads: 0, writes: [] };
  const seen = { auth: 0, opens: 0 };
  const CITY_PRESENCE = { idFromName: name => name, get: id => ({ fetch: async () => Response.json({ type: 'presence', cityKey: id, count: 1, members: [], truncated: false }) }) };
  const env = { CITY_PRESENCE, HARIMU_WAR_ENABLED: 'true', HARIMU_DIPLOMACY_ENABLED: 'true', ...(on ? { [FLAG]: 'true' } : {}), ...(city ? { [CITY]: 'true' } : {}) };
  const sockets = [];
  const state = { acceptWebSocket: ws => sockets.push(ws), getWebSockets: () => sockets, setWebSocketAutoResponse() {}, getWebSocketAutoResponseTimestamp: () => null,
    storage: { getAlarm: async () => 1, setAlarm: async () => {} } };
  const core = new mod.WorldRealtimeCore(state, env, { getDatabase: async () => { seen.opens++; return r.db; }, nowMs: () => NOW,
    authenticatedUserId: async () => { seen.auth++; return userId; }, readCityLocation: location.readCityLocation });
  const connect = async () => { await core.fetch(new Request('https://fixture.invalid/api/realtime', { headers: { Upgrade: 'websocket' } })); return sockets.at(-1); };
  const say = (ws, body) => core.webSocketMessage(ws, JSON.stringify({ v: 1, ...body }));
  return { core, seen, connect, say, env };
}

test('schema file: closed nation.snapshot envelope with the catalog topic pattern', () => {
  assert.equal(schema.$schema, 'https://json-schema.org/draft/2020-12/schema');
  assert.deepEqual([schema.properties.type.const, schema.additionalProperties, schema.properties.data.additionalProperties], ['nation.snapshot', false, false]);
  assert.deepEqual(schema.required, ['v', 'type', 'topic', 'seq', 'at', 'data']);
  assert.deepEqual(schema.properties.data.required, ['asOf', 'gameDay', 'nation', 'wars', 'treaties']);
  for (const slug of ['kindle', 'korund', 'aurelle', 'fulmara', 'meridian', 'confluence', 'ilmar', 'hoarvale', 'veldwood', 'varkand']) assert.equal(nation.nationSlug('nation:' + slug), slug);
});

for (const backend of ['sqlite', 'postgres']) test(`${backend}: live nation:<slug> subscribe and resync frames match nation.snapshot; unsubscribe sends nothing`, async () => {
  for (const extra of [{}, { HARIMU_CITY_ID_SUMMARY_ENABLED: 'true' }]) {
    const live = rig(); Object.assign(live.env, extra);
    const ws = await live.connect();
    const step = async m => { const from = ws.sent.length; await live.say(ws, m); return ws.frames.slice(from); };
    const capital = 'HARIMU_CITY_ID_SUMMARY_ENABLED' in extra;
    for (const slug of ['kindle', 'korund', 'aurelle']) {
      const [sub] = await step({ type: 'subscribe', topics: ['nation:' + slug] });
      ok(schema, sub);
      assert.deepEqual([sub.type, sub.topic, sub.seq, sub.data.nation?.id], ['nation.snapshot', 'nation:' + slug, 1, slug]);
      assert.equal('capitalCityId' in sub.data.nation, capital, slug);
      const involves = w => w.attacker === slug || w.defender === slug;
      assert.ok(sub.data.wars.every(involves) && sub.data.treaties.every(t => t.nations.includes(slug)));
      const [re] = await step({ type: 'resync', topic: 'nation:' + slug });
      ok(schema, re);
      assert.deepEqual([re.seq, re.data], [2, sub.data]);
      const quiet = await step({ type: 'unsubscribe', topics: ['nation:' + slug] });
      assert.deepEqual(quiet, [], 'unsubscribe sends no frame');
      const [again] = await step({ type: 'resync', topic: 'nation:' + slug });
      ok(schema, again);
      assert.equal(again.seq, 3, 'resync after unsubscribe continues the seq');
    }
    assert.equal(ws.frames.find(f => f.topic === 'nation:korund').data.nation.fogged, true);
    for (const m of [{ type: 'resync', topic: 'nation:atlantis' }, { type: 'subscribe', topics: ['nation:KINDLE'] }, { type: 'unsubscribe', topics: ['nation:'] }]) {
      const [err] = await step(m);
      ok(errorSchema, err);
      assert.deepEqual([err.data.error, err.data.reason], ['Unknown topic.', 'bad_topic']);
      assert.ok(problems(schema, err).length > 0, 'an error frame is not a nation.snapshot');
    }
    const off = rig({ on: false }); const o = await off.connect();
    await off.say(o, { type: 'subscribe', topics: ['nation:kindle'] }); await off.say(o, { type: 'resync', topic: 'nation:kindle' });
    for (const f of o.frames.slice(1)) { ok(errorSchema, f); assert.equal(f.data.reason, 'bad_topic'); }
    assert.deepEqual(spy.writes, []);
  }
});

test('invalid nation.snapshot frames fail validation', async () => {
  const live = rig(); const ws = await live.connect();
  await live.say(ws, { type: 'subscribe', topics: ['nation:kindle'] });
  const good = ws.frames.at(-1); ok(schema, good);
  const clone = () => structuredClone(good);
  const bad = {
    'wrong type': f => { f.type = 'nation.presence'; },
    'unknown slug': f => { f.topic = 'nation:atlantis'; },
    'upper-case slug': f => { f.topic = 'nation:KINDLE'; },
    'city topic': f => { f.topic = 'city:forgehaven'; },
    'seq 0': f => { f.seq = 0; },
    'fractional seq': f => { f.seq = 1.5; },
    'v 2': f => { f.v = 2; },
    'extra envelope key': f => { f.extra = 1; },
    'missing topic': f => { delete f.topic; },
    'missing data key': f => { delete f.data.treaties; },
    'extra data key': f => { f.data.map = {}; },
    'nation without id': f => { delete f.data.nation.id; },
    'nation as string': f => { f.data.nation = 'kindle'; },
    'bad war status': f => { f.data.wars = [{ attacker: 'kindle', defender: 'korund', status: 'ended', declaredAt: 1 }]; },
    'treaty with one nation': f => { f.data.treaties = [{ kind: 'trade', nations: ['kindle'], endsAt: null }]; },
    'gameDay 0': f => { f.data.gameDay = 0; },
  };
  for (const [name, mutate] of Object.entries(bad)) { const f = clone(); mutate(f); assert.ok(problems(schema, f).length > 0, `${name} passed validation`); }
  const nul = clone(); nul.data.nation = null; ok(schema, nul); // the builder's `?? null` fallback
});

test('mutants: a loosened topic pattern, seq minimum 0, an open data object, or a dropped required key is caught by the negative cases', () => {
  const tree = mutantTree();
  try {
    for (const [from, to] of [
      ['"pattern": "^nation:(kindle|korund', '"pattern": "^nation:([a-z]+|kindle|korund'],
      ['"required": ["asOf", "gameDay", "nation", "wars", "treaties"]', '"required": ["asOf", "gameDay", "nation", "wars"]'],
      ['"seq": {"type": "integer", "minimum": 1}', '"seq": {"type": "integer", "minimum": 0}'],
      ['"type": "object",\n      "additionalProperties": false,\n      "required": ["asOf"', '"type": "object",\n      "additionalProperties": true,\n      "required": ["asOf"'],
    ]) {
      const restore = tree.mutate('protocol/schemas/v1/nation.snapshot.json', from, to);
      try { assert.notEqual(tree.run(['tests/nation-snapshot-schema-1727.test.mjs'], 'invalid').status, 0, `mutant survived: ${to}`); } finally { restore(); }
    }
  } finally { tree.close(); }
});
