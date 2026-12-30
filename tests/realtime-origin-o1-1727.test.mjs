/** #1727 O1: /api/realtime binds a user only under the same Origin rule as /api/presence/ws, including A2.
 *  A refused Origin still opens an anonymous socket, and the public world and nation topics keep working. */
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';

const USER = 'user_origin_1727', BASE = 'https://fixture.invalid', EVIL = 'https://evil.invalid';
const A2 = 'HARIMU_BEARER_ORIGIN_BYPASS_ENABLED', BEARER = { Authorization: 'Bearer tok_fixture' };
const r = await localRuntime({ backend: 'sqlite' });
after(() => r.close());
const [mod, rt, location, presence, bypass] = await Promise.all(['lib/world-realtime-do.ts', 'lib/realtime-world.ts', 'lib/city-location.ts', 'lib/city-presence.ts', 'lib/origin-bypass.ts'].map(f => r.importModule(f)));
const iso = '2026-12-16T00:00:00.000Z';
await r.db.prepare("INSERT INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at) VALUES (?,'kindle','Origin 1727',18,0,'Good standing',?,?)").bind(USER, iso, iso).run();

class FakeWs {
  sent = []; att = null;
  send(data) { this.sent.push(String(data)); }
  close() {}
  serializeAttachment(value) { this.att = structuredClone(value); }
  deserializeAttachment() { return structuredClone(this.att); }
  get frames() { return this.sent.map(text => JSON.parse(text)); }
}
globalThis.WebSocketPair = class { constructor() { this[0] = {}; this[1] = new FakeWs(); } };

async function open(headers = {}, { a2 = true, user = USER, city = true } = {}) {
  const env = { HARIMU_REALTIME_WORLD_ENABLED: 'true', HARIMU_REALTIME_NATION_ENABLED: 'true',
    ...(city ? { HARIMU_REALTIME_CITY_ENABLED: 'true' } : {}),
    ...(a2 === null ? {} : { HARIMU_GRAY_PACK_2: JSON.stringify({ [A2]: a2 ? 'true' : 'false' }) }) };
  const CITY_PRESENCE = { idFromName: name => name, get: id => ({ fetch: async () => Response.json({ type: 'presence', cityKey: id, count: 1, members: [], truncated: false }) }) };
  env.CITY_PRESENCE = CITY_PRESENCE;
  const sockets = [];
  let auth = 0;
  const state = { acceptWebSocket: ws => sockets.push(ws), getWebSockets: () => sockets, setWebSocketAutoResponse() {}, getWebSocketAutoResponseTimestamp: () => null,
    storage: { getAlarm: async () => 1, setAlarm: async () => {} } };
  const core = new mod.WorldRealtimeCore(state, env, { getDatabase: async () => r.db, nowMs: () => 1_800_000_000_000,
    authenticatedUserId: async () => { auth++; return user; }, readCityLocation: location.readCityLocation });
  env.WORLD_REALTIME = { idFromName: name => name, get: () => ({ fetch: request => core.fetch(request) }) };
  const res = await rt.realtimeUpgrade(new Request(BASE + '/api/realtime?userId=' + USER, { headers: { Upgrade: 'websocket', ...headers } }), env);
  assert.equal(sockets.length, 1, 'the upgrade opens a socket');
  assert.ok(res.status === 101 || res.status < 400, String(res.status));
  const ws = sockets[0];
  await core.webSocketMessage(ws, JSON.stringify({ v: 1, type: 'subscribe', topics: ['world', 'nation:kindle', 'city:forgehaven'], userId: USER }));
  await core.webSocketMessage(ws, JSON.stringify({ v: 1, type: 'resync', topic: 'city:forgehaven' }));
  return { ws, auth, env };
}

function check(got, accepted, label) {
  const frames = got.ws.frames;
  assert.equal(got.auth, accepted ? 1 : 0, label + ': verifier calls');
  assert.equal(got.ws.att.userId, accepted ? USER : null, label + ': bound user');
  assert.ok(frames.some(f => f.type === 'world.snapshot'), label + ': world works');
  assert.ok(frames.some(f => f.type === 'nation.snapshot'), label + ': nation works');
  assert.deepEqual(frames.slice(-2).map(f => f.type === 'error' ? f.data.reason : f.type),
    accepted ? ['city.presence', 'city.presence'] : ['unauthorized', 'unauthorized'], label + ': city subscribe and resync');
}

test('same Origin binds the user, with or without a session cookie', async () => {
  check(await open({ Origin: BASE }), true, 'same origin');
  check(await open({ Origin: BASE, Cookie: '__session=fixture' }), true, 'same origin cookie');
});

test('cross-origin, missing, empty, malformed and null Origins open a signed-out socket without calling the verifier', async () => {
  const cases = [{ Origin: EVIL }, { Origin: 'https://fixture.invalid:8443' }, {}, { Origin: '' },
    { Origin: 'not a url' }, { Origin: 'http://[' }, { Origin: 'null' }];
  for (const headers of cases) check(await open({ ...headers, Cookie: '__session=fixture' }), false, JSON.stringify(headers));
});

test('A2: Bearer without a session cookie binds the user when the flag is on', async () => {
  for (const origin of [{}, { Origin: EVIL }]) {
    check(await open({ ...BEARER, ...origin }), true, 'bearer ' + JSON.stringify(origin));
    check(await open({ ...BEARER, ...origin, Cookie: 'other=fixture' }), true, 'bearer with unrelated cookie');
  }
});

test('A2 refused: session cookies, flag off or unset, and invalid Authorization leave the socket signed out', async () => {
  for (const origin of [{}, { Origin: EVIL }]) {
    for (const cookie of ['__session=fixture', '__session_abc=fixture', '__Secure-__session=fixture', '__Secure-__session_abc=fixture'])
      check(await open({ ...BEARER, ...origin, Cookie: cookie }), false, cookie);
    check(await open({ ...BEARER, ...origin }, { a2: false }), false, 'A2 off');
    check(await open({ ...BEARER, ...origin }, { a2: null }), false, 'A2 unset');
    check(await open({ ...origin, Authorization: 'Bearer' }), false, 'empty bearer');
    check(await open({ ...origin, Authorization: 'Basic fixture' }), false, 'basic');
  }
});

test('the Durable Object bindings decide A2, independently of Worker globals', async () => {
  try {
    bypass.setOriginBypassBindings(undefined);
    check(await open(BEARER), true, 'DO bindings on, no Worker globals');
    bypass.setOriginBypassBindings({ [A2]: 'true' });
    check(await open(BEARER, { a2: false }), false, 'DO bindings off, Worker globals on');
  } finally { bypass.setOriginBypassBindings(undefined); }
});

test('client-supplied identity headers do not bind a user; city flag off still adds no user field', async () => {
  const forged = { 'X-Harimu-Presence-User': USER, 'X-Harimu-User': USER, 'X-User-Id': USER, userId: USER };
  check(await open({ ...forged, Origin: EVIL }), false, 'forged, refused origin');
  const allowed = await open({ ...forged, Origin: BASE }, { user: null });
  assert.equal(allowed.auth, 1);
  assert.equal(allowed.ws.att.userId, null);
  const off = await open({ Origin: BASE }, { city: false });
  assert.equal(off.auth, 0);
  assert.equal(Object.hasOwn(off.ws.att, 'userId'), false);
});

test('/api/presence/ws keeps refusing cross-origin and missing Origins and accepting the same Origin and A2', async () => {
  let auth = 0;
  const env = { HARIMU_REALTIME_PRESENCE: 'true', [A2]: 'true', CITY_PRESENCE: { idFromName: n => n, get: () => ({ fetch: async () => new Response('ok') }) } };
  const deps = { authenticatedUserId: async () => { auth++; return USER; }, getDatabase: async () => r.db, readCityLocation: location.readCityLocation };
  const call = headers => presence.presenceUpgrade(new Request(BASE + '/api/presence/ws', { headers: { Upgrade: 'websocket', ...headers } }), env, deps);
  assert.equal((await call({ Origin: EVIL })).status, 403);
  assert.equal((await call({})).status, 403);
  assert.equal((await call({ ...BEARER, Cookie: '__session=fixture' })).status, 403);
  assert.equal(auth, 0);
  assert.equal((await call({ Origin: BASE })).status, 200);
  assert.equal((await call(BEARER)).status, 200);
  assert.equal(auth, 2);
});
