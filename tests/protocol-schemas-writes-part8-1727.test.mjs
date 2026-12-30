/** #1727: v1 HTTP JSON Schemas for gameplay POST writes part 8: army drills, quartermaster shifts, Aurelle charters and pledges. Live handlers on SQLite and Postgres. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';

const read = name => JSON.parse(readFileSync(new URL(`../protocol/schemas/v1/http/${name}.json`, import.meta.url), 'utf8'));
const routes = ['army-drill', 'army-quartermaster', 'aurelle-charters', 'aurelle-rising'];
const schemas = Object.fromEntries(routes.map(r => [r, { request: read(`${r}-post-request`), response: read(`${r}-post-response`) }]));
const errorEnvelope = read('error-envelope');

function problems(s, v, path = '$') {
  const errors = [], fail = why => errors.push(`${path} ${why}`);
  const isObject = v !== null && typeof v === 'object' && !Array.isArray(v);
  const typeOk = t => t === 'object' ? isObject : t === 'array' ? Array.isArray(v) : t === 'null' ? v === null
    : t === 'integer' ? Number.isInteger(v) : t === 'number' ? Number.isFinite(v) : typeof v === t;
  if (s.anyOf && !s.anyOf.some(sub => !problems(sub, v, path).length)) fail('anyOf');
  if (s.oneOf && s.oneOf.filter(sub => !problems(sub, v, path).length).length !== 1) fail('oneOf');
  if ('const' in s && v !== s.const) fail('const');
  if (s.enum && !s.enum.includes(v)) fail('enum');
  if (s.type !== undefined && ![].concat(s.type).some(typeOk)) fail('type');
  if (typeof v === 'number' && ((s.minimum !== undefined && v < s.minimum) || (s.maximum !== undefined && v > s.maximum))) fail('range');
  if (typeof v === 'string') {
    if (s.pattern && !new RegExp(s.pattern).test(v)) fail('pattern');
    if ((s.minLength !== undefined && v.length < s.minLength) || (s.maxLength !== undefined && v.length > s.maxLength)) fail('length');
  }
  if (isObject) {
    for (const k of s.required ?? []) if (!(k in v)) errors.push(`${path}.${k} required`);
    for (const k of Object.keys(v)) {
      if (s.properties && Object.hasOwn(s.properties, k)) errors.push(...problems(s.properties[k], v[k], `${path}.${k}`));
      else if (s.additionalProperties === false) errors.push(`${path}.${k} unexpected`);
    }
  }
  if (Array.isArray(v)) {
    if ((s.minItems !== undefined && v.length < s.minItems) || (s.maxItems !== undefined && v.length > s.maxItems)) fail('item count');
    if (s.items) v.forEach((item, i) => errors.push(...problems(s.items, item, `${path}[${i}]`)));
  }
  return errors;
}
const ok = (s, v, label) => assert.deepEqual(problems(s, v), [], `${label}: ${JSON.stringify(v).slice(0, 300)}`);

for (const backend of ['sqlite', 'postgres']) test(`${backend}: live army drill, quartermaster, charter and pledge writes match the schemas`, async t => {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  const DAY = 86400000;
  const endpoint = route => route.replace('-', '/');
  const post = async (route, user, body, key) => {
    ok(schemas[route].request, body, `${route} request`);
    const res = await r.call(endpoint(route), user, body, 'https://fixture.invalid', '', key ? { 'Idempotency-Key': key } : {});
    assert.equal(res.status, 200, `${route} ${body.action ?? ''}: ${JSON.stringify(res.data)}`);
    ok(schemas[route].response, res.data, `${route} response`);
    return res.data;
  };
  await r.call('citizen', 'alice'); await r.call('citizen', 'bob');
  const disabled = [
    ['army-drill', 'HARIMU_ARMY_DRILLS_ENABLED', 404, {}],
    ['army-quartermaster', 'HARIMU_ARMY_QUARTERMASTER_ENABLED', 404, {}],
    ['aurelle-charters', 'HARIMU_AURELLE_CHARTERS_ENABLED', 404, { action: 'request-charter' }],
    ['aurelle-rising', 'HARIMU_AURELLE_RISING_ENABLED', 403, { action: 'aurelle-pledge', claimantId: 'vaelcourt' }]];
  for (const [route, f, status, body] of disabled) {
    r.setFixtureEnv(f, 'false');
    const off = await r.call(endpoint(route), 'alice', { ...body, requestId: randomUUID() });
    assert.equal(off.status, status);
    ok(errorEnvelope, off.data, `${route} flag off`);
  }
  for (const f of ['HARIMU_PROTOCOL_HEADER_ENABLED', 'HARIMU_ARMIES_ENABLED', 'HARIMU_WAR_ENABLED', 'HARIMU_ARMY_MAP_ENABLED',
    'HARIMU_ARMY_SUPPLY_ENABLED', ...disabled.map(d => d[1])]) r.setFixtureEnv(f, 'true');

  for (const user of ['alice', 'bob']) {
    const joined = await r.call('army', user, { action: 'join', unitId: 'kindle-home-guard', requestId: randomUUID() });
    assert.equal(joined.status, 200, JSON.stringify(joined.data));
  }
  for (const route of ['army-drill', 'army-quartermaster']) {
    const body = { requestId: randomUUID() };
    assert.equal((await post(route, 'alice', body)).replayed, false);
    assert.equal((await post(route, 'alice', body)).replayed, true);
    const key = randomUUID();
    assert.equal((await post(route, 'bob', {}, key)).replayed, false);
    assert.equal((await post(route, 'bob', {}, key)).replayed, true);
  }

  await r.db.prepare("UPDATE citizens SET nation_id='aurelle' WHERE clerk_user_id='bob'").run();
  const at = new Date(r.now).toISOString();
  for (let i = 0; i < 20; i++) {
    const id = randomUUID();
    await r.db.batch([
      r.db.prepare('INSERT INTO work_shifts VALUES (?,?,?,?,?,?,?,?,?)').bind(id, 'bob', 'aurelle-food-estate', 'Estate fixture', '4 state food', 4, at, at, at),
      r.db.prepare('INSERT INTO aurelle_settlements VALUES (?,?,?,?,?,?)').bind(id, 'bob', 800, 4, 2, Math.floor(r.now / 1000))]);
  }
  const grant = { action: 'request-charter', requestId: randomUUID() };
  const granted = await post('aurelle-charters', 'bob', grant);
  assert.equal(granted.charter.active, true);
  assert.equal((await post('aurelle-charters', 'bob', grant)).replay, true);
  r.setNow(r.now + 5 * DAY);
  const renewKey = randomUUID();
  assert.equal((await post('aurelle-charters', 'bob', { action: 'renew-charter' }, renewKey)).replay, undefined);
  assert.equal((await post('aurelle-charters', 'bob', { action: 'renew-charter' }, renewKey)).replay, true);

  const pledge = async (body, key) => {
    r.setVerification('bob', { userId: 'bob', emailVerified: true, phoneVerified: true, phoneUnique: true, revoked: false, checkedAt: r.now, expiresAt: r.now + 60000 });
    return post('aurelle-rising', 'bob', { action: 'aurelle-pledge', ...body }, key);
  };
  const first = { claimantId: 'vaelcourt', requestId: randomUUID() };
  assert.equal((await pledge(first)).myPledge.claimantId, 'vaelcourt');
  assert.equal((await pledge(first)).replayed, true);
  assert.equal((await pledge({ claimantId: 'vaelcourt', requestId: randomUUID() })).replayed, undefined);
  r.setNow(r.now + 7 * DAY);
  const pledgeKey = randomUUID();
  assert.equal((await pledge({ claimantId: 'brightvane' }, pledgeKey)).myPledge.claimantId, 'brightvane');
  assert.equal((await pledge({ claimantId: 'brightvane' }, pledgeKey)).replayed, true);

  for (const [k, v] of [['HARIMU_QA_TEST_CITIZENS', 'true'], ['NEXT_PUBLIC_HARIMU_DEVELOPMENT_PREVIEW', 'true'], ['HARIMU_QA_TEST_CITIZEN_IDS', 'alice']]) r.setFixtureEnv(k, v);
  const revoked = await post('aurelle-charters', 'alice', { action: 'revoke-charter', targetUserId: 'bob' });
  assert.equal(revoked.revoked, true);
  assert.equal((await post('aurelle-charters', 'alice', { action: 'revoke-charter', targetUserId: 'alice' })).charter, null);

  const bad = (route, kind, v, label) => assert.ok(problems(schemas[route][kind], v).length > 0, `${route} ${label} passed validation`);
  for (const route of routes) bad(route, 'response', { error: 'Invalid request.' }, 'error body');
  bad('army-drill', 'request', { requestId: 'x' }, 'short requestId');
  bad('army-quartermaster', 'request', { requestId: 3 }, 'numeric requestId');
  bad('army-drill', 'response', { army: { unit: { id: 'a', name: 'n', officer: 'o', memberCount: 1, openToVolunteers: true }, member: true, stance: 'hold' }, replayed: false }, 'missing readiness');
  bad('aurelle-charters', 'request', { action: 'revoke-charter' }, 'revoke without target');
  bad('aurelle-charters', 'request', { action: 'unknown' }, 'unknown action');
  bad('aurelle-rising', 'request', { action: 'aurelle-pledge', claimantId: 'unknown' }, 'unknown claimant');
  bad('aurelle-rising', 'request', { action: 'aurelle-pledge', claimantId: 'vaelcourt', extra: true }, 'extra key');
});
