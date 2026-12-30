/** #1727 slice 2 (ARC ruling 7788465869): topic city:<slug> on /api/realtime behind HARIMU_REALTIME_CITY_ENABLED (GRAY 140,
 *  dense index 139). Both sides of each pair, on SQLite with a SQL spy and fakes for the DO state and CityPresence: flag off
 *  unchanged vs on; a known slug subscribes vs an unknown slug is the existing Unknown topic error; slug to presenceKey;
 *  city.presence frames carry topic city:<slug> at seq 1, 2, ...; the city seq is independent of the world topic's. */
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { FLAG_PACKS } from '../lib/flag-pack.mjs';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';

const FLAG = 'HARIMU_REALTIME_CITY_ENABLED', USER = 'user_city_1727', iso = '2026-12-16T00:00:00.000Z';
const writePattern = /^\s*(INSERT|UPDATE|DELETE|REPLACE|CREATE|DROP|ALTER)\b/i;
const r = await localRuntime({ backend: 'sqlite' });
after(() => r.close());
const [city, mod, location, cities, rt] = await Promise.all(['lib/realtime-city.ts', 'lib/world-realtime-do.ts', 'lib/city-location.ts', 'lib/cities.ts', 'lib/realtime-world.ts'].map(f => r.importModule(f)));
await r.db.prepare("INSERT INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at) VALUES (?,'kindle','City 1727',18,0,'Good standing',?,?)").bind(USER, iso, iso).run();
const other = cities.citiesForNation('kindle').find(c => !c.capital).id;
const basePrepare = r.db.prepare.bind(r.db);
let spy = { reads: 0, writes: [] };
r.db.prepare = sql => { spy.reads++; if (writePattern.test(sql)) spy.writes.push(sql); return basePrepare(sql); };

class FakeWs {
  sent = []; closed = null; att = null;
  send(data) { this.sent.push(String(data)); }
  close(code, reason) { this.closed = [code, reason]; }
  serializeAttachment(value) { this.att = structuredClone(value); }
  deserializeAttachment() { return structuredClone(this.att); }
  get frames() { return this.sent.map(text => JSON.parse(text)); }
}
globalThis.WebSocketPair = class { constructor() { this[0] = {}; this[1] = new FakeWs(); } };

const roster = key => ({ type: 'presence', cityKey: key, count: 1, members: [{ name: 'Ash', nationId: 'kindle' }], truncated: false });
function rig({ on = true, userId = USER } = {}) {
  spy = { reads: 0, writes: [] };
  const seen = { auth: 0, opens: 0, roster: [] };
  const CITY_PRESENCE = { idFromName: name => name, get: id => ({ fetch: async request => { seen.roster.push([id, new URL(request.url).pathname]); return Response.json(roster(id)); } }) };
  const env = on ? { [FLAG]: 'true', CITY_PRESENCE } : { CITY_PRESENCE };
  const sockets = [];
  const state = { acceptWebSocket: ws => sockets.push(ws), getWebSockets: () => sockets, setWebSocketAutoResponse() {}, getWebSocketAutoResponseTimestamp: () => null,
    storage: { getAlarm: async () => 1, setAlarm: async () => {} } };
  const core = new mod.WorldRealtimeCore(state, env, { getDatabase: async () => { seen.opens++; return r.db; }, nowMs: () => 1_800_000_000_000,
    authenticatedUserId: async () => { seen.auth++; return userId; }, readCityLocation: location.readCityLocation });
  const connect = async () => { await core.fetch(new Request('https://fixture.invalid/api/realtime', { headers: { Upgrade: 'websocket', Origin: 'https://fixture.invalid' } })); return sockets.at(-1); };
  const say = (ws, body) => core.webSocketMessage(ws, JSON.stringify({ v: 1, ...body }));
  const push = key => core.fetch(new Request('https://world-realtime' + city.CITY_PUSH_PATH, { method: 'POST', body: JSON.stringify(roster(key)) }));
  return { core, seen, connect, say, push, env };
}

test('flags: GRAY 140 at dense index 139, appended after GRAY 139', () => {
  const gray = FLAG_PACKS.HARIMU_GRAY_PACK;
  assert.deepEqual([gray.indexOf(FLAG), gray.indexOf('HARIMU_WORLD_NUMERIC_FIELDS_ENABLED') + 1], [139, 139]);
});

test('flag off: city:<slug> is the existing Unknown topic error with no auth, read or roster call, and no push vs flag on subscribes', async () => {
  const off = rig({ on: false });
  const ws = await off.connect();
  await off.say(ws, { type: 'subscribe', topics: ['city:forgehaven'] });
  const error = ws.frames.at(-1);
  assert.deepEqual([error.type, error.data.error, error.data.reason, 'topic' in error], ['error', 'Unknown topic.', 'bad_topic', false]);
  assert.deepEqual([off.seen, spy.reads, ws.att], [{ auth: 0, opens: 0, roster: [] }, 0, { conn: 2, topic: 0, lastActive: 1_800_000_000_000 }]);
  assert.equal((await off.push('kindle:forgehaven')).status, 426, 'flag off: the push path is not taken');
  assert.equal(city.pushCityRoster(off.env, roster('kindle:forgehaven')), null, 'flag off: CityPresence pushes nothing');
  const on = rig();
  const sub = await on.connect();
  await on.say(sub, { type: 'subscribe', topics: ['city:forgehaven'] });
  assert.equal(sub.frames.at(-1).type, 'city.presence');
  assert.equal(on.seen.auth, 1);
});

test('slug to presenceKey: a catalog slug maps to nationId:cityId with no read vs an unknown slug or another topic is null', async () => {
  spy = { reads: 0, writes: [] };
  assert.deepEqual(await city.resolveCityTopic(r.db, 'city:forgehaven'), { topic: 'city:forgehaven', cityId: 'forgehaven', nationId: 'kindle', presenceKey: 'kindle:forgehaven' });
  for (const topic of ['city:atlantis', 'city:', 'world', 'forgehaven', 'city:kindle:forgehaven', 7]) assert.equal(await city.resolveCityTopic(r.db, topic), null, String(topic));
  assert.equal(spy.reads, 0);
});

test('a known slug that is your current city subscribes vs an unknown slug, signed out, or another city is an error with no topic', async () => {
  const on = rig();
  const ws = await on.connect();
  await on.say(ws, { type: 'subscribe', topics: ['city:atlantis'] });
  assert.deepEqual([ws.frames.at(-1).data.error, ws.frames.at(-1).data.reason, spy.reads], ['Unknown topic.', 'bad_topic', 0], 'unknown slug: no read');
  await on.say(ws, { type: 'subscribe', topics: [`city:${other}`] });
  assert.deepEqual([ws.frames.at(-1).type, ws.frames.at(-1).data.reason, 'topic' in ws.frames.at(-1)], ['error', 'forbidden', false], 'not your current city');
  const out = rig({ userId: null }), anon = await out.connect();
  await out.say(anon, { type: 'subscribe', topics: ['city:forgehaven'] });
  assert.deepEqual([anon.frames.at(-1).data.reason, spy.reads, out.seen.roster], ['unauthorized', 0, []]);
  spy = { reads: 0, writes: [] };
  await on.say(ws, { type: 'subscribe', topics: ['city:forgehaven'] });
  assert.deepEqual(on.seen.roster, [['kindle:forgehaven', city.CITY_ROSTER_PATH]]);
  assert.equal(spy.reads, 3, 'SQL spy: the citizen row plus readCityLocation (its normalizing upsert and its SELECT)');
  assert.deepEqual(spy.writes.map(sql => sql.trim().split(/\s+/).slice(0, 3).join(' ')), ['INSERT INTO citizen_city_locations(user_id,nation_id,home_city_id,current_city_id,updated_at)'], 'the same location upsert /api/presence/ws makes');
});

test('city.presence carries topic city:<slug> at seq 1, then 2, 3 on pushes; the city seq is independent of the world topic', async () => {
  const on = rig();
  const ws = await on.connect();
  await on.say(ws, { type: 'subscribe', topics: ['world', 'city:forgehaven'] });
  const world = ws.frames.filter(f => f.topic === 'world'), first = ws.frames.filter(f => f.topic === 'city:forgehaven');
  assert.equal(world[0].seq, 1);
  assert.deepEqual(first.map(f => [f.type, f.seq]), [['city.presence', 1]], 'the city topic starts at 1 after world used 1..n');
  assert.deepEqual(first[0].data, { cityId: 'forgehaven', presenceKey: 'kindle:forgehaven', count: 1, members: [{ name: 'Ash', nationId: 'kindle' }], truncated: false });
  spy = { reads: 0, writes: [] };
  const from = ws.sent.length;
  assert.equal((await on.push('kindle:forgehaven')).status, 204);
  await on.push('kindle:stonehearth');
  await on.push('kindle:forgehaven');
  assert.deepEqual(ws.frames.slice(from).map(f => [f.type, f.topic, f.seq]), [['city.presence', 'city:forgehaven', 2], ['city.presence', 'city:forgehaven', 3]], 'another city is not pushed');
  assert.equal(spy.reads, 0, 'a push does not read');
  assert.equal(ws.att.topic, world.length, 'pushes leave the world seq alone');
  await on.say(ws, { type: 'subscribe', topics: ['world'] });
  assert.equal(ws.frames.slice(from + 2)[0].seq, 1, 'world restarts at 1; the city seq does not move it');
  await on.say(ws, { type: 'subscribe', topics: ['city:forgehaven'] });
  assert.equal(ws.frames.at(-1).seq, 1, 'a fresh city subscribe restarts at 1');
});

test('a headline push leaves attachment.cities intact: the next city push continues the city seq', async () => {
  const on = rig();
  const ws = await on.connect();
  await on.say(ws, { type: 'subscribe', topics: ['world', 'city:forgehaven'] });
  const cities = structuredClone(ws.att.cities), worldSeq = ws.att.topic;
  const res = await on.core.fetch(new Request('https://world-realtime' + rt.HEADLINE_FANOUT_PATH, { method: 'POST', body: JSON.stringify({ items: [{ kind: 'wire', headline: 'Tick', detail: 'New', location: null, occurredAt: iso }] }) }));
  assert.equal(res.status, 204);
  assert.deepEqual([ws.frames.at(-1).type, ws.att.topic], ['world.headline', worldSeq + 1], 'the headline reached the subscriber');
  assert.deepEqual(ws.att.cities, cities, 'the city subscriptions survive the headline push');
  await on.push('kindle:forgehaven');
  assert.deepEqual([ws.frames.at(-1).type, ws.frames.at(-1).topic, ws.frames.at(-1).seq], ['city.presence', 'city:forgehaven', 2]);
});

test('city push body: a valid roster is delivered vs an empty or invalid body returns 204 and pushes nothing', async () => {
  const on = rig();
  const ws = await on.connect();
  await on.say(ws, { type: 'subscribe', topics: ['city:forgehaven'] });
  const post = body => on.core.fetch(new Request('https://world-realtime' + city.CITY_PUSH_PATH, { method: 'POST', ...(body === undefined ? {} : { body }) }));
  const from = ws.sent.length;
  for (const body of [undefined, '', '{', 'null', '[]', '{"count":1}']) {
    const res = await post(body);
    assert.deepEqual([res.status, await res.text()], [204, ''], JSON.stringify(body ?? null));
  }
  assert.deepEqual([ws.sent.length, ws.att.cities['kindle:forgehaven'].seq], [from, 1], 'a bad body sends nothing');
  assert.equal((await post(JSON.stringify(roster('kindle:forgehaven')))).status, 204);
  assert.deepEqual(ws.frames.slice(from).map(f => [f.type, f.seq]), [['city.presence', 2]], 'a valid body is pushed');
});

test('mutants: dropping the flag gate, the current-city check, or the city subscriptions on a headline push is caught', () => {
  const tree = mutantTree();
  try {
    for (const [file, from, to, name] of [
      ['lib/world-realtime-do.ts', 'const otherTopic = realtimeCityEnabled(this.env) && readCityLocation ?', 'const otherTopic = readCityLocation ?', 'flag off:'],
      ['lib/realtime-city.ts', "!== city.presenceKey) { c.fail(", "=== 'never') { c.fail(", 'a known slug'],
      ['lib/world-realtime-do.ts', '          ws.serializeAttachment(next);', '          ws.serializeAttachment({ ...next, cities: {} });', 'a headline push leaves'],
    ]) {
      const restore = tree.mutate(file, from, to);
      try { assert.notEqual(tree.run(['tests/realtime-city-1727.test.mjs'], name).status, 0, `mutant survived: ${to}`); } finally { restore(); }
    }
  } finally { tree.close(); }
});
