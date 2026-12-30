/** #1727: §8.1 GRAY 136 HTTP error.json and realtime resync/unsubscribe schemas. Live handlers only. No flag, no runtime change.
 *  Checker is the same JSON Schema subset as tests/protocol-schemas-v1-1727.test.mjs. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';

const read = file => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));
const errorOn = read('protocol/schemas/v1/http/error.json');
const errorOff = read('protocol/schemas/v1/http/error-envelope.json');
const resync = read('protocol/schemas/v1/realtime/resync.json');
const unsubscribe = read('protocol/schemas/v1/unsubscribe.json');
const worldSnap = read('protocol/schemas/v1/world.snapshot.json');
const cityPresence = read('protocol/schemas/v1/city.presence.json');
const rtError = read('protocol/schemas/v1/error.json');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const iso = '2026-12-16T00:00:00.000Z';

const typeOk = (type, value) => {
  if (type === 'object') return value !== null && typeof value === 'object' && !Array.isArray(value);
  if (type === 'array') return Array.isArray(value);
  if (type === 'integer') return typeof value === 'number' && Number.isInteger(value);
  if (type === 'number') return typeof value === 'number' && Number.isFinite(value);
  if (type === 'null') return value === null;
  return typeof value === type;
};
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
const ok = (schema, value) => { const found = problems(schema, value); assert.deepEqual(found, [], `${found.join('; ')} ${JSON.stringify(value).slice(0, 280)}`); };

test('error.json, resync.json and unsubscribe.json pin required lists and types', () => {
  for (const schema of [errorOn, resync, unsubscribe]) assert.equal(schema.$schema, 'https://json-schema.org/draft/2020-12/schema');
  assert.equal(errorOn.additionalProperties, true, 'GRAY 136 keeps route-specific error keys');
  for (const schema of [resync, unsubscribe]) assert.equal(schema.additionalProperties, false);
  assert.deepEqual(errorOn.required, ['error', 'code', 'requestId']);
  assert.deepEqual(errorOff.required, ['error']);
  assert.equal(errorOn.properties.error.type, 'string');
  assert.equal(errorOn.properties.code.type, 'string');
  assert.equal(errorOn.properties.code.pattern, '^[a-z][a-z0-9_]*\\.[a-z][a-z0-9_]*$');
  assert.equal(errorOn.properties.requestId.type, 'string');
  assert.equal(errorOn.properties.retryAfter.type, 'integer');
  assert.equal(errorOn.properties.retryAfter.minimum, 0);
  assert.equal(errorOn.properties.details.type, 'object');
  assert.equal(errorOn.properties.min.minimum, 1);
  assert.ok(problems(errorOn, { code: 'world.not_found', requestId: 'r' }).some(e => e.includes('error')));
  assert.ok(problems(errorOn, { error: 'Not found.', requestId: 'r' }).some(e => e.includes('code')));
  assert.ok(problems(errorOn, { error: 'Not found.', code: 'world.not_found' }).some(e => e.includes('requestId')));
  assert.ok(problems(errorOn, { error: 'Not found.', code: 'world.not_found', requestId: 1 }).some(e => e.includes('requestId')));
  assert.deepEqual(problems(errorOn, { error: 'Sign in required.', code: 'test_faucet.unauthorized', requestId: 'r', test: true, label: 'Test faucet, preview only' }), []);
  assert.ok(problems(errorOn, { error: 'Not found.', reason: 'not_found' }).some(e => e.includes('code')));
  assert.deepEqual(problems(errorOff, { error: 'Not found.', reason: 'not_found' }), []);
  assert.deepEqual(resync.required, ['v', 'type', 'topic']);
  assert.equal(resync.properties.type.const, 'resync');
  assert.equal(resync.properties.topic.pattern, '^(world|city:[a-z0-9-]{1,64}|nation:(kindle|korund|aurelle|fulmara|meridian|confluence|ilmar|hoarvale|veldwood|varkand))$');
  assert.deepEqual(problems(resync, { v: 1, type: 'resync', topic: 'nation:kindle' }), []);
  assert.ok(problems(resync, { v: 1, type: 'resync', topic: 'nation:KINDLE' }).length > 0);
  assert.ok(problems(resync, { v: 1, type: 'resync', topic: 'nation:atlantis' }).length > 0);
  assert.ok(problems(resync, { v: 1, type: 'resync', topics: ['world'] }).length > 0);
  assert.ok(problems(resync, { type: 'resync', topic: 'world' }).includes('$.v required'));
  assert.ok(problems(resync, { v: 1, type: 'resync', topic: 'world', extra: 1 }).includes('$.extra unexpected'));
  assert.deepEqual(unsubscribe.required, ['v', 'type', 'topics']);
  assert.equal(unsubscribe.properties.type.const, 'unsubscribe');
  assert.equal(unsubscribe.properties.topics.minItems, 1);
  assert.equal(unsubscribe.properties.topics.items.pattern, resync.properties.topic.pattern);
  assert.deepEqual(problems(unsubscribe, { v: 1, type: 'unsubscribe', topics: ['nation:kindle'] }), []);
  assert.ok(problems(unsubscribe, { v: 1, type: 'unsubscribe', topics: ['nation:KINDLE'] }).length > 0);
  assert.ok(problems(unsubscribe, { v: 1, type: 'unsubscribe', topics: ['nation:atlantis'] }).length > 0);
  assert.ok(problems(unsubscribe, { v: 1, type: 'unsubscribe', topic: 'world' }).length > 0);
  assert.ok(problems(unsubscribe, { v: 1, type: 'unsubscribe', topics: ['world'], extra: 1 }).includes('$.extra unexpected'));
});

class FakeWs {
  sent = []; att = null;
  send(data) { this.sent.push(String(data)); }
  close() {}
  serializeAttachment(value) { this.att = structuredClone(value); }
  deserializeAttachment() { return structuredClone(this.att); }
  get frames() { return this.sent.map(text => JSON.parse(text)); }
}

for (const backend of ['sqlite', 'postgres']) test(`${backend}: live GRAY 136 errors match error.json; resync and unsubscribe match the realtime schemas`, async t => {
  const r = await localRuntime({ backend });
  t.after(() => r.close());
  const [snap, header, httpErr, world, door, location] = await Promise.all([
    'app/api/world/snapshot/route.ts', 'lib/protocol-header.ts', 'lib/http-error-envelope.ts',
    'lib/realtime-world.ts', 'lib/world-realtime-do.ts', 'lib/city-location.ts',
  ].map(f => r.importModule(f)));

  r.setFixtureEnv('HARIMU_WORLD_SNAPSHOT_ENABLED', 'false');
  const missing = await snap.GET();
  assert.equal(missing.status, 404);
  const offBody = await missing.clone().json();
  ok(errorOff, offBody);
  assert.ok(problems(errorOn, offBody).some(e => e.includes('code')), 'flag-off 404 is not the GRAY 136 body');
  const wrapped = await httpErr.applyHttpErrorEnvelope({ HARIMU_HTTP_ERROR_ENVELOPE_ENABLED: 'true' }, new Request('https://fixture.invalid/api/world/snapshot'), missing);
  const onBody = await wrapped.json();
  ok(errorOn, onBody);
  ok(errorOff, onBody);
  assert.equal(onBody.error, 'Not found.');
  assert.equal(onBody.reason, 'not_found');
  assert.equal(onBody.code, 'world.not_found');
  assert.equal(onBody.requestId, wrapped.headers.get('X-Request-Id'));
  assert.match(onBody.requestId, UUID);
  assert.equal('retryAfter' in onBody, false);

  const refused = header.protocolRefusal(new Request('https://fixture.invalid/api/world', { headers: { 'Harimu-Protocol': '9' } }));
  const refusedOn = await (await httpErr.applyHttpErrorEnvelope({ HARIMU_HTTP_ERROR_ENVELOPE_ENABLED: 'true' }, new Request('https://fixture.invalid/api/world'), refused)).json();
  ok(errorOn, refusedOn);
  assert.deepEqual([refusedOn.error, refusedOn.reason, refusedOn.min, refusedOn.max, refusedOn.code], ['Unsupported Harimu-Protocol version.', 'protocol_unsupported', 1, 1, 'world.protocol_unsupported']);

  r.setFixtureEnv('HARIMU_ACCOUNT_EXPORT_ENABLED', 'true');
  const route = await r.importModule('app/api/account/export/route.ts');
  const { identify } = await r.importModule('lib/auth.ts');
  const user = `schema-err-${backend}`;
  const call = async who => {
    const request = new Request('https://fixture.invalid/api/account/export');
    if (who) identify(request, who);
    return { request, response: await route.GET(request) };
  };
  const signedOut = await call(null);
  assert.equal(signedOut.response.status, 401);
  const on401 = await (await httpErr.applyHttpErrorEnvelope({ HARIMU_HTTP_ERROR_ENVELOPE_ENABLED: 'true' }, signedOut.request, signedOut.response.clone())).json();
  ok(errorOn, on401);
  assert.equal(on401.error, 'Sign in required.');
  assert.equal(on401.code, 'account.unauthorized');
  assert.equal('retryAfter' in on401, false);
  assert.equal((await call(user)).response.status, 200);
  r.setNow(r.now + 60_000);
  const limited = await call(user);
  assert.equal(limited.response.status, 429);
  const on429Res = await httpErr.applyHttpErrorEnvelope({ HARIMU_HTTP_ERROR_ENVELOPE_ENABLED: 'true' }, limited.request, limited.response.clone());
  const on429 = await on429Res.json();
  ok(errorOn, on429);
  assert.equal(on429.code, 'account.rate_limited');
  assert.equal(on429.retryAfter, 540);
  assert.equal(on429.retryAfter, Number(on429Res.headers.get('Retry-After')));

  const faucet = await r.importModule('app/api/test-faucet/route.ts');
  const faucetReq = new Request('https://fixture.invalid/api/test-faucet');
  const faucetRes = await faucet.GET(faucetReq);
  assert.equal(faucetRes.status, 401);
  const faucetOn = await (await httpErr.applyHttpErrorEnvelope({ HARIMU_HTTP_ERROR_ENVELOPE_ENABLED: 'true' }, faucetReq, faucetRes)).json();
  ok(errorOn, faucetOn);
  assert.equal(faucetOn.error, 'Sign in required.');
  assert.equal(faucetOn.test, true);
  assert.equal(faucetOn.label, 'Test faucet, preview only');
  assert.equal(faucetOn.code, 'test_faucet.unauthorized');
  assert.equal(typeof faucetOn.requestId, 'string');

  const now = Math.floor(r.now / 1000);
  const sent = [];
  const session = world.attachRealtimeWorld({ accept() {}, send(data) { sent.push(JSON.parse(data)); } }, { env: {}, db: r.db, now });
  const clientResync = { v: 1, type: 'resync', topic: 'world' };
  ok(resync, clientResync);
  await session.onMessage(JSON.stringify(clientResync));
  ok(worldSnap, sent.at(-1));
  assert.deepEqual([sent.at(-1).type, sent.at(-1).topic, sent.at(-1).seq], ['world.snapshot', 'world', 1]);
  const held = sent.length;
  const clientUnsub = { v: 1, type: 'unsubscribe', topics: ['world'] };
  ok(unsubscribe, clientUnsub);
  await session.onMessage(JSON.stringify(clientUnsub));
  assert.equal(sent.length, held, 'world unsubscribe sends no frame');
  await session.onMessage(JSON.stringify({ v: 1, type: 'resync', topics: ['world'] }));
  ok(rtError, sent.at(-1));
  assert.deepEqual(sent.at(-1).data, { error: 'A topic is required.', reason: 'bad_topic' });
  assert.equal('topic' in sent.at(-1), false);
  const loose = { type: 'resync', topic: 'world' };
  assert.ok(problems(resync, loose).length > 0);
  await session.onMessage(JSON.stringify(loose));
  ok(worldSnap, sent.at(-1));
  assert.equal(sent.at(-1).seq, 2, 'resync continues seq and the parser still accepts a missing v');

  const USER = `schema-city-${backend}`;
  await r.db.prepare("INSERT INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at) VALUES (?,'kindle','Schema city',18,0,'Good standing',?,?)").bind(USER, iso, iso).run();
  globalThis.WebSocketPair = class { constructor() { this[0] = {}; this[1] = new FakeWs(); } };
  const sockets = [];
  const state = { acceptWebSocket: ws => sockets.push(ws), getWebSockets: () => sockets, setWebSocketAutoResponse() {}, getWebSocketAutoResponseTimestamp: () => null, storage: { getAlarm: async () => 1, setAlarm: async () => {} } };
  const CITY_PRESENCE = { idFromName: name => name, get: id => ({ fetch: async () => Response.json({ type: 'presence', cityKey: id, count: 1, members: [{ name: 'Ash', nationId: 'kindle' }], truncated: false }) }) };
  const core = new door.WorldRealtimeCore(state, { HARIMU_REALTIME_CITY_ENABLED: 'true', CITY_PRESENCE }, {
    getDatabase: async () => r.db, nowMs: () => 1_800_000_000_000, authenticatedUserId: async () => USER, readCityLocation: location.readCityLocation,
  });
  await core.fetch(new Request('https://fixture.invalid/api/realtime', { headers: { Upgrade: 'websocket', Origin: 'https://fixture.invalid' } }));
  const ws = sockets.at(-1);
  const cityResync = { v: 1, type: 'resync', topic: 'city:forgehaven' };
  ok(resync, cityResync);
  await core.webSocketMessage(ws, JSON.stringify(cityResync));
  ok(cityPresence, ws.frames.at(-1));
  assert.deepEqual([ws.frames.at(-1).type, ws.frames.at(-1).topic, ws.frames.at(-1).seq], ['city.presence', 'city:forgehaven', 1]);
  const cityHeld = ws.sent.length;
  const cityUnsub = { v: 1, type: 'unsubscribe', topics: ['city:forgehaven'] };
  ok(unsubscribe, cityUnsub);
  await core.webSocketMessage(ws, JSON.stringify(cityUnsub));
  assert.equal(ws.sent.length, cityHeld, 'city unsubscribe sends no frame');
  await core.webSocketMessage(ws, JSON.stringify({ v: 1, type: 'resync', topic: 'city:forgehaven' }));
  ok(cityPresence, ws.frames.at(-1));
  assert.equal(ws.frames.at(-1).seq, 2);
  await core.webSocketMessage(ws, JSON.stringify({ v: 1, type: 'unsubscribe', topic: 'city:forgehaven' }));
  assert.ok(problems(unsubscribe, { v: 1, type: 'unsubscribe', topic: 'city:forgehaven' }).length > 0);
  assert.equal(ws.frames.at(-1).type, 'city.presence', 'singular topic unsubscribe is accepted and still sends no frame');
  await core.webSocketMessage(ws, JSON.stringify({ v: 1, type: 'resync' }));
  ok(rtError, ws.frames.at(-1));
  assert.deepEqual(ws.frames.at(-1).data, { error: 'A topic is required.', reason: 'bad_topic' });

  const nationSockets = [];
  const nationState = { acceptWebSocket: sock => nationSockets.push(sock), getWebSockets: () => nationSockets, setWebSocketAutoResponse() {}, getWebSocketAutoResponseTimestamp: () => null, storage: { getAlarm: async () => 1, setAlarm: async () => {} } };
  const nationCore = new door.WorldRealtimeCore(nationState, { HARIMU_REALTIME_NATION_ENABLED: 'true' }, { getDatabase: async () => r.db, nowMs: () => 1_800_000_000_000 });
  await nationCore.fetch(new Request('https://fixture.invalid/api/realtime', { headers: { Upgrade: 'websocket', Origin: 'https://fixture.invalid' } }));
  const nationWs = nationSockets.at(-1);
  const nationResync = { v: 1, type: 'resync', topic: 'nation:kindle' };
  ok(resync, nationResync);
  await nationCore.webSocketMessage(nationWs, JSON.stringify(nationResync));
  assert.deepEqual([nationWs.frames.at(-1).type, nationWs.frames.at(-1).topic, nationWs.frames.at(-1).seq], ['nation.snapshot', 'nation:kindle', 1]);
  assert.deepEqual(Object.keys(nationWs.frames.at(-1).data).sort(), ['asOf', 'gameDay', 'nation', 'treaties', 'wars']);
  const nationHeld = nationWs.sent.length;
  const nationUnsub = { v: 1, type: 'unsubscribe', topics: ['nation:kindle'] };
  ok(unsubscribe, nationUnsub);
  await nationCore.webSocketMessage(nationWs, JSON.stringify(nationUnsub));
  assert.equal(nationWs.sent.length, nationHeld, 'nation unsubscribe sends no frame');
  await nationCore.webSocketMessage(nationWs, JSON.stringify(nationResync));
  assert.deepEqual([nationWs.frames.at(-1).type, nationWs.frames.at(-1).seq], ['nation.snapshot', 2]);
  await nationCore.webSocketMessage(nationWs, JSON.stringify({ v: 1, type: 'resync', topic: 'nation:KINDLE' }));
  ok(rtError, nationWs.frames.at(-1));
  assert.deepEqual(nationWs.frames.at(-1).data, { error: 'Unknown topic.', reason: 'bad_topic' });
});
