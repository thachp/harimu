/** #1727: v1 HTTP JSON Schemas for gameplay POST writes part 13: POST /api/citizen daily group. Live handlers on SQLite and Postgres. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';

const read = name => JSON.parse(readFileSync(new URL(`../protocol/schemas/v1/http/${name}.json`, import.meta.url), 'utf8'));
const request = read('citizen-post-daily-request');
const response = read('citizen-post-daily-response');
const errorEnvelope = read('error-envelope');
const variants = { 'commit-decision': 0, 'first-week-complete': 1, 'government-petition': 2, 'household-meal': 3 };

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
for (const backend of ['sqlite', 'postgres']) test(`${backend}: live daily citizen writes match the schemas`, async t => {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  const post = async (user, body, key) => {
    ok(request, body, `${body.action} request`);
    const res = await r.call('citizen', user, body, 'https://fixture.invalid', '', key ? { 'Idempotency-Key': key } : {});
    assert.equal(res.status, 200, `${body.action}: ${JSON.stringify(res.data).slice(0, 500)}`);
    ok(response, res.data, `${body.action} response`);
    ok(response.oneOf[variants[body.action]], res.data, `${body.action} variant`);
    return res.data;
  };
  const enrolled = await r.call('citizen', 'newcomer', { action: 'enroll', nationId: 'kindle', expectedNationId: null });
  assert.equal(enrolled.status, 200, JSON.stringify(enrolled.data).slice(0, 500));
  const day2 = new Date(r.now - 86400000).toISOString();
  for (const user of ['newcomer', 'alice']) await r.db.prepare('UPDATE citizens SET created_at=? WHERE clerk_user_id=?').bind(day2, user).run();
  r.setFixtureEnv('HARIMU_PROTOCOL_HEADER_ENABLED', 'true');

  const decisionBody = { action: 'commit-decision', optionId: 'capacity', infrastructureId: 'school', householdMemberId: 'partner', horizon: 'today', note: 'Start here.' };
  const decided = await post('newcomer', decisionBody);
  assert.equal(decided.alreadyCommitted, false);
  assert.equal(decided.profile.displayName, null);
  assert.deepEqual([decided.decision.optionId, decided.decision.infrastructureId, decided.decision.householdMemberId], ['capacity', 'school', 'partner']);
  assert.deepEqual(await post('newcomer', { action: 'commit-decision', optionId: 'capacity' }), { ...decided, alreadyCommitted: true });
  const named = await post('alice', { action: 'commit-decision', optionId: 'forum' });
  assert.equal(named.profile.displayName, 'Private alice');
  assert.deepEqual([named.decision.infrastructureId, named.decision.householdMemberId], ['waterworks', 'citizen']);

  const weekBody = { action: 'first-week-complete', goalId: 'kindle-3-square', requestId: randomUUID() };
  const early = await r.call('citizen', 'newcomer', weekBody);
  assert.equal(early.status, 403);
  ok(errorEnvelope, early.data, 'first-week goal locked');
  const firstGoal = { ...weekBody, goalId: 'kindle-2-sell' };
  const week = await post('newcomer', firstGoal);
  assert.ok(week.firstWeek.completed.includes('kindle-2-sell'));
  assert.deepEqual(await post('newcomer', firstGoal), week);
  const secondGoal = await post('newcomer', { action: 'first-week-complete', goalId: 'kindle-2-shift' }, randomUUID());
  assert.ok(secondGoal.firstWeek.completed.includes('kindle-2-shift'));

  const petitionBody = { action: 'government-petition', topic: 'food', requestId: randomUUID().toUpperCase() };
  assert.equal((await r.call('citizen', 'newcomer', petitionBody)).status, 403);
  r.setVerification('newcomer', { userId: 'newcomer', emailVerified: true, phoneVerified: true, phoneUnique: true, revoked: false, checkedAt: r.now, expiresAt: r.now + 600000 });
  const petition = await post('newcomer', petitionBody);
  assert.equal(petition.citizenship.politicalActionTaken, true);
  assert.deepEqual(await post('newcomer', { action: 'government-petition', topic: 'food' }, petitionBody.requestId), petition);

  const mealBody = { action: 'household-meal', requestId: randomUUID() };
  const meal = await post('newcomer', mealBody);
  assert.equal(meal.replayed, undefined);
  assert.equal(meal.capacity, decided.profile.capacity + 4);
  const replay = await post('newcomer', { action: 'household-meal' }, mealBody.requestId);
  assert.deepEqual(replay, { ...meal, replayed: true });
  const unavailable = await r.call('citizen', 'newcomer', { action: 'household-meal', requestId: randomUUID() });
  assert.equal(unavailable.status, 409);
  assert.equal(typeof unavailable.data.error, 'string');
  assert.ok(problems(response, unavailable.data).length > 0, 'unavailable meal passed as a success response');

  r.setFixtureEnv('HARIMU_PROTOCOL_HEADER_ENABLED', 'false');
  for (const body of [{ action: 'first-week-complete', goalId: 'kindle-2-sell' }, { action: 'government-petition', topic: 'food' }, { action: 'household-meal' }]) {
    const off = await r.call('citizen', 'newcomer', body, 'https://fixture.invalid', '', { 'Idempotency-Key': randomUUID() });
    assert.equal(off.status, 400, body.action);
    ok(errorEnvelope, off.data, `${body.action} header flag off`);
  }
  const anon = await r.call('citizen', null, decisionBody);
  assert.equal(anon.status, 401);
  ok(errorEnvelope, anon.data, 'anonymous');

  const badRequest = [
    {}, { action: 'enroll', nationId: 'kindle', expectedNationId: null },
    { action: 'commit-decision' }, { action: 'commit-decision', optionId: 3 },
    { action: 'first-week-complete', goalId: 'Unknown Goal' },
    { action: 'government-petition', topic: 'unknown' },
    { action: 'household-meal', requestId: 'not-a-uuid' }];
  for (const body of badRequest) assert.ok(problems(request, body).length > 0, `request passed validation: ${JSON.stringify(body)}`);
  const badResponse = [
    { error: 'Invalid request.' },
    { ...decided, profile: { ...decided.profile, displayName: 3 } },
    { ...week, firstWeek: { completed: [1] } },
    { ...petition, government: [] },
    { ...meal, replayed: false },
    { ...meal, extra: true }];
  for (const body of badResponse) assert.ok(problems(response, body).length > 0, 'invalid response passed validation');
});
