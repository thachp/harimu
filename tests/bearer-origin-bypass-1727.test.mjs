/** #1727 A2 (spec §5.3 item 2): HARIMU_BEARER_ORIGIN_BYPASS_ENABLED (GRAY 141, dense index 140) skips the same-origin checks only for
 *  Authorization: Bearer <non-empty token> with no Harimu session cookie. Both sides of each pair on POST /api/citizen/heartbeat (a repeatable
 *  command route), isSameOriginCommand, /api/presence/ws and /api/realtime, with a SQL spy. Auth is never skipped. */
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { FLAG_PACKS } from '../lib/flag-pack.mjs';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';

const FLAG = 'HARIMU_BEARER_ORIGIN_BYPASS_ENABLED', EVIL = 'https://evil.invalid', BEARER = { Authorization: 'Bearer tok_fixture' };
const r = await localRuntime();
after(() => r.close());
r.setFixtureEnv('HARIMU_DORMANCY_ENABLED', 'true');
const [heartbeat, bypass, cmd, presence, rt] = await Promise.all(['app/api/citizen/heartbeat/route.ts', 'lib/origin-bypass.ts', 'lib/command-request.ts', 'lib/city-presence.ts', 'lib/realtime-world.ts'].map(f => r.importModule(f)));
const { identify } = await r.importModule('lib/auth.ts');
const writePattern = /^\s*(INSERT|UPDATE|DELETE|REPLACE)\b/i;
let spy = { reads: 0, writes: 0 };
const basePrepare = r.db.prepare.bind(r.db);
r.db.prepare = sql => { spy.reads++; if (writePattern.test(sql)) spy.writes++; return basePrepare(sql); };

/** POST /api/citizen/heartbeat cross-origin. user: fixture identity (null = unauthenticated). */
async function post({ on = true, user = 'alice', headers = {} } = {}) {
  bypass.setOriginBypassBindings(on ? { [FLAG]: 'true' } : {});
  spy = { reads: 0, writes: 0 };
  const request = new Request('https://fixture.invalid/api/citizen/heartbeat', { method: 'POST', headers: { Origin: EVIL, 'Content-Type': 'application/json', ...headers }, body: '{}' });
  if (user) identify(request, user);
  const response = await heartbeat.POST(request);
  return { status: response.status, data: await response.json(), reads: spy.reads, writes: spy.writes };
}
const ORIGIN_403 = { status: 403, data: { error: 'Same-origin request required.' } };
const pick = x => ({ status: x.status, data: x.data });

test('flags: GRAY 141 at dense index 140, appended after GRAY 140', () => {
  const gray = FLAG_PACKS.HARIMU_GRAY_PACK;
  assert.deepEqual([gray.indexOf(FLAG), gray.indexOf('HARIMU_REALTIME_CITY_ENABLED') + 1, gray.length], [140, 140, 144]);
});

test('command route: flag off, Bearer without cookie and cross-origin is 403 vs flag on passes the Origin check', async () => {
  const off = await post({ on: false, headers: BEARER });
  assert.deepEqual([pick(off), off.reads, off.writes], [ORIGIN_403, 0, 0], 'flag off: rejected before any read');
  const on = await post({ headers: BEARER });
  assert.equal(on.status, 200, JSON.stringify(on.data));
  assert.ok(on.reads > 0, 'SQL spy: the command ran');
  const lower = await post({ headers: { Authorization: 'bearer tok_fixture' } });
  assert.equal(lower.status, 200, 'scheme match is case-insensitive');
});

test('command route: Bearer with __session (or a suffixed / __Secure- variant) and cross-origin is rejected vs no cookie passes', async () => {
  for (const cookie of ['__session=abc', 'other=1; __session=abc', '__session_Ab12=abc', '__Secure-__session=abc']) {
    const both = await post({ headers: { ...BEARER, Cookie: cookie } });
    assert.deepEqual([pick(both), both.reads], [ORIGIN_403, 0], cookie);
  }
  assert.equal((await post({ headers: { ...BEARER, Cookie: '__client_uat=1; x__session=1' } })).status, 200, 'only the session cookie names count');
});

test('command route: no Bearer, an empty Bearer token, or a Basic scheme with cross-origin is rejected', async () => {
  for (const headers of [{}, { Authorization: 'Bearer' }, { Authorization: 'Bearer   ' }, { Authorization: 'Basic dXNlcjpwdw==' }, { Cookie: '__session=abc' }]) {
    const res = await post({ headers });
    assert.deepEqual([pick(res), res.reads], [ORIGIN_403, 0], JSON.stringify(headers));
  }
});

test('auth is never skipped: an unauthenticated Bearer request passes the Origin check but is still 401', async () => {
  const anon = await post({ user: null, headers: BEARER });
  assert.deepEqual([anon.status, anon.data, anon.writes], [401, { error: 'Sign in required.' }, 0], 'passed Origin, still unauthenticated');
  assert.equal(cmd.isSameOriginCommand(new Request('https://harimu.com/api/x', { headers: BEARER })), true, 'no Origin header: bypass still applies');
  assert.deepEqual(pick(await post({ on: false, user: null, headers: BEARER })), ORIGIN_403, 'flag off: the Origin check rejects first, as today');
  bypass.setOriginBypassBindings({});
  assert.equal(cmd.isSameOriginCommand(new Request('https://harimu.com/api/x', { headers: BEARER })), false, 'flag off: unchanged');
});

test('/api/presence/ws: Bearer without cookie skips the Origin check vs cookie present, no Bearer, or flag off is 403; unauthenticated is 401', async () => {
  const seen = { forwarded: 0 };
  const namespace = { idFromName: name => name, get: () => ({ fetch: async () => { seen.forwarded++; return new Response('ok'); } }) };
  const db = { prepare: () => ({ bind: () => ({ first: async () => ({ nation_id: 'kindle', handle: 'Ash' }) }) }) };
  const upgrade = (env, headers, user = 'alice') => presence.presenceUpgrade(
    new Request('https://preview.harimu.com/api/presence/ws', { headers: { Upgrade: 'websocket', Origin: EVIL, ...headers } }),
    { HARIMU_REALTIME_PRESENCE: 'true', CITY_PRESENCE: namespace, ...env },
    { authenticatedUserId: async () => user, getDatabase: async () => db, readCityLocation: async () => ({ nationId: 'kindle', homeCityId: 'forgehaven', currentCityId: 'forgehaven' }) });
  const on = { [FLAG]: 'true' };
  assert.equal((await upgrade({}, BEARER)).status, 403, 'flag off');
  assert.equal((await upgrade(on, BEARER)).status, 200, 'flag on, Bearer, no cookie');
  assert.equal((await upgrade(on, { Authorization: 'bearer tok' })).status, 200);
  for (const headers of [{ ...BEARER, Cookie: '__session=abc' }, { ...BEARER, Cookie: '__session_x=abc' }, {}, { Authorization: 'Bearer ' }, { Authorization: 'Basic abc' }]) {
    assert.equal((await upgrade(on, headers)).status, 403, JSON.stringify(headers));
  }
  const before = seen.forwarded;
  assert.equal((await upgrade(on, BEARER, null)).status, 401, 'bypass never skips auth');
  assert.equal(seen.forwarded, before);
});

test('/api/realtime: the Worker forwards cross-origin upgrades to WorldRealtime, which checks Origin before binding a user', async () => {
  const ns = { idFromName: n => n, get: () => ({ fetch: async () => new Response('do', { status: 299 }) }) };
  for (const env of [{ WORLD_REALTIME: ns, HARIMU_REALTIME_WORLD_ENABLED: 'true' }, { WORLD_REALTIME: ns, HARIMU_REALTIME_WORLD_ENABLED: 'true', [FLAG]: 'true' }]) {
    for (const headers of [{}, BEARER, { ...BEARER, Cookie: '__session=a' }]) {
      const res = await rt.realtimeUpgrade(new Request('https://fixture.invalid/api/realtime', { headers: { Upgrade: 'websocket', Origin: EVIL, ...headers } }), env);
      assert.equal(res.status, 299);
    }
  }
});

test('capability: bearerOriginBypass is listed when GRAY 141 is on and omitted when off', async () => {
  const header = await r.importModule('lib/protocol-header.ts');
  assert.equal(header.PROTOCOL_CAPABILITIES.bearerOriginBypass, FLAG);
  assert.equal(header.protocolFeatures({ [FLAG]: 'true' }).bearerOriginBypass, true);
  for (const env of [{}, { [FLAG]: 'false' }]) assert.equal(Object.hasOwn(header.protocolFeatures(env), 'bearerOriginBypass'), false);
});

test('mutants: removing the cookie check, the flag gate, or the empty-token check is caught', () => {
  const tree = mutantTree();
  try {
    for (const [from, to, name] of [
      ['&& bearerToken(request) !== null && !hasSessionCookie(request);', '&& bearerToken(request) !== null;', 'Bearer with'],
      ['return flagOn(env, BEARER_ORIGIN_BYPASS_FLAG) && bearerToken', 'return bearerToken', 'flag off, Bearer'],
      ["/i.exec(request.headers.get('Authorization') ?? '');", "/i.exec(request.headers.get('Authorization') ?? 'Bearer x');", 'empty Bearer'],
    ]) {
      const restore = tree.mutate('lib/origin-bypass.ts', from, to);
      try { assert.notEqual(tree.run(['tests/bearer-origin-bypass-1727.test.mjs'], name).status, 0, `mutant survived: ${to}`); } finally { restore(); }
    }
  } finally { tree.close(); }
});
