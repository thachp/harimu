/** #1727 (ARC ruling 7792520883, Tier S): city:<slug> resync and unsubscribe on /api/realtime behind HARIMU_REALTIME_CITY_ENABLED
 *  (GRAY 140, dense index 139). No new flag. Resync re-sends city.presence and continues that city's seq. Unsubscribe stops
 *  live city.presence pushes and sends nothing. Flag off is the same Unknown topic error as any other non-world topic. */
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { FLAG_PACKS } from '../lib/flag-pack.mjs';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';

const FLAG = 'HARIMU_REALTIME_CITY_ENABLED', USER = 'user_city_resync_1727', iso = '2026-12-16T00:00:00.000Z';
const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const writePattern = /^\s*(INSERT|UPDATE|DELETE|REPLACE|CREATE|DROP|ALTER)\b/i;
const r = await localRuntime({ backend: 'sqlite' });
after(() => r.close());
const [city, mod, location, cities, rt] = await Promise.all(['lib/realtime-city.ts', 'lib/world-realtime-do.ts', 'lib/city-location.ts', 'lib/cities.ts', 'lib/realtime-world.ts'].map(f => r.importModule(f)));
await r.db.prepare("INSERT INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at) VALUES (?,'kindle','City resync',18,0,'Good standing',?,?)").bind(USER, iso, iso).run();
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
const presence = { cityId: 'forgehaven', presenceKey: 'kindle:forgehaven', count: 1, members: [{ name: 'Ash', nationId: 'kindle' }], truncated: false };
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
  const connect = async () => { await core.fetch(new Request('https://fixture.invalid/api/realtime', { headers: { Upgrade: 'websocket' } })); return sockets.at(-1); };
  const say = (ws, body) => core.webSocketMessage(ws, JSON.stringify({ v: 1, ...body }));
  const push = key => core.fetch(new Request('https://world-realtime' + city.CITY_PUSH_PATH, { method: 'POST', body: JSON.stringify(roster(key)) }));
  const headlines = () => core.fetch(new Request('https://world-realtime' + rt.HEADLINE_FANOUT_PATH, { method: 'POST', body: JSON.stringify({ items: [{ kind: 'wire', headline: 'Tick', detail: 'New', location: null, occurredAt: iso }], at: 1_800_000_000 }) }));
  return { core, seen, connect, say, push, headlines };
}

test('flags: GRAY 140 stays at index 139 and city resync is behind that flag', () => {
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf(FLAG), 139);
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.length, 140);
  const entry = read('worker/entry.ts');
  assert.equal(entry.indexOf('controlCityTopic'), -1);
  assert.equal(entry.indexOf('otherControl'), -1);
  const world = read('lib/realtime-world.ts');
  const branch = world.slice(world.indexOf("msg.type === 'resync'"), world.indexOf("msg.type !== 'subscribe'"));
  assert.ok(branch.indexOf('++counters.topic') > 0);
  assert.equal(branch.indexOf('topic = 0'), -1, 'world resync still does not reset seq');
  assert.ok(branch.indexOf('deps.otherControl') > 0);
  assert.ok(branch.indexOf("fail('Unknown topic.')") > branch.indexOf('deps.otherControl'));
  const door = read('lib/world-realtime-do.ts');
  const topicHook = door.indexOf('const otherTopic = realtimeCityEnabled(this.env) && readCityLocation ?');
  const controlHook = door.indexOf('const otherControl = realtimeCityEnabled(this.env) && readCityLocation ?');
  assert.ok(topicHook > 0 && controlHook > topicHook);
  assert.ok(door.indexOf('sub.subscribed === false') > door.indexOf('async pushCity'));
  const src = read('lib/realtime-city.ts');
  const control = src.slice(src.indexOf('export async function controlCityTopic'), src.indexOf('export function pushCityRoster'));
  assert.ok(control.indexOf('c.hold.cities ??= {}') > control.indexOf("c.fail('Only your current city can be followed.', 'forbidden')"), 'the cities map is created only after auth');
  assert.ok(control.indexOf('sub ??') > control.indexOf('c.hold.cities ??='));
  assert.equal(control.indexOf('seq = 0'), -1, 'resync does not assign over a higher seq');
  assert.ok(control.indexOf('subscribed: false') > control.indexOf('sub ??'));
  assert.ok(control.indexOf("c.fail('Sign in required.', 'unauthorized')") > 0);
  assert.ok(src.indexOf("!== city.presenceKey) { c.fail(") < src.indexOf('export async function controlCityTopic'), 'the subscribe auth check stays the first copy');
});

test('flag off: city resync and unsubscribe are the existing Unknown topic error with no auth, read, roster, or cities entry', async () => {
  const off = rig({ on: false });
  const ws = await off.connect();
  const hello = ws.sent[0];
  for (const body of [{ type: 'resync', topic: 'city:forgehaven' }, { type: 'unsubscribe', topics: ['city:forgehaven'] }, { type: 'unsubscribe', topic: 'city:forgehaven' }]) {
    const from = ws.sent.length;
    await off.say(ws, body);
    const text = ws.sent[from];
    assert.equal(ws.sent.length, from + 1, JSON.stringify(body));
    assert.ok(text.indexOf('"reason":"bad_topic"') > 0);
    assert.equal(text.indexOf('"topic"'), -1);
    assert.deepEqual(JSON.parse(text).data, { error: 'Unknown topic.', reason: 'bad_topic' });
  }
  assert.deepEqual([off.seen, spy.reads, ws.att], [{ auth: 0, opens: 0, roster: [] }, 0, { conn: 4, topic: 0, lastActive: 1_800_000_000_000 }]);
  assert.equal(hello, ws.sent[0], 'flag off does not rewrite hello');
  assert.equal((await off.push('kindle:forgehaven')).status, 426, 'flag off: the push path is not taken');
});

test('resync continues seq; unauthorized, forbidden, and bad_topic; subscription and world state stay put', async () => {
  const on = rig();
  const ws = await on.connect(), otherSock = await on.connect();
  const quiet = { reads: spy.reads, opens: on.seen.opens, roster: on.seen.roster.length };
  for (const body of [{ type: 'resync' }, { type: 'resync', topics: ['city:forgehaven'] }, { type: 'resync', topic: '' }, { type: 'resync', topic: 'nope' }]) await on.say(ws, body);
  assert.deepEqual({ reads: spy.reads, opens: on.seen.opens, roster: on.seen.roster.length }, quiet, 'a bad resync does not read or open the roster');
  await on.say(ws, { type: 'resync', topic: 'city:atlantis' });
  assert.deepEqual([spy.reads, on.seen.roster.length, on.seen.opens], [quiet.reads, quiet.roster, quiet.opens + 1], 'an unknown slug resolves without a SQL read or a roster call');
  assert.deepEqual(ws.frames.filter(frame => frame.type === 'error').map(frame => [frame.data.error, frame.data.reason, 'topic' in frame]), [
    ['A topic is required.', 'bad_topic', false], ['A topic is required.', 'bad_topic', false], ['Unknown topic.', 'bad_topic', false], ['Unknown topic.', 'bad_topic', false], ['Unknown topic.', 'bad_topic', false],
  ]);
  for (const text of ws.sent.slice(1)) { assert.ok(text.indexOf('"reason":"bad_topic"') > 0); assert.equal(text.indexOf('"topic"'), -1); }
  assert.equal(ws.att.cities, undefined);
  assert.equal(ws.att.topic, 0);

  const out = rig({ userId: null }), anon = await out.connect();
  spy = { reads: 0, writes: [] };
  await out.say(anon, { type: 'resync', topic: 'city:forgehaven' });
  assert.deepEqual([anon.frames.at(-1).data, spy.reads, out.seen.roster], [{ error: 'Sign in required.', reason: 'unauthorized' }, 0, []]);
  assert.equal(anon.frames.at(-1).topic, undefined);
  assert.equal(anon.att.cities, undefined, 'unauthorized resync does not create a subscription');

  await on.say(ws, { type: 'resync', topic: `city:${other}` });
  assert.deepEqual([ws.frames.at(-1).data.reason, ws.frames.at(-1).data.error, 'topic' in ws.frames.at(-1), on.seen.roster.length], ['forbidden', 'Only your current city can be followed.', false, 0]);
  assert.equal(ws.att.cities, undefined, 'forbidden resync does not create a subscription');

  const worldBefore = { topic: ws.att.topic, subscribed: ws.att.subscribed, conn: ws.att.conn };
  const fromFirst = ws.sent.length;
  await on.say(ws, { type: 'resync', topic: 'city:forgehaven' });
  const first = ws.frames[fromFirst];
  assert.deepEqual([first.type, first.topic, first.seq, first.data], ['city.presence', 'city:forgehaven', 1, presence]);
  assert.equal(ws.att.cities['kindle:forgehaven'].subscribed, false, 'resync does not join live pushes');
  assert.deepEqual({ topic: ws.att.topic, subscribed: ws.att.subscribed }, { topic: worldBefore.topic, subscribed: worldBefore.subscribed }, 'city resync leaves world counters alone');
  const held = ws.sent.length;
  await on.push('kindle:forgehaven');
  assert.equal(ws.sent.length, held, 'a resync-only city is not live');
  await on.say(ws, { type: 'resync', topic: 'city:forgehaven' });
  assert.deepEqual([ws.frames.at(-1).type, ws.frames.at(-1).seq, ws.att.cities['kindle:forgehaven'].subscribed], ['city.presence', 2, false]);
  assert.notEqual(ws.frames.at(-1).seq, 1, 'a second resync continues upward');

  await on.say(ws, { type: 'subscribe', topics: ['world', 'city:forgehaven'] });
  await on.say(otherSock, { type: 'subscribe', topics: ['city:forgehaven'] });
  assert.equal(ws.frames.at(-1).seq, 1, 'subscribe restarts the city seq at 1');
  assert.equal('subscribed' in ws.att.cities['kindle:forgehaven'], false, 'subscribe is live by a missing field');
  assert.equal('subscribed' in ws.att, false, 'world subscribe stays live');
  const liveSeq = ws.att.cities['kindle:forgehaven'].seq;
  const worldTopic = ws.att.topic;
  const fromLive = ws.sent.length;
  await on.say(ws, { type: 'resync', topic: 'city:forgehaven' });
  assert.equal(ws.frames.slice(fromLive).length, 1, 'resync re-sends the city snapshot only');
  assert.deepEqual([ws.frames.at(-1).type, ws.frames.at(-1).topic, ws.frames.at(-1).seq, ws.frames.at(-1).data], ['city.presence', 'city:forgehaven', liveSeq + 1, presence]);
  assert.notEqual(ws.frames.at(-1).seq, 1);
  assert.equal('subscribed' in ws.att.cities['kindle:forgehaven'], false, 'resync of a live city leaves it live');
  assert.equal(ws.att.topic, worldTopic, 'city resync does not move the world seq');
  assert.equal(otherSock.frames.at(-1).topic, 'city:forgehaven');
  assert.equal(otherSock.frames.at(-1).seq, 1, 'resync is per socket');
  const after = ws.att.cities['kindle:forgehaven'].seq;
  await on.push('kindle:forgehaven');
  assert.deepEqual([ws.frames.at(-1).seq, otherSock.frames.at(-1).seq], [after + 1, 2], 'a live city still receives pushes after resync');
});

test('unsubscribe stops city pushes with no frame; re-subscribe restarts at seq 1; world state is untouched', async () => {
  const on = rig();
  const ws = await on.connect(), otherSock = await on.connect();
  await on.say(ws, { type: 'subscribe', topics: ['world', 'city:forgehaven'] });
  await on.say(otherSock, { type: 'subscribe', topics: ['world', 'city:forgehaven'] });
  await on.push('kindle:forgehaven');
  assert.equal(ws.frames.at(-1).seq, 2);
  const worldTopic = ws.att.topic, citySeq = ws.att.cities['kindle:forgehaven'].seq;
  const kept = structuredClone(ws.att.cities);
  const badFrom = ws.sent.length, reads = spy.reads, roster = on.seen.roster.length;
  for (const body of [{ type: 'unsubscribe' }, { type: 'unsubscribe', topics: [] }, { type: 'unsubscribe', topics: ['city:atlantis'] }, { type: 'unsubscribe', topic: 'nope' }]) await on.say(ws, body);
  assert.deepEqual(ws.frames.slice(badFrom).map(frame => [frame.data.error, frame.data.reason, 'topic' in frame]), [
    ['A topic is required.', 'bad_topic', false], ['A topic is required.', 'bad_topic', false], ['Unknown topic.', 'bad_topic', false], ['Unknown topic.', 'bad_topic', false],
  ]);
  for (const text of ws.sent.slice(badFrom)) { assert.ok(text.indexOf('"reason":"bad_topic"') > 0); assert.equal(text.indexOf('"topic"'), -1); }
  assert.deepEqual([ws.att.topic, ws.att.cities, spy.reads, on.seen.roster.length], [worldTopic, kept, reads, roster], 'a bad unsubscribe does not drop the city or read');
  await on.push('kindle:forgehaven');
  assert.equal(ws.frames.at(-1).seq, citySeq + 1, 'still subscribed after a bad topic');

  const seq = ws.att.cities['kindle:forgehaven'].seq, quietLen = ws.sent.length, otherLen = otherSock.sent.length, topic = ws.att.topic;
  await on.say(ws, { type: 'unsubscribe', topics: ['city:forgehaven'] });
  assert.equal(ws.sent.length, quietLen, 'unsubscribe sends no frame');
  assert.equal(ws.att.cities['kindle:forgehaven'].subscribed, false);
  assert.equal(ws.att.cities['kindle:forgehaven'].seq, seq, 'unsubscribe keeps the city seq');
  assert.deepEqual({ topic: ws.att.topic, subscribed: ws.att.subscribed }, { topic, subscribed: undefined }, 'city unsubscribe leaves world state');
  await on.push('kindle:forgehaven');
  assert.deepEqual([ws.sent.length, otherSock.sent.length, otherSock.frames.at(-1).seq], [quietLen, otherLen + 1, otherSock.att.cities['kindle:forgehaven'].seq], 'the other socket still gets the push');
  assert.equal(ws.att.cities['kindle:forgehaven'].seq, seq, 'a skipped push does not spend seq');
  const headFrom = ws.sent.length, headTopic = ws.att.topic;
  await on.headlines();
  assert.equal(ws.frames.at(-1).type, 'world.headline', 'world fan-out still reaches this socket');
  assert.equal(ws.att.topic, headTopic + 1);
  assert.equal(ws.att.cities['kindle:forgehaven'].subscribed, false, 'a headline push does not resubscribe the city');
  assert.equal(ws.att.cities['kindle:forgehaven'].seq, seq);

  const unsubTopic = ws.att.topic, unsubLen = ws.sent.length;
  await on.say(ws, { type: 'resync', topic: 'city:forgehaven' });
  assert.deepEqual([ws.frames.at(-1).type, ws.frames.at(-1).seq, ws.att.cities['kindle:forgehaven'].subscribed, ws.att.topic], ['city.presence', seq + 1, false, unsubTopic]);
  assert.notEqual(ws.frames.at(-1).seq, 1, 'resync after unsubscribe still continues upward');
  const stayed = ws.sent.length;
  await on.push('kindle:forgehaven');
  assert.equal(ws.sent.length, stayed, 'resync does not rejoin city pushes');
  assert.equal(ws.sent.length, unsubLen + 1);

  await on.say(ws, { type: 'unsubscribe', topic: 'city:forgehaven' });
  assert.equal(ws.sent.length, stayed, 'a single topic field unsubscribes with no frame');
  assert.equal(ws.att.cities['kindle:forgehaven'].seq, seq + 1);
  const mixFrom = ws.sent.length, mixSeq = ws.att.cities['kindle:forgehaven'].seq, mixTopic = ws.att.topic;
  await on.say(ws, { type: 'unsubscribe', topics: ['nope', 'city:forgehaven'] });
  assert.deepEqual(ws.frames.slice(mixFrom).map(frame => [frame.type, frame.data.error]), [['error', 'Unknown topic.']]);
  assert.equal(ws.att.cities['kindle:forgehaven'].subscribed, false);
  assert.equal(ws.att.cities['kindle:forgehaven'].seq, mixSeq, 'the bad topic does not rewind seq; the city in the same list still unsubscribes');
  assert.equal(ws.att.topic, mixTopic);

  const restart = ws.sent.length;
  await on.say(ws, { type: 'subscribe', topic: 'city:forgehaven' });
  assert.deepEqual([ws.frames.at(-1).type, ws.frames.at(-1).topic, ws.frames.at(-1).seq, ws.frames.at(-1).data], ['city.presence', 'city:forgehaven', 1, presence]);
  assert.equal(ws.frames.slice(restart).length, 1);
  assert.equal('subscribed' in ws.att.cities['kindle:forgehaven'], false);
  assert.equal(ws.att.topic, mixTopic, 're-subscribe of the city does not restart world');
  const resumed = ws.att.cities['kindle:forgehaven'].seq;
  await on.push('kindle:forgehaven');
  assert.equal(ws.frames.at(-1).seq, resumed + 1, 're-subscribe receives live city pushes again');

  const worldSeq = ws.att.topic, cityState = structuredClone(ws.att.cities), worldLen = ws.sent.length;
  await on.say(ws, { type: 'unsubscribe', topics: ['world'] });
  assert.equal(ws.sent.length, worldLen, 'world unsubscribe sends no frame');
  assert.equal(ws.att.subscribed, false);
  assert.deepEqual(ws.att.cities, cityState, 'world unsubscribe keeps the city subscription');
  assert.equal(ws.att.topic, worldSeq);
  await on.push('kindle:forgehaven');
  assert.equal(ws.frames.at(-1).topic, 'city:forgehaven', 'city pushes survive a world unsubscribe');
  const keptCity = structuredClone(ws.att.cities['kindle:forgehaven']);
  const dropped = ws.sent.length;
  await on.headlines();
  assert.equal(ws.sent.length, dropped, 'world fan-out stops');
  assert.equal(otherSock.frames.at(-1).type, 'world.headline', 'the other socket is still on world');
  await on.say(ws, { type: 'unsubscribe', topics: [`city:${other}`] });
  assert.equal(ws.sent.length, dropped, 'a known city with no entry unsubscribes with no frame and no new entry');
  assert.equal(ws.att.cities[`kindle:${other}`], undefined);
  assert.deepEqual(ws.att.cities['kindle:forgehaven'], keptCity);
});

test('mutants: dropping the city-control flag gate is caught', () => {
  const tree = mutantTree();
  try {
    const restore = tree.mutate('lib/world-realtime-do.ts',
      'const otherControl = realtimeCityEnabled(this.env) && readCityLocation ?',
      'const otherControl = readCityLocation ?');
    try { assert.notEqual(tree.run(['tests/realtime-city-resync-1727.test.mjs'], 'flag off:').status, 0, 'flag-gate mutant survived'); }
    finally { restore(); }
  } finally { tree.close(); }
});
