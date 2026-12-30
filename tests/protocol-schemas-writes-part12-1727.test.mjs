/** #1727: v1 HTTP JSON Schemas for gameplay POST writes part 12: citizen enroll, claim-work, commit-work and save-plan. Live handlers on SQLite and Postgres. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';

const read = name => JSON.parse(readFileSync(new URL(`../protocol/schemas/v1/http/${name}.json`, import.meta.url), 'utf8'));
const requestSchema = read('citizen-post-core-request');
const responseSchema = read('citizen-post-core-response');
const errorEnvelope = read('error-envelope');
const citizenGet = read('citizen');

function problems(s, v, path = '$', root = s) {
  const errors = [], fail = why => errors.push(`${path} ${why}`);
  if (s.$ref) return problems(root.$defs[s.$ref.replace('#/$defs/', '')], v, path, root);
  const isObject = v !== null && typeof v === 'object' && !Array.isArray(v);
  const typeOk = t => t === 'object' ? isObject : t === 'array' ? Array.isArray(v) : t === 'null' ? v === null
    : t === 'integer' ? Number.isInteger(v) : t === 'number' ? Number.isFinite(v) : typeof v === t;
  if (s.anyOf && !s.anyOf.some(sub => !problems(sub, v, path, root).length)) fail('anyOf');
  if (s.oneOf && s.oneOf.filter(sub => !problems(sub, v, path, root).length).length !== 1) fail('oneOf');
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
      if (s.properties && Object.hasOwn(s.properties, k)) errors.push(...problems(s.properties[k], v[k], `${path}.${k}`, root));
      else if (s.additionalProperties === false) errors.push(`${path}.${k} unexpected`);
    }
  }
  if (Array.isArray(v)) {
    if ((s.minItems !== undefined && v.length < s.minItems) || (s.maxItems !== undefined && v.length > s.maxItems)) fail('item count');
    if (s.items) v.forEach((item, i) => errors.push(...problems(s.items, item, `${path}[${i}]`, root)));
  }
  return errors;
}
const ok = (s, v, label) => assert.deepEqual(problems(s, v), [], `${label}: ${JSON.stringify(v).slice(0, 300)}`);

test('the part 12 citizen write schemas pin required lists and core field types', () => {
  assert.equal(requestSchema.$schema, 'https://json-schema.org/draft/2020-12/schema');
  assert.equal(responseSchema.$schema, 'https://json-schema.org/draft/2020-12/schema');
  assert.match(requestSchema.description, /enroll, claim-work, commit-work and save-plan only/);
  assert.match(responseSchema.description, /enroll, claim-work, commit-work and save-plan only/);
  assert.equal(requestSchema.oneOf.length, 4);
  assert.deepEqual(requestSchema.oneOf[0].required, ['action', 'nationId', 'expectedNationId']);
  assert.deepEqual(requestSchema.oneOf[1].required, ['action', 'shiftId']);
  assert.deepEqual(requestSchema.oneOf[2].required, ['action', 'workOrderId']);
  assert.deepEqual(requestSchema.oneOf[3].required, ['action']);
  assert.equal(requestSchema.oneOf[0].additionalProperties, true);
  assert.deepEqual(responseSchema.oneOf[0].required, ['ok', 'nationId', 'capacity', 'simulation', 'verification', 'government', 'citizenship', 'aurellePlan', 'korundPlan', 'economy', 'market', 'playerMarket']);
  assert.deepEqual(responseSchema.oneOf[1].required, ['ok', 'aurellePlan', 'shifts', 'capacity', 'economy', 'market', 'playerMarket']);
  assert.deepEqual(responseSchema.oneOf[2].required, ['ok', 'aurellePlan', 'shifts', 'economy', 'market', 'playerMarket']);
  assert.deepEqual(responseSchema.oneOf[3].required, ['ok', 'savedAt']);
  assert.equal(responseSchema.oneOf[0].properties.simulation.type, 'object');
  assert.deepEqual(responseSchema.oneOf[0].properties.government.type, ['object', 'null']);
  assert.deepEqual(citizenGet.properties.government.type, ['object', 'null']);
  assert.equal(responseSchema.oneOf[1].properties.shifts.type, 'array');
  assert.deepEqual(responseSchema.$defs.citizenship.required, ['enrolledAt', 'graceEndsAt', 'changesRemaining', 'politicalActionTaken', 'canChange', 'lockedReason']);
  assert.deepEqual(responseSchema.$defs.citizenship.properties.lockedReason.type, ['string', 'null']);
  assert.equal(responseSchema.$defs.citizenship.properties.enrolledAt.minimum, undefined);
  assert.equal(responseSchema.oneOf[3].properties.savedAt.minimum, undefined);
  assert.deepEqual(citizenGet.properties.profile.properties.displayName.type, ['string', 'null']);
});

for (const backend of ['sqlite', 'postgres']) test(`${backend}: live citizen core writes match the schemas`, async t => {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  const post = async (user, body, status = 200) => {
    ok(requestSchema, body, `citizen ${body.action} request`);
    const res = await r.call('citizen', user, body);
    assert.equal(res.status, status, `${body.action}: ${JSON.stringify(res.data)}`);
    if (status === 200) ok(responseSchema, res.data, `citizen ${body.action} response`);
    return res.data;
  };

  for (const body of [
    { action: 'enroll', nationId: 'kindle', expectedNationId: null },
    { action: 'claim-work', shiftId: 'shift' },
    { action: 'commit-work', workOrderId: 'harvest' },
    { action: 'save-plan', horizon: 'today', note: '', completedIds: [] },
  ]) {
    const signedOut = await r.call('citizen', null, body);
    assert.equal(signedOut.status, 401);
    ok(errorEnvelope, signedOut.data, `${body.action} signed out`);
  }

  const enrolled = await post('unnamed', { action: 'enroll', nationId: 'kindle', expectedNationId: null });
  assert.equal(enrolled.nationId, 'kindle');
  assert.equal(enrolled.citizenship.lockedReason, null);
  assert.equal((await r.db.prepare("SELECT display_name FROM citizens WHERE clerk_user_id='unnamed'").first()).display_name, null);
  const unnamedGet = await r.call('citizen', 'unnamed');
  assert.equal(unnamedGet.status, 200, JSON.stringify(unnamedGet.data));
  assert.equal(unnamedGet.data.profile.displayName, null);
  ok(citizenGet, unnamedGet.data, 'unnamed GET');
  const replayEnroll = await post('unnamed', { action: 'enroll', nationId: 'kindle', expectedNationId: 'kindle' });
  assert.equal(replayEnroll.nationId, 'kindle');

  r.setFixtureEnv('HARIMU_ENROLL_HOME_CITY_ENABLED', 'true');
  assert.equal((await post('homer', { action: 'enroll', nationId: 'kindle', expectedNationId: null, cityId: 'tarrek-foundry' })).nationId, 'kindle');

  const at = new Date(r.now).toISOString();
  await r.db.prepare("INSERT INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at) VALUES ('vale','hoarvale',NULL,18,1240,'Good standing',?,?)").bind(at, at).run();
  const vale = await post('vale', { action: 'enroll', nationId: 'hoarvale', expectedNationId: 'hoarvale' });
  assert.equal(vale.nationId, 'hoarvale');
  assert.equal(vale.government, null);

  const saved = await post('alice', { action: 'save-plan' });
  assert.equal(typeof saved.savedAt, 'string');
  await post('alice', { action: 'save-plan', horizon: 'today', note: 'harvest first', completedIds: ['capacity'] });
  await post('alice', { action: 'save-plan', horizon: 'week', note: '', completedIds: [] });

  const started = await post('alice', { action: 'commit-work', workOrderId: 'harvest' });
  assert.equal(started.capacity, 14);
  r.setNow(Date.parse(started.shifts[0].completesAt));
  const claimed = await post('alice', { action: 'claim-work', shiftId: started.shifts[0].id });
  assert.equal(claimed.shifts[0].claimedAt !== null, true);
  await post('alice', { action: 'claim-work', shiftId: started.shifts[0].id });

  await post('alice', { action: 'commit-work', workOrderId: 'harvest', quality: { skip: true } });
  const ticket = await r.call('citizen', 'bob', { action: 'quality-ticket', workOrderId: 'harvest' });
  assert.equal(ticket.status, 200, JSON.stringify(ticket.data));
  const { shiftAnswerKey } = await r.importModule('lib/shift-quality-key.ts');
  const { harvestQuestions } = await r.importModule('lib/shift-quality.ts');
  const answers = await shiftAnswerKey('fixture-shift-quality-secret-252', ticket.data.ticket.split('.')[0], harvestQuestions);
  const graded = await post('bob', { action: 'commit-work', workOrderId: 'harvest', quality: { ticket: ticket.data.ticket, answers } });
  assert.equal(graded.shifts[0].qualityPending, true);

  r.setFixtureEnv('HARIMU_SHIFT_SOFT_CAP_ENABLED', 'true');
  const capped = await post('unnamed', { action: 'commit-work', workOrderId: 'freight' });
  assert.equal(capped.shiftDay.cap, 3);
  r.setNow(Date.parse(capped.shifts[0].completesAt));
  assert.equal((await post('unnamed', { action: 'claim-work', shiftId: capped.shifts[0].id })).shiftDay.started, 1);

  const bad = (kind, v, label) => assert.ok(problems(kind === 'request' ? requestSchema : responseSchema, v).length > 0, `${label} passed validation`);
  bad('request', { action: 'enroll', nationId: 'kindle' }, 'enroll without expectedNationId');
  bad('request', { action: 'claim-work' }, 'claim without shiftId');
  bad('request', { action: 'commit-work', workOrderId: 'harvest', quality: { skip: true, answers: [0, 0, 0] } }, 'quality skip with answers');
  bad('request', { action: 'save-plan', horizon: 'month' }, 'unknown horizon');
  bad('request', { action: 'market-trade' }, 'action outside this slice');
  bad('response', { ok: true }, 'empty success');
  bad('response', { ...enrolled, extra: 1 }, 'extra enroll key');
  bad('response', { ok: true, savedAt: saved.savedAt, nationId: 'kindle' }, 'save-plan with enroll fields');
});
