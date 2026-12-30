/** #1727: v1 HTTP JSON Schemas for gameplay POST writes part 15: POST /api/citizen aurelle group. Live handlers on SQLite and Postgres. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';

const read = name => JSON.parse(readFileSync(new URL(`../protocol/schemas/v1/http/${name}.json`, import.meta.url), 'utf8'));
const request = read('citizen-post-aurelle-request');
const response = read('citizen-post-aurelle-response');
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
for (const backend of ['sqlite', 'postgres']) test(`${backend}: live Aurelle work, food and meal writes match the schemas`, async t => {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  const call = (user, body, key) => r.call('citizen', user, body, 'https://fixture.invalid', '', key ? { 'Idempotency-Key': key } : {});
  const post = async (user, body, key) => {
    ok(request, body, `${body.action} request`);
    const res = await call(user, body, key);
    assert.equal(res.status, 200, `${body.action}: ${JSON.stringify(res.data).slice(0, 500)}`);
    ok(response, res.data, `${body.action} response`);
    return res.data;
  };
  const fail = async (user, body, status, key) => {
    const res = await call(user, body, key);
    assert.equal(res.status, status, `${JSON.stringify(body)}: ${JSON.stringify(res.data).slice(0, 500)}`);
    assert.equal(typeof res.data.error, 'string');
    assert.ok(problems(response, res.data).length > 0, 'error passed as a success response');
    return res.data;
  };
  r.setFixtureEnv('HARIMU_PROTOCOL_HEADER_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_SHIFT_SOFT_CAP_ENABLED', 'false');
  await r.db.prepare("UPDATE citizens SET nation_id='aurelle', display_name=NULL WHERE clerk_user_id='bob'").run();
  assert.equal((await r.call('citizen', 'bob')).data.profile.displayName, null);

  const wrongNation = await fail('alice', { action: 'aurelle-start-work', requestId: randomUUID() }, 409);
  assert.equal(wrongNation.ok, false);
  assert.equal(wrongNation.status, 409);
  assert.ok(problems(errorEnvelope, wrongNation).length > 0, '409 citizen panel is not the closed error envelope');

  r.setFixtureEnv('HARIMU_MVP_JOB_TYPES_ENABLED', 'false');
  const shiftId = randomUUID();
  const started = await post('bob', { action: 'aurelle-start-work', requestId: shiftId.toUpperCase(), jobId: 'aurelle-quarry-charter', extra: true });
  assert.equal(started.capacity, 14);
  assert.equal(started.shifts[0].orderName, 'Chartered food-estate service');
  assert.equal(started.replayed, undefined);
  assert.equal(started.shiftDay, undefined);
  assert.equal(started.aurellePlan.available, true);
  assert.deepEqual(started.shifts.map(s => [s.id, s.claimedAt]), [[shiftId, null]]);
  assert.deepEqual(await post('bob', { action: 'aurelle-start-work' }, shiftId), { ...started, replayed: true });

  const claimBody = { action: 'aurelle-claim-work', shiftId: shiftId.toUpperCase(), requestId: randomUUID() };
  await fail('bob', claimBody, 409);
  r.setNow(r.now + 7200 * 1000);
  r.setFixtureEnv('HARIMU_SHIFT_SOFT_CAP_ENABLED', 'true');
  const claimed = await post('bob', claimBody);
  assert.equal(claimed.shifts[0].claimedAt, new Date(r.now).toISOString());
  assert.equal(claimed.shiftDay.started, 1);
  assert.equal(claimed.aurellePlan.walletMinor, 800);
  assert.equal(claimed.replayed, undefined);
  assert.deepEqual(await post('bob', { action: claimBody.action, shiftId }, claimBody.requestId), { ...claimed, replayed: true });

  const buyBody = { action: 'aurelle-buy-food', quantity: 2, requestId: randomUUID().toUpperCase() };
  const bought = await post('bob', buyBody);
  assert.equal(bought.aurellePlan.foodQuantity, 2);
  assert.equal(bought.aurellePlan.walletMinor, 500);
  assert.deepEqual(await post('bob', { action: buyBody.action, quantity: 2 }, buyBody.requestId), { ...bought, replayed: true });
  await fail('bob', { action: 'aurelle-buy-food', quantity: 1, requestId: buyBody.requestId }, 409);

  const mealBody = { action: 'aurelle-household-meal', requestId: randomUUID() };
  const meal = await post('bob', mealBody);
  assert.equal(meal.capacity, claimed.capacity + 4);
  assert.equal(meal.aurellePlan.foodQuantity, 0);
  assert.equal(typeof meal.aurellePlan.mealReadyAt, 'string');
  assert.deepEqual(await post('bob', { action: 'aurelle-household-meal' }, mealBody.requestId), { ...meal, replayed: true });
  await fail('bob', { action: 'aurelle-household-meal', requestId: randomUUID() }, 409);

  r.setFixtureEnv('HARIMU_PROTOCOL_HEADER_ENABLED', 'false');
  for (const action of ['aurelle-start-work', 'aurelle-buy-food', 'aurelle-household-meal']) {
    const off = await fail('bob', action === 'aurelle-buy-food' ? { action, quantity: 1 } : { action }, 400, randomUUID());
    ok(errorEnvelope, off, `${action} header flag off`);
  }
  const invalid = await fail('bob', { action: 'aurelle-start-work', requestId: 'not-a-uuid' }, 400);
  ok(errorEnvelope, invalid, 'invalid request');
  const anon = await fail(null, claimBody, 401);
  ok(errorEnvelope, anon, 'anonymous');

  const badRequest = [
    {}, { action: 'korund-start-work', requestId: randomUUID() }, { action: 'household-meal', requestId: randomUUID() },
    { action: 'aurelle-start-work', requestId: 'not-a-uuid' }, { action: 'aurelle-claim-work' },
    { action: 'aurelle-claim-work', shiftId: 3, requestId: randomUUID() }, { action: 'aurelle-buy-food', requestId: randomUUID() },
    { action: 'aurelle-buy-food', quantity: 3, requestId: randomUUID() }, { action: 'aurelle-start-work', requestId: randomUUID(), jobId: 3 },
    { action: 'aurelle-household-meal', requestId: null }];
  for (const body of badRequest) assert.ok(problems(request, body).length > 0, `request passed validation: ${JSON.stringify(body)}`);
  const missingPlan = { ...meal };
  delete missingPlan.aurellePlan;
  const badResponse = [
    { error: 'Invalid request.' }, missingPlan, { ...meal, replayed: false }, { ...meal, shifts: {} },
    { ...meal, capacity: '18' }, { ...meal, shiftDay: { ...meal.shiftDay, extra: true } }, { ...meal, extra: true }];
  for (const body of badResponse) assert.ok(problems(response, body).length > 0, 'invalid response passed validation');
  ok(response, { ...meal, aurellePlan: { ...meal.aurellePlan, futureFlagField: true } }, 'open aurellePlan accepts future fields');
});
