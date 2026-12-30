/** #1727: v1 HTTP JSON Schemas for gameplay POST writes part 17: POST /api/citizen Korund rations group. Live handlers on SQLite and Postgres. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';

const read = name => JSON.parse(readFileSync(new URL(`../protocol/schemas/v1/http/${name}.json`, import.meta.url), 'utf8'));
const request = read('citizen-post-korund-rations-request');
const response = read('citizen-post-korund-rations-response');
const errorEnvelope = read('error-envelope');

function problems(s, v, path = '$') {
  const errors = [], fail = why => errors.push(`${path} ${why}`);
  const isObject = v !== null && typeof v === 'object' && !Array.isArray(v);
  const typeOk = t => t === 'object' ? isObject : t === 'array' ? Array.isArray(v) : t === 'null' ? v === null
    : t === 'integer' ? Number.isInteger(v) : t === 'number' ? Number.isFinite(v) : typeof v === t;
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
  return errors;
}
const ok = (s, v, label) => assert.deepEqual(problems(s, v), [], `${label}: ${JSON.stringify(v).slice(0, 300)}`);

for (const backend of ['sqlite', 'postgres']) test(backend + ': live Korund rations citizen writes match the schemas', async t => {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  const call = (user, body, key) => r.call('citizen', user, body, 'https://fixture.invalid', '', key ? { 'Idempotency-Key': key } : {});
  const post = async (user, body, key) => {
    ok(request, body, body.action + ' request');
    const res = await call(user, body, key);
    assert.equal(res.status, 200, body.action + ': ' + JSON.stringify(res.data).slice(0, 500));
    ok(response, res.data, body.action + ' response');
    return res.data;
  };
  const fail = async (user, body, status, key) => {
    const res = await call(user, body, key);
    assert.equal(res.status, status, JSON.stringify(body) + ': ' + JSON.stringify(res.data).slice(0, 500));
    assert.equal(typeof res.data.error, 'string');
    assert.ok(problems(response, res.data).length > 0, 'error passed as a success response');
    return res.data;
  };
  const enrolled = await call('newcomer', { action: 'enroll', nationId: 'kindle', expectedNationId: null });
  assert.equal(enrolled.status, 200, JSON.stringify(enrolled.data).slice(0, 500));
  await r.db.prepare("UPDATE citizens SET nation_id='korund' WHERE clerk_user_id IN ('newcomer','bob')").run();
  await r.call('world', null);
  r.setFixtureEnv('HARIMU_PROTOCOL_HEADER_ENABLED', 'true');
  const unnamed = (await r.call('citizen', 'newcomer')).data.profile;
  assert.equal(unnamed.displayName, null);

  // Join and cancel: the queue id is the join request's id; both replay with replayed: true.
  const join = { action: 'korund-join-ration-queue', requestId: randomUUID() };
  const joined = await post('newcomer', join);
  assert.equal(joined.replayed, undefined);
  assert.equal(joined.shiftDay, undefined);
  assert.deepEqual(joined.korundPlan.queue, { waiting: 1, requestId: join.requestId, position: 1 });
  assert.equal(joined.korundPlan.mealReadyAt, null);
  assert.deepEqual(await post('newcomer', { action: join.action }, join.requestId), { ...joined, replayed: true });
  await fail('newcomer', { action: 'korund-join-ration-queue', requestId: randomUUID() }, 409);
  await fail('bob', { action: 'korund-redeem-ration', requestId: randomUUID() }, 409); // FIFO: newcomer collects first

  const cancel = { action: 'korund-cancel-ration-queue', requestId: randomUUID(), queueId: join.requestId.toUpperCase() };
  const cancelled = await post('newcomer', cancel);
  assert.equal(cancelled.replayed, undefined);
  assert.deepEqual(cancelled.korundPlan.queue, { waiting: 0, requestId: null, position: null });
  assert.deepEqual(await post('newcomer', { action: cancel.action, queueId: join.requestId }, cancel.requestId), { ...cancelled, replayed: true });
  await fail('newcomer', { action: 'korund-cancel-ration-queue', requestId: randomUUID(), queueId: join.requestId }, 409);
  await fail('newcomer', { action: 'korund-redeem-ration', requestId: join.requestId }, 409);

  // A replay returns the current plans, not a snapshot of the original response.
  const rejoinId = randomUUID();
  await post('newcomer', { action: 'korund-join-ration-queue' }, rejoinId);
  const ration = { action: 'korund-redeem-ration', requestId: randomUUID().toUpperCase() };
  const redeemed = await post('newcomer', ration);
  assert.equal(redeemed.replayed, undefined);
  assert.equal(redeemed.korundPlan.couponFoodRemaining, 0);
  assert.equal(redeemed.korundPlan.foodQuantity, cancelled.korundPlan.foodQuantity + 2);
  assert.equal(redeemed.korundPlan.queue.requestId, null);
  const rationReplay = await post('newcomer', { action: ration.action }, ration.requestId);
  assert.deepEqual(rationReplay, { ...redeemed, replayed: true });
  assert.deepEqual(await post('newcomer', join), { ...redeemed, replayed: true });
  await fail('newcomer', { action: 'korund-redeem-ration', requestId: randomUUID() }, 409);
  await fail('bob', ration, 409);

  // Coupons cost Labor Notes earned by work.
  await fail('newcomer', { action: 'korund-redeem-coupon', requestId: randomUUID(), coupon: 'clothing' }, 409);
  const shiftId = randomUUID();
  assert.equal((await call('newcomer', { action: 'korund-start-work', requestId: shiftId })).status, 200);
  r.setNow(r.now + 7200 * 1000);
  assert.equal((await call('newcomer', { action: 'korund-claim-work', shiftId })).status, 200);

  for (const flag of ['HARIMU_SHIFT_SOFT_CAP_ENABLED', 'HARIMU_KORUND_SHORTFALL_ENABLED', 'HARIMU_KORUND_RATION_CUT_ENABLED', 'HARIMU_GRAY_MARKET_ENABLED', 'HARIMU_WALLET_STREET_RATE_ENABLED'])
    r.setFixtureEnv(flag, 'true');
  const clothing = { action: 'korund-redeem-coupon', requestId: randomUUID(), coupon: 'clothing', gameWeek: redeemed.korundPlan.gameWeek };
  const clothed = await post('newcomer', clothing);
  assert.equal(clothed.replayed, undefined);
  assert.equal(clothed.korundPlan.clothingQuantity, 1);
  assert.equal(clothed.korundPlan.walletMinor, 600);
  assert.equal(clothed.korundPlan.shortfall, null);
  assert.equal(clothed.korundPlan.rationCut, null);
  assert.equal(clothed.korundPlan.streetRate, null);
  assert.ok(clothed.shiftDay);
  assert.equal(clothed.shifts.length, 1);
  const otherKeys = { ...clothing }; delete otherKeys.requestId;
  assert.deepEqual(await post('newcomer', otherKeys, clothing.requestId), { ...clothed, replayed: true });
  await fail('newcomer', { ...clothing, coupon: 'goods' }, 409);
  await fail('newcomer', { action: 'korund-redeem-coupon', requestId: randomUUID(), coupon: 'goods', gameWeek: clothing.gameWeek + 1 }, 409);
  await fail('newcomer', { ...clothing, requestId: randomUUID(), coupon: 'goods' }, 400, randomUUID()); // mismatched header

  const meal = await call('newcomer', { action: 'korund-household-meal', requestId: randomUUID() });
  assert.equal(meal.status, 200, JSON.stringify(meal.data).slice(0, 500));
  const goods = await post('newcomer', { action: 'korund-redeem-coupon', coupon: 'goods' }, randomUUID());
  assert.equal(goods.korundPlan.goodsQuantity, 1);
  assert.equal(typeof goods.korundPlan.mealReadyAt, 'string');

  const valid = { 'korund-join-ration-queue': {}, 'korund-cancel-ration-queue': { queueId: join.requestId }, 'korund-redeem-ration': {}, 'korund-redeem-coupon': { coupon: 'goods' } };
  r.setFixtureEnv('HARIMU_PROTOCOL_HEADER_ENABLED', 'false');
  for (const [action, extra] of Object.entries(valid)) {
    const off = await fail('bob', { action, ...extra }, 400, randomUUID());
    ok(errorEnvelope, off, action + ' header flag off');
    await fail('alice', { action, ...extra, requestId: randomUUID() }, 409); // not a Korund citizen
  }
  ok(errorEnvelope, await fail(null, join, 401), 'anonymous');

  // The first three actions ignore unknown keys; coupon redemption rejects them.
  const extra = await post('newcomer', { ...ration, extra: true });
  assert.equal(extra.replayed, true);
  const badRequests = [
    {}, { action: 'korund-start-work', requestId: randomUUID() },
    ...Object.entries(valid).map(([action, extra]) => ({ action, ...extra, requestId: 'not-a-uuid' })),
    { action: 'korund-cancel-ration-queue', requestId: randomUUID() },
    { action: 'korund-cancel-ration-queue', requestId: randomUUID(), queueId: null },
    { action: 'korund-redeem-coupon', requestId: randomUUID() },
    { action: 'korund-redeem-coupon', requestId: randomUUID(), coupon: 'food' },
    { action: 'korund-redeem-coupon', requestId: randomUUID(), coupon: 'goods', gameWeek: 0 },
    { action: 'korund-redeem-coupon', requestId: randomUUID(), coupon: 'goods', gameWeek: null },
    { action: 'korund-redeem-coupon', requestId: randomUUID(), coupon: 'goods', extra: true }
  ];
  for (const body of badRequests) {
    assert.ok(problems(request, body).length > 0, 'request passed validation: ' + JSON.stringify(body));
    if (body.action?.startsWith('korund-') && body.action !== 'korund-start-work') await fail('newcomer', body, 400);
  }

  const plan = patch => ({ ...joined, korundPlan: { ...joined.korundPlan, ...patch } });
  const missing = { ...joined }; delete missing.shifts;
  const badResponses = [
    { error: 'Invalid request.' }, missing,
    { ...joined, ok: false }, { ...joined, replayed: false }, { ...joined, extra: true },
    { ...joined, shifts: {} }, { ...joined, aurellePlan: null }, { ...joined, shiftDay: null },
    plan({ queue: { waiting: 1, requestId: 3, position: 1 } }),
    plan({ queue: { waiting: 1, requestId: null } }),
    plan({ couponFoodRemaining: 1 }), plan({ mealReadyAt: 3 }), plan({ shortfall: 'none' })
  ];
  for (const body of badResponses) assert.ok(problems(response, body).length > 0, 'invalid response passed validation: ' + JSON.stringify(body).slice(0, 300));
  ok(response, plan({ futureFlagField: true }), 'open korundPlan accepts future fields');
});
