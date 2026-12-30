/** #1727: v1 HTTP JSON Schemas for gameplay POST writes part 18: POST /api/citizen korund-plan group. Live handlers on SQLite and Postgres. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';

const read = name => JSON.parse(readFileSync(new URL(`../protocol/schemas/v1/http/${name}.json`, import.meta.url), 'utf8'));
const request = read('citizen-post-korund-plan-request');
const response = read('citizen-post-korund-plan-response');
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
    if (s.uniqueItems && new Set(v.map(item => JSON.stringify(item))).size !== v.length) fail('unique items');
    if (s.items) v.forEach((item, i) => errors.push(...problems(s.items, item, `${path}[${i}]`)));
  }
  return errors;
}
const ok = (s, v, label) => assert.deepEqual(problems(s, v), [], `${label}: ${JSON.stringify(v).slice(0, 300)}`);
for (const backend of ['sqlite', 'postgres']) test(`${backend}: live Korund planning and radio writes match the schemas`, async t => {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  const post = async (user, body, key) => {
    ok(request, body, `${body.action} request`);
    const res = await r.call('citizen', user, body, 'https://fixture.invalid', '', key ? { 'Idempotency-Key': key } : {});
    assert.equal(res.status, 200, `${body.action}: ${JSON.stringify(res.data).slice(0, 500)}`);
    ok(response, res.data, `${body.action} response`);
    return res.data;
  };
  const refuse = async (user, body, status, reason) => {
    const res = await r.call('citizen', user, body);
    assert.equal(res.status, status, `${body.action}: ${JSON.stringify(res.data).slice(0, 500)}`);
    if (reason) assert.equal(res.data.reason, reason);
    assert.ok(problems(response, res.data).length > 0, `${body.action} error passed as a success response`);
    return res.data;
  };
  r.setFixtureEnv('HARIMU_PROTOCOL_HEADER_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_SHIFT_SOFT_CAP_ENABLED', 'false');
  r.setFixtureEnv('HARIMU_LABOR_BUREAU_ENABLED', 'false');
  r.setFixtureEnv('HARIMU_KORUND_HIDDEN_RADIO_ENABLED', 'false');
  await r.db.prepare("UPDATE citizens SET nation_id='korund', display_name=NULL WHERE clerk_user_id='bob'").run();

  const preferences = ['korund-food-production', 'korund-quarry-gang', 'korund-foundry-hand'];
  const fileBody = { action: 'korund-set-preferences', preferences, requestId: randomUUID().toUpperCase() };
  const assignBody = { action: 'korund-request-assignment', requestId: randomUUID() };
  const radioBody = { action: 'korund-tune-radio', requestId: randomUUID() };

  // Disabled features return the citizen panel alongside the error, not the closed error envelope.
  for (const [body, status, error] of [
    [fileBody, 403, 'The Labor Bureau is not open yet.'],
    [assignBody, 403, 'The Labor Bureau is not open yet.'],
    [radioBody, 404, 'Not found.']]) {
    const data = await refuse('bob', body, status, 'disabled');
    assert.deepEqual(Object.keys(data).sort(), ['aurellePlan', 'capacity', 'error', 'korundPlan', 'ok', 'reason', 'shifts', 'status']);
    assert.deepEqual([data.status, data.ok, data.error], [status, false, error]);
  }

  r.setFixtureEnv('HARIMU_LABOR_BUREAU_ENABLED', 'true');
  await refuse('alice', fileBody, 409);
  await refuse('bob', assignBody, 409, 'no_preferences');
  const filed = await post('bob', fileBody);
  assert.equal(filed.replayed, undefined);
  assert.equal(filed.shiftDay, undefined);
  assert.deepEqual(filed.korundPlan.bureau.preferences, preferences);
  assert.ok(filed.korundPlan.bureau.assignment);
  assert.deepEqual(await post('bob', { action: fileBody.action, preferences }, fileBody.requestId), { ...filed, replayed: true });

  const updated = [...preferences].reverse();
  const refiled = await post('bob', { ...fileBody, preferences: updated, requestId: randomUUID() });
  assert.deepEqual(refiled.korundPlan.bureau.preferences, updated);
  assert.deepEqual(refiled.korundPlan.bureau.assignment, filed.korundPlan.bureau.assignment);
  await refuse('bob', assignBody, 409, 'too_soon');

  r.setNow(r.now + 30 * 86400 * 1000);
  r.setFixtureEnv('HARIMU_SHIFT_SOFT_CAP_ENABLED', 'true');
  const assigned = await post('bob', assignBody);
  assert.equal(assigned.replayed, undefined);
  assert.equal(typeof assigned.shiftDay.started, 'number');
  assert.equal(assigned.korundPlan.bureau.assignment.assignedAt, new Date(r.now).toISOString());
  assert.deepEqual(await post('bob', { action: assignBody.action }, assignBody.requestId), { ...assigned, replayed: true });

  r.setFixtureEnv('HARIMU_KORUND_HIDDEN_RADIO_ENABLED', 'true');
  await refuse('alice', radioBody, 403, 'korund_only');
  const tuned = await post('bob', radioBody);
  assert.equal(tuned.korundPlan.hiddenRadio.tuned, true);
  assert.equal(tuned.replayed, undefined);
  assert.deepEqual(await post('bob', { action: radioBody.action }, radioBody.requestId), { ...tuned, replayed: true });

  r.setFixtureEnv('HARIMU_PROTOCOL_HEADER_ENABLED', 'false');
  for (const { requestId, ...body } of [fileBody, assignBody, radioBody]) {
    const off = await r.call('citizen', 'bob', body, 'https://fixture.invalid', '', { 'Idempotency-Key': requestId });
    assert.equal(off.status, 400, body.action);
    ok(errorEnvelope, off.data, `${body.action} header flag off`);
  }
  const anon = await refuse(null, radioBody, 401);
  ok(errorEnvelope, anon, 'anonymous');

  const badRequest = [
    {}, { action: 'korund-start-work', requestId: randomUUID() },
    { action: 'korund-set-preferences' },
    { ...fileBody, preferences: preferences.slice(0, 2) },
    { ...fileBody, preferences: [...preferences, 'korund-rail-crew'] },
    { ...fileBody, preferences: [preferences[0], preferences[0], preferences[1]] },
    { ...fileBody, preferences: [preferences[0], preferences[1], 'unknown-job'] },
    { ...assignBody, preferences }, { ...radioBody, extra: true },
    { ...radioBody, requestId: 'not-a-uuid' }];
  for (const body of badRequest) assert.ok(problems(request, body).length > 0, `request passed validation: ${JSON.stringify(body)}`);
  for (const body of badRequest.slice(2)) {
    const res = await r.call('citizen', 'bob', body);
    assert.equal(res.status, 400, `handler did not reject ${JSON.stringify(body)}: ${JSON.stringify(res.data).slice(0, 300)}`);
  }
  const missingPlan = { ...tuned };
  delete missingPlan.korundPlan;
  const badResponse = [
    { error: 'Invalid request.' }, missingPlan, { ...tuned, replayed: false }, { ...tuned, ok: false },
    { ...tuned, capacity: '18' }, { ...tuned, shiftDay: { ...tuned.shiftDay, extra: true } }, { ...tuned, extra: true }];
  for (const body of badResponse) assert.ok(problems(response, body).length > 0, 'invalid response passed validation');
});
