/** #1727: v1 HTTP JSON Schemas for gameplay POST writes part 14: POST /api/citizen korund-work group. Live handlers on SQLite and Postgres. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';

const read = name => JSON.parse(readFileSync(new URL(`../protocol/schemas/v1/http/${name}.json`, import.meta.url), 'utf8'));
const request = read('citizen-post-korund-work-request');
const response = read('citizen-post-korund-work-response');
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
for (const backend of ['sqlite', 'postgres']) test(`${backend}: live Korund work and meal writes match the schemas`, async t => {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  const post = async (user, body, key) => {
    ok(request, body, `${body.action} request`);
    const res = await r.call('citizen', user, body, 'https://fixture.invalid', '', key ? { 'Idempotency-Key': key } : {});
    assert.equal(res.status, 200, `${body.action}: ${JSON.stringify(res.data).slice(0, 500)}`);
    ok(response, res.data, `${body.action} response`);
    return res.data;
  };
  r.setFixtureEnv('HARIMU_PROTOCOL_HEADER_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_SHIFT_SOFT_CAP_ENABLED', 'false');
  await r.db.prepare("UPDATE citizens SET nation_id='korund', display_name=NULL WHERE clerk_user_id='bob'").run();

  const wrongNation = await r.call('citizen', 'alice', { action: 'korund-start-work', requestId: randomUUID() });
  assert.equal(wrongNation.status, 409);
  assert.equal(wrongNation.data.ok, false);
  assert.ok(problems(response, wrongNation.data).length > 0, 'wrong-nation error passed as a success response');

  const shiftId = randomUUID();
  const started = await post('bob', { action: 'korund-start-work', requestId: shiftId.toUpperCase() });
  assert.equal(started.capacity, 14);
  assert.equal(started.replayed, undefined);
  assert.equal(started.shiftDay, undefined);
  assert.deepEqual(started.shifts.map(s => [s.id, s.claimedAt]), [[shiftId, null]]);
  assert.deepEqual(await post('bob', { action: 'korund-start-work' }, shiftId), { ...started, replayed: true });

  const claimBody = { action: 'korund-claim-work', shiftId: shiftId.toUpperCase() };
  const early = await r.call('citizen', 'bob', claimBody);
  assert.equal(early.status, 409);
  assert.equal(typeof early.data.error, 'string');
  assert.ok(problems(response, early.data).length > 0, 'early claim passed as a success response');
  assert.equal((await r.call('citizen', 'alice', claimBody)).status, 409);

  r.setNow(r.now + 7200 * 1000);
  r.setFixtureEnv('HARIMU_SHIFT_SOFT_CAP_ENABLED', 'true');
  const claimed = await post('bob', claimBody);
  assert.equal(claimed.shifts[0].claimedAt, new Date(r.now).toISOString());
  assert.equal(claimed.shiftDay.started, 1);
  assert.equal(claimed.replayed, undefined);
  assert.deepEqual(await post('bob', { ...claimBody, requestId: randomUUID() }), claimed);
  assert.deepEqual(await post('bob', claimBody, randomUUID()), claimed);

  // Korund meals consume redeemed ration food; the ration itself is setup, not part of this group.
  const ration = await r.call('citizen', 'bob', { action: 'korund-redeem-ration', requestId: randomUUID() });
  assert.equal(ration.status, 200, JSON.stringify(ration.data).slice(0, 500));
  const mealBody = { action: 'korund-household-meal', requestId: randomUUID() };
  const meal = await post('bob', mealBody);
  assert.equal(meal.capacity, claimed.capacity + 4);
  assert.equal(meal.korundPlan.foodQuantity, 0);
  assert.deepEqual(await post('bob', { action: 'korund-household-meal' }, mealBody.requestId), { ...meal, replayed: true });
  const unavailable = await r.call('citizen', 'bob', { action: 'korund-household-meal', requestId: randomUUID() });
  assert.equal(unavailable.status, 409);
  assert.ok(problems(response, unavailable.data).length > 0, 'unavailable meal passed as a success response');

  r.setFixtureEnv('HARIMU_PROTOCOL_HEADER_ENABLED', 'false');
  for (const action of ['korund-start-work', 'korund-household-meal']) {
    const off = await r.call('citizen', 'bob', { action }, 'https://fixture.invalid', '', { 'Idempotency-Key': randomUUID() });
    assert.equal(off.status, 400, action);
    ok(errorEnvelope, off.data, `${action} header flag off`);
  }
  const anon = await r.call('citizen', null, claimBody);
  assert.equal(anon.status, 401);
  ok(errorEnvelope, anon.data, 'anonymous');

  const badRequest = [
    {}, { action: 'korund-redeem-ration', requestId: randomUUID() }, { action: 'household-meal', requestId: randomUUID() },
    { action: 'korund-start-work', requestId: 'not-a-uuid' }, { action: 'korund-claim-work' },
    { action: 'korund-claim-work', shiftId: 3 }, { action: 'korund-claim-work', shiftId, requestId: 'bad' },
    { action: 'korund-household-meal', requestId: null }];
  for (const body of badRequest) assert.ok(problems(request, body).length > 0, `request passed validation: ${JSON.stringify(body)}`);
  const missingPlan = { ...meal };
  delete missingPlan.korundPlan;
  const badResponse = [
    { error: 'Invalid request.' }, missingPlan, { ...meal, replayed: false }, { ...meal, shifts: {} },
    { ...meal, capacity: '18' }, { ...meal, shiftDay: { ...meal.shiftDay, extra: true } }, { ...meal, extra: true }];
  for (const body of badResponse) assert.ok(problems(response, body).length > 0, 'invalid response passed validation');
});
