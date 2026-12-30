/** #1727: v1 HTTP JSON Schemas for gameplay POST writes part 21: POST /api/citizen korund-gray and quality groups. Live handlers on SQLite and Postgres. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';

const read = name => JSON.parse(readFileSync(new URL(`../protocol/schemas/v1/http/${name}.json`, import.meta.url), 'utf8'));
const request = read('citizen-post-korund-gray-request');
const response = read('citizen-post-korund-gray-response');
const qualityRequest = read('citizen-post-quality-request');
const qualityResponse = read('citizen-post-quality-response');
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
for (const backend of ['sqlite', 'postgres']) test(`${backend}: live Korund gray market and quality ticket writes match the schemas`, async t => {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  const post = async (user, body, key) => {
    ok(request, body, `${body.action} request`);
    const res = await r.call('citizen', user, body, 'https://fixture.invalid', '', key ? { 'Idempotency-Key': key } : {});
    assert.equal(res.status, 200, `${body.action}: ${JSON.stringify(res.data).slice(0, 500)}`);
    ok(response, res.data, `${body.action} response`);
    return res.data;
  };
  const refuse = async (user, body, status, reason, schema = response) => {
    const res = await r.call('citizen', user, body);
    assert.equal(res.status, status, `${body.action}: ${JSON.stringify(res.data).slice(0, 500)}`);
    if (reason) assert.equal(res.data.reason, reason);
    assert.ok(problems(schema, res.data).length > 0, `${body.action} error passed as a success response`);
    return res.data;
  };
  for (const [name, value] of Object.entries({
    HARIMU_PROTOCOL_HEADER_ENABLED: 'true', HARIMU_SHIFT_SOFT_CAP_ENABLED: 'false',
    HARIMU_GRAY_MARKET_ENABLED: 'false', HARIMU_GRAY_SEIZURE_ENABLED: 'false',
    HARIMU_SHIFT_QUALITY_SECRET: 'test-only-w21-quality-signing-value',
  })) r.setFixtureEnv(name, value);
  await r.db.prepare("UPDATE citizens SET nation_id='korund', display_name=NULL WHERE clerk_user_id='bob'").run();
  const at = new Date(r.now).toISOString();
  await r.db.prepare("INSERT INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at) VALUES ('carol','korund',NULL,18,0,'Good standing',?,?)").bind(at, at).run();

  const offer = { action: 'korund-gray-post-offer', amountMinor: 100, askRate: 110, requestId: randomUUID().toUpperCase() };
  const offerId = offer.requestId.toLowerCase();
  const accept = { action: 'korund-gray-accept-offer', offerId: offer.requestId, requestId: randomUUID() };

  // Disabled features return the citizen panel alongside the error, not the closed error envelope.
  for (const body of [offer, accept]) {
    const data = await refuse('bob', body, 404, 'disabled');
    assert.deepEqual(Object.keys(data).sort(), ['aurellePlan', 'capacity', 'error', 'korundPlan', 'ok', 'reason', 'shifts', 'status']);
    assert.deepEqual([data.status, data.ok, data.error], [404, false, 'Not found.']);
  }
  r.setFixtureEnv('HARIMU_GRAY_MARKET_ENABLED', 'true');
  await refuse('alice', offer, 403, 'korund_only');
  await refuse('alice', accept, 403, 'korund_only');
  await refuse('bob', offer, 409, 'insufficient_ln');
  await refuse('carol', accept, 404, 'no_offer');

  const shiftId = randomUUID();
  let res = await r.call('citizen', 'bob', { action: 'korund-start-work', requestId: shiftId });
  assert.equal(res.status, 200, JSON.stringify(res.data).slice(0, 500));
  r.setNow(r.now + 7200 * 1000);
  res = await r.call('citizen', 'bob', { action: 'korund-claim-work', shiftId });
  assert.equal(res.status, 200, JSON.stringify(res.data).slice(0, 500));

  const posted = await post('bob', offer);
  assert.equal(posted.replayed, undefined);
  assert.equal(posted.shiftDay, undefined);
  assert.deepEqual([posted.korundPlan.gray.myOffer.id, posted.korundPlan.gray.myOffer.amountMinor, posted.korundPlan.gray.myOffer.askRate], [offerId, 100, 110]);
  assert.deepEqual(await post('bob', { action: offer.action, amountMinor: 100, askRate: 110 }, offer.requestId), { ...posted, replayed: true });
  await refuse('bob', { ...offer, requestId: randomUUID() }, 409, 'offer_open');
  await refuse('bob', { action: accept.action, offerId, requestId: randomUUID() }, 409, 'own_offer');

  const accepted = await post('carol', accept);
  assert.equal(accepted.replayed, undefined);
  assert.equal(accepted.seizedMinor, undefined);
  assert.equal(accepted.notice, undefined);
  assert.equal(accepted.korundPlan.walletMinor, 100);
  assert.deepEqual(await post('carol', { action: accept.action, offerId }, accept.requestId), { ...accepted, replayed: true });

  // The seizure roll is seeded by the offer id; find an id that definitely triggers it.
  const { seizureRoll } = await r.importModule('lib/gray-seizure.ts');
  let seizedId = randomUUID();
  while (seizureRoll(seizedId) >= 0.01) seizedId = randomUUID();
  r.setFixtureEnv('HARIMU_SHIFT_SOFT_CAP_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_GRAY_SEIZURE_ENABLED', 'true');
  const second = await post('bob', { action: offer.action, amountMinor: 1, askRate: 1 }, seizedId);
  assert.equal(typeof second.shiftDay.started, 'number');
  const upper = await post('bob', { action: offer.action, amountMinor: 1, askRate: 1, requestId: seizedId });
  assert.equal(upper.replayed, true);
  await refuse('bob', { action: offer.action, amountMinor: 5000, askRate: 10000, requestId: randomUUID() }, 409, 'offer_open');
  const seizedAccept = { action: accept.action, offerId: seizedId, requestId: randomUUID() };
  const seized = await post('carol', seizedAccept);
  assert.equal(seized.seizedMinor, 1);
  assert.equal(typeof seized.notice, 'string');
  const seizedReplay = await post('carol', seizedAccept);
  assert.equal(seizedReplay.replayed, true);
  assert.equal(seizedReplay.seizedMinor, undefined);

  r.setFixtureEnv('HARIMU_PROTOCOL_HEADER_ENABLED', 'false');
  for (const body of [offer, accept]) {
    const { action } = body;
    const rest = { ...body };
    delete rest.requestId;
    const off = await r.call('citizen', 'bob', rest, 'https://fixture.invalid', '', { 'Idempotency-Key': randomUUID() });
    assert.equal(off.status, 400, action);
    ok(errorEnvelope, off.data, `${action} header flag off`);
  }

  const ticketBody = { action: 'quality-ticket', workOrderId: 'harvest' };
  const quality = async (user, body) => {
    ok(qualityRequest, body, 'quality request');
    const result = await r.call('citizen', user, body);
    assert.equal(result.status, 200, 'quality ticket status');
    ok(qualityResponse, result.data, 'quality response');
    return result.data;
  };
  const first = await quality('alice', ticketBody);
  const another = await quality('bob', { ...ticketBody, requestId: randomUUID() });
  assert.notEqual(first.ticket, another.ticket);
  const { harvestQuestions } = await r.importModule('lib/shift-quality.ts');
  const { redeemQualityTicket } = await r.importModule('lib/shift-quality-key.ts');
  assert.deepEqual(first.questions.map(q => q.prompt), harvestQuestions.map(q => q.prompt));
  first.questions.forEach((q, i) => assert.deepEqual([...q.options].sort(), [...harvestQuestions[i].options].sort()));
  assert.equal(await redeemQualityTicket('test-only-w21-quality-signing-value', 'alice', first.ticket), first.ticket.split('.')[0]);

  ok(errorEnvelope, await refuse('alice', { action: 'quality-ticket', workOrderId: 'other' }, 404, null, qualityResponse), 'no quality step');
  ok(errorEnvelope, await refuse(null, ticketBody, 401, null, qualityResponse), 'anonymous');
  r.setFixtureEnv('HARIMU_SHIFT_QUALITY_SECRET', undefined);
  ok(errorEnvelope, await refuse('alice', ticketBody, 503, null, qualityResponse), 'signing value missing');
  r.setFixtureEnv('HARIMU_SHIFT_QUALITY_SECRET', 'short');
  ok(errorEnvelope, await refuse('alice', ticketBody, 503, null, qualityResponse), 'signing value too short');

  const badRequest = [
    {}, { action: 'qa-test-nation', nationId: 'korund' },
    { ...offer, amountMinor: 0 }, { ...offer, amountMinor: 5001 }, { ...offer, amountMinor: 1.5 },
    { ...offer, askRate: 0 }, { ...offer, askRate: 10001 }, { ...offer, askRate: '110' },
    { ...accept, offerId: 'bad' }, { ...accept, amountMinor: 100 }, { ...accept, requestId: 'bad' }];
  for (const body of badRequest) assert.ok(problems(request, body).length > 0, `request passed validation: ${JSON.stringify(body)}`);
  for (const body of badRequest.slice(2)) await refuse('bob', body, 400);
  for (const body of [{}, { action: 'quality-ticket' }, { action: 'quality-ticket', workOrderId: 'other' }, { action: 'qa-test-nation', nationId: 'korund' }]) {
    assert.ok(problems(qualityRequest, body).length > 0, `quality request passed validation: ${JSON.stringify(body)}`);
  }
  for (const body of [{ error: 'Invalid request.' }, { ...posted, replayed: false }, { ...seized, seizedMinor: 0 }, { ...seized, notice: 1 }, { ...posted, extra: true }]) {
    assert.ok(problems(response, body).length > 0, 'invalid gray response passed validation');
  }
  for (const body of [{ error: 'Invalid request.' }, { ...first, ticket: 'unsigned' }, { ...first, questions: first.questions.slice(1) },
    { ...first, questions: [{ prompt: 'Question', options: [1, 2, 3] }, ...first.questions.slice(1)] }, { ...first, key: [1, 1, 2] }]) {
    assert.equal(problems(qualityResponse, body).length > 0, true, 'invalid quality response passed validation');
  }
});
