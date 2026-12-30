/** #1727 A5 (client-protocol-spec §7.2): topic nation:<slug> on GET /api/realtime behind HARIMU_REALTIME_NATION_ENABLED
 *  (GRAY 142, dense index 141). Both sides of each pair, on SQLite with a SQL spy and fakes for the DO state: flag off unchanged vs
 *  on; a known slug subscribes vs an unknown or malformed one is the existing Unknown topic error with no read; the public snapshot
 *  carries only the nation's own wars and treaties (two-nation fixture); signed-out and signed-in clients get the same public
 *  snapshot; resync and unsubscribe match the world conventions; nation, world and city state stay independent. */
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { FLAG_PACKS } from '../lib/flag-pack.mjs';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';

const FLAG = 'HARIMU_REALTIME_NATION_ENABLED', CITY = 'HARIMU_REALTIME_CITY_ENABLED', USER = 'user_nation_1727', iso = '2026-12-16T00:00:00.000Z';
const NOW = 1_800_000_000_000;
const writePattern = /^\s*(INSERT|UPDATE|DELETE|REPLACE|CREATE|DROP|ALTER)\b/i;
const r = await localRuntime({ backend: 'sqlite' });
after(() => r.close());
const [nation, mod, location, world, header] = await Promise.all(['lib/realtime-nation.ts', 'lib/world-realtime-do.ts', 'lib/city-location.ts', 'lib/world-snapshot.ts', 'lib/protocol-header.ts'].map(f => r.importModule(f)));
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
  const connect = async () => { await core.fetch(new Request('https://fixture.invalid/api/realtime', { headers: { Upgrade: 'websocket', Origin: 'https://fixture.invalid' } })); return sockets.at(-1); };
  const say = (ws, body) => core.webSocketMessage(ws, JSON.stringify({ v: 1, ...body }));
  return { core, seen, connect, say, env };
}
const snapshotReads = async env => { spy.reads = 0; await world.readWorldSnapshot(r.db, env, NOW / 1000); const n = spy.reads; spy.reads = 0; return n; };
const unknownError = f => [f.type, f.data.error, f.data.reason, 'topic' in f];

test('flags: GRAY 142 at dense index 141, appended after GRAY 141', () => {
  const gray = FLAG_PACKS.HARIMU_GRAY_PACK;
  assert.deepEqual([gray.indexOf(FLAG), gray.indexOf('HARIMU_BEARER_ORIGIN_BYPASS_ENABLED') + 1, gray.length], [141, 141, 144]);
  assert.equal(nation.realtimeNationEnabled({}), false);
  assert.equal(nation.realtimeNationEnabled({ HARIMU_GRAY_PACK_2: JSON.stringify({ [FLAG]: 'true' }) }), true);
});

test('flag off: nation:<slug> is the existing Unknown topic error with no read vs flag on subscribes', async () => {
  const off = rig({ on: false });
  const a = await off.connect(), b = await off.connect();
  for (const body of [{ type: 'subscribe', topics: ['nation:kindle'] }, { type: 'resync', topic: 'nation:kindle' }, { type: 'unsubscribe', topics: ['nation:kindle'] }]) await off.say(a, body);
  await off.say(b, { type: 'subscribe', topics: ['nation:atlantis'] });
  assert.deepEqual([spy.reads, off.seen.opens, spy.writes], [0, 0, []]);
  for (const [i, f] of a.frames.slice(1).entries()) assert.deepEqual([...unknownError(f), f.seq], ['error', 'Unknown topic.', 'bad_topic', false, i + 2]);
  assert.deepEqual([a.sent[0], a.sent[1]], b.sent, 'flag off: nation:kindle gets byte-identical output to an unknown topic');
  assert.equal('nations' in a.att, false, 'flag off: nothing stored');
  const on = rig();
  const ws = await on.connect();
  await on.say(ws, { type: 'subscribe', topics: ['nation:kindle'] });
  assert.deepEqual([ws.frames.at(-1).type, ws.frames.at(-1).topic, ws.frames.at(-1).seq], ['nation.snapshot', 'nation:kindle', 1]);
});

test('a known slug subscribes with its public summary, active wars and in-force treaties vs an unknown or malformed slug is an error with no read', async () => {
  const on = rig();
  const ws = await on.connect();
  const quiet = { reads: spy.reads, opens: on.seen.opens };
  for (const topic of ['nation:atlantis', 'nation:', 'nation:KINDLE', 'nation:kindle:x']) {
    await on.say(ws, { type: 'subscribe', topics: [topic] });
    assert.deepEqual(unknownError(ws.frames.at(-1)), ['error', 'Unknown topic.', 'bad_topic', false], topic);
    await on.say(ws, { type: 'resync', topic });
    assert.deepEqual(unknownError(ws.frames.at(-1)), ['error', 'Unknown topic.', 'bad_topic', false], topic);
  }
  assert.deepEqual([spy.reads, on.seen.opens, spy.writes, 'nations' in ws.att], [quiet.reads, quiet.opens, [], false], 'unknown slug: catalog-resolved, no read, not subscribed');
  const reads = await snapshotReads(on.env);
  spy.reads = 0;
  const snap = await world.readWorldSnapshot(r.db, on.env, NOW / 1000);
  for (const slug of ['kindle', 'aurelle']) {
    spy = { reads: 0, writes: [] };
    const from = ws.sent.length;
    await on.say(ws, { type: 'subscribe', topics: ['nation:' + slug] });
    assert.equal(spy.reads, reads, 'one world snapshot read');
    assert.deepEqual(spy.writes, [], 'no writes');
    const f = ws.frames.slice(from);
    assert.equal(f.length, 1);
    assert.deepEqual([f[0].type, f[0].topic, f[0].seq], ['nation.snapshot', 'nation:' + slug, 1]);
    assert.deepEqual(Object.keys(f[0]), ['v', 'type', 'topic', 'seq', 'at', 'data']);
    assert.deepEqual(Object.keys(f[0].data).sort(), ['asOf', 'gameDay', 'nation', 'treaties', 'wars']);
    assert.deepEqual(f[0].data.nation, snap.nations.find(n => n.id === slug));
    assert.deepEqual([f[0].data.asOf, f[0].data.gameDay], [snap.asOf, snap.gameDay]);
    const involves = w => w.attacker === slug || w.defender === slug;
    assert.deepEqual(f[0].data.wars, snap.wars.filter(involves));
    assert.ok(f[0].data.wars.length >= 1 && f[0].data.wars.every(involves), slug + ' wars are its own');
    assert.ok(snap.wars.some(w => !involves(w)), 'fixture has a war between other nations');
    const party = t => t.nations.includes(slug);
    assert.deepEqual(f[0].data.treaties, snap.treaties.filter(party));
    assert.ok(f[0].data.treaties.length === 1 && f[0].data.treaties.every(party), slug + ' treaties are its own');
    assert.ok(snap.treaties.some(t => !party(t)), 'fixture has a treaty between other nations');
    assert.deepEqual(ws.att.nations[slug], { topic: 'nation:' + slug, seq: 1 });
  }
  assert.ok(snap.wars.length === 2 && snap.treaties.length === 2, JSON.stringify([snap.wars, snap.treaties]));
});

test('signed-out and signed-in clients get the same public nation snapshot, with no private fields', async () => {
  const got = [];
  for (const userId of [null, USER]) {
    const on = rig({ userId });
    const ws = await on.connect();
    await on.say(ws, { type: 'subscribe', topics: ['nation:aurelle', 'nation:korund'] });
    got.push(ws.sent.slice(1));
    for (const f of ws.frames.slice(1)) {
      assert.equal(f.type, 'nation.snapshot');
      assert.equal(JSON.stringify(f.data).includes(USER), false);
      for (const key of ['userId', 'citizens', 'influence', 'capacity', 'private', 'fog']) assert.equal(key in f.data || key in f.data.nation, false, key);
    }
  }
  assert.deepEqual(got[0], got[1], 'signed-out and signed-in bytes are identical');
});

test('resync re-sends nation.snapshot at ++seq (subscribed or not, sinceSeq ignored); unsubscribe sends nothing and keeps the seq', async () => {
  const on = rig();
  const ws = await on.connect();
  await on.say(ws, { type: 'unsubscribe', topics: ['nation:kindle'] });
  assert.deepEqual([ws.sent.length, 'nations' in ws.att, spy.reads, spy.writes], [1, false, 0, []], 'unsubscribe when not subscribed: no frame, nothing stored');
  await on.say(ws, { type: 'resync', topic: 'nation:kindle' });
  assert.deepEqual([ws.frames.at(-1).type, ws.frames.at(-1).seq, ws.att.nations.kindle], ['nation.snapshot', 1, { topic: 'nation:kindle', seq: 1, subscribed: false }], 'a first resync does not subscribe');
  await on.say(ws, { type: 'resync', topic: 'nation:kindle', sinceSeq: 0 });
  assert.deepEqual([ws.frames.at(-1).seq, ws.att.nations.kindle.subscribed], [2, false], 'sinceSeq is ignored');
  await on.say(ws, { type: 'subscribe', topics: ['nation:kindle'] });
  assert.deepEqual([ws.frames.at(-1).seq, ws.att.nations.kindle], [1, { topic: 'nation:kindle', seq: 1 }], 'a subscribe restarts at seq 1 and is live');
  await on.say(ws, { type: 'resync', topic: 'nation:kindle' });
  assert.deepEqual([ws.frames.at(-1).type, ws.frames.at(-1).seq, 'subscribed' in ws.att.nations.kindle], ['nation.snapshot', 2, false], 'live resync continues the seq and stays live');
  const quiet = ws.sent.length;
  spy = { reads: 0, writes: [] };
  await on.say(ws, { type: 'unsubscribe', topics: ['nation:kindle'] });
  assert.deepEqual([ws.sent.length, ws.att.nations.kindle, spy.reads], [quiet, { topic: 'nation:kindle', seq: 2, subscribed: false }, 0], 'unsubscribe: no frame, seq kept');
  await on.say(ws, { type: 'unsubscribe', topics: ['nation:kindle'] });
  assert.deepEqual([ws.sent.length, ws.att.nations.kindle.seq], [quiet, 2], 'unsubscribing twice is clean');
  await on.say(ws, { type: 'resync', topic: 'nation:kindle' });
  assert.deepEqual([ws.frames.at(-1).seq, ws.att.nations.kindle.subscribed], [3, false], 'resync after unsubscribe continues upward and does not rejoin');
  assert.deepEqual(spy.writes, []);
});

test('nation, world and city subscriptions on one socket keep separate state and seqs', async () => {
  const on = rig({ city: true, userId: USER });
  const ws = await on.connect();
  await on.say(ws, { type: 'subscribe', topics: ['world', 'nation:kindle'] });
  await on.say(ws, { type: 'subscribe', topics: ['city:forgehaven'] });
  assert.deepEqual(ws.frames.slice(1).map(f => f.topic), ['world', ...ws.frames.slice(1).filter(f => f.type === 'world.headline').map(() => 'world'), 'nation:kindle', 'city:forgehaven']);
  const before = { world: ws.att.topic, subscribed: ws.att.subscribed, cities: structuredClone(ws.att.cities) };
  assert.equal(ws.frames.at(-1).type, 'city.presence');
  await on.say(ws, { type: 'subscribe', topics: ['nation:aurelle'] });
  await on.say(ws, { type: 'resync', topic: 'nation:kindle' });
  assert.equal(ws.frames.at(-1).seq, 2);
  await on.say(ws, { type: 'unsubscribe', topics: ['nation:kindle'] });
  assert.deepEqual([ws.att.topic, ws.att.subscribed, ws.att.cities], [before.world, before.subscribed, before.cities], 'nation actions leave world and city alone');
  assert.deepEqual([ws.att.nations.kindle.subscribed, ws.att.nations.aurelle], [false, { topic: 'nation:aurelle', seq: 1 }]);
  const nations = structuredClone(ws.att.nations);
  await on.say(ws, { type: 'unsubscribe', topics: ['world'] });
  const citySeq = ws.att.cities['kindle:forgehaven'].seq, beforeCity = ws.sent.length;
  await on.say(ws, { type: 'resync', topic: 'city:forgehaven' });
  assert.deepEqual(ws.frames.slice(beforeCity).map(f => [f.type, f.topic, f.seq]), [['city.presence', 'city:forgehaven', citySeq + 1]], 'nation flag on: city resync still falls through to the city hook at ++seq');
  assert.equal(ws.att.cities['kindle:forgehaven'].seq, citySeq + 1);
  await on.say(ws, { type: 'unsubscribe', topics: ['city:forgehaven'] });
  assert.deepEqual(ws.att.nations, nations, 'world and city actions leave the nation state alone');
  await on.say(ws, { type: 'subscribe', topics: ['world'] });
  assert.deepEqual([ws.frames.filter(f => f.topic === 'world').find(f => f.type === 'world.snapshot' && f.seq === 1) !== undefined, ws.att.nations], [true, nations]);
  const off = rig({ city: true, userId: USER, on: false });
  const c = await off.connect();
  await off.say(c, { type: 'subscribe', topics: ['city:forgehaven', 'nation:kindle'] });
  assert.deepEqual([c.frames.at(-2).type, unknownError(c.frames.at(-1))], ['city.presence', ['error', 'Unknown topic.', 'bad_topic', false]], 'nation flag off: city still works');
});

test('realtimeNation capability: listed when GRAY 142 is on, omitted when off', () => {
  assert.equal(header.PROTOCOL_CAPABILITIES.realtimeNation, FLAG);
  for (const env of [{ [FLAG]: 'true' }, { HARIMU_GRAY_PACK_2: JSON.stringify({ [FLAG]: 'true' }) }]) assert.equal(header.protocolFeatures(env).realtimeNation, true);
  for (const env of [{}, { [FLAG]: 'false' }, { [FLAG]: 'TRUE' }, { HARIMU_GRAY_PACK_2: JSON.stringify({ [FLAG]: 'false' }) }]) assert.equal(Object.hasOwn(header.protocolFeatures(env), 'realtimeNation'), false);
  assert.deepEqual(Object.keys(header.protocolFeatures({ [FLAG]: 'true' })).at(-1), 'realtimeNation');
});

test('mutants: dropping the flag gate, weakening the nation war/treaty filters, or unsubscribe not marking the topic is caught', () => {
  const tree = mutantTree();
  try {
    for (const [file, from, to] of [
      ['lib/world-realtime-do.ts', 'if (realtimeNationEnabled(this.env)) {', 'if (true) {'],
      ['lib/realtime-nation.ts', 'snapshot.wars.filter(w => w.attacker === slug || w.defender === slug)', 'snapshot.wars.filter(() => true)'],
      ['lib/realtime-nation.ts', 'snapshot.treaties.filter(t => t.nations.includes(slug', 'snapshot.treaties.filter(( => true'],
      ['lib/realtime-nation.ts', 'if (sub) sub.subscribed = false; return true;', 'return true;'],
    ]) {
      const restore = tree.mutate(file, from, to);
      try { assert.notEqual(tree.run(['tests/realtime-nation-1727.test.mjs'], '.').status, 0, `mutant survived: ${to}`); } finally { restore(); }
    }
  } finally { tree.close(); }
});
