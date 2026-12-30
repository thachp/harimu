/** #1727: v1 HTTP JSON Schemas for gameplay POST writes part 4: canvassing, primaries and notables. Live handlers on SQLite and Postgres. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';

const read = name => JSON.parse(readFileSync(new URL(`../protocol/schemas/v1/http/${name}.json`, import.meta.url), 'utf8'));
const routes = ['canvassing', 'primaries', 'notables'];
const schemas = Object.fromEntries(routes.map(r => [r, { request: read(`${r}-post-request`), response: read(`${r}-post-response`) }]));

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
  if (isObject && s.additionalProperties && typeof s.additionalProperties === 'object')
    for (const k of Object.keys(v)) if (!Object.hasOwn(s.properties ?? {}, k)) errors.push(...problems(s.additionalProperties, v[k], `${path}.${k}`));
  if (Array.isArray(v)) {
    if ((s.minItems !== undefined && v.length < s.minItems) || (s.maxItems !== undefined && v.length > s.maxItems)) fail('items length');
    if (s.uniqueItems && new Set(v.map(x => JSON.stringify(x))).size !== v.length) fail('uniqueItems');
    if (s.items) v.forEach((item, i) => errors.push(...problems(s.items, item, `${path}[${i}]`)));
  }
  return errors;
}
const ok = (s, v, label) => assert.deepEqual(problems(s, v), [], `${label}: ${JSON.stringify(v).slice(0, 300)}`);

for (const backend of ['sqlite', 'postgres']) test(`${backend}: live canvassing, primaries and notables writes match the schemas`, async t => {
  const r = await localRuntime({ backend, ballotPrivacyReady: true }); t.after(() => r.close());
  const post = async (route, user, body, key) => {
    r.setVerification(user, { userId: user, emailVerified: true, phoneVerified: true, phoneUnique: true, revoked: false, checkedAt: r.now, expiresAt: r.now + 60000 });
    ok(schemas[route].request, body, `${route} request`);
    const res = await r.call(route, user, body, 'https://fixture.invalid', '', key ? { 'Idempotency-Key': key } : {});
    assert.equal(res.status, 200, `${route}: ${JSON.stringify(res.data)}`);
    ok(schemas[route].response, res.data, `${route} response`);
    return res.data;
  };
  // Flag off: these bodies are not §8.1 error envelopes, so the live bodies are asserted directly.
  for (const route of ['canvassing', 'primaries']) {
    const off = await r.call(route, 'alice', { action: route === 'canvassing' ? 'start' : 'leave', requestId: randomUUID() });
    assert.equal(off.status, 404); assert.deepEqual(off.data, { enabled: false });
  }
  const ask = { notableId: 'kindle-journalist', topic: 'news' };
  const notablesOff = await r.call('notables', 'alice', { ...ask, requestId: randomUUID() });
  assert.equal(notablesOff.status, 503); assert.deepEqual(notablesOff.data, { status: 503, error: 'AI conversations are disabled. Authored topic examples remain available.' });

  r.setNow(((Math.floor(r.now / 86400000) + 1) * 86400 + 3600) * 1000);
  const now = () => Math.floor(r.now / 1000);
  for (const f of ['HARIMU_CANVASSING_ENABLED', 'HARIMU_PRIMARIES_ENABLED', 'HARIMU_PROTOCOL_HEADER_ENABLED']) r.setFixtureEnv(f, 'true');
  await r.call('citizen', 'alice'); await r.call('citizen', 'bob');

  // Primaries: join, repeated join, leave and rejoin before the primary opens.
  assert.equal((await post('primaries', 'alice', { action: 'join', partyId: 'steady-hand' })).changed, true);
  assert.equal((await post('primaries', 'alice', { action: 'join', partyId: 'steady-hand' })).changed, false);
  await post('primaries', 'alice', { action: 'leave' });
  await post('primaries', 'alice', { action: 'join', partyId: 'steady-hand' });

  // Canvassing: start through the header, replay, complete after the duration, complete again.
  const start = await post('canvassing', 'alice', { action: 'start' }, randomUUID());
  assert.equal(start.today.stage, 'active');
  r.setNow(r.now + start.durationSeconds * 1000);
  const complete = { action: 'complete', questId: start.today.id, requestId: randomUUID() };
  const completed = await post('canvassing', 'alice', complete);
  assert.equal(completed.today.stage, 'completed');
  assert.equal((await post('canvassing', 'alice', complete)).alreadyRecorded, true);
  await post('primaries', 'bob', { action: 'join', partyId: 'steady-hand' });
  const bodyStart = { action: 'start', requestId: randomUUID() };
  assert.equal((await post('canvassing', 'bob', bodyStart)).alreadyRecorded, false);
  assert.equal((await post('canvassing', 'bob', bodyStart)).alreadyRecorded, true);

  // Primaries: open, vote through the header, replay; later votes/leaves see the closed result.
  r.setFixtureEnv('HARIMU_PRIMARIES_OPEN_AT', String(now()));
  const view = (await r.call('primaries', 'alice')).data;
  const ranking = view.hopefuls.filter(h => h.partyId === 'steady-hand').map(h => h.id);
  const ballot = { action: 'vote', electionId: view.id, ranking };
  const ballotId = randomUUID();
  assert.equal((await post('primaries', 'alice', ballot, ballotId)).voted, true);
  assert.equal((await post('primaries', 'alice', { ...ballot, requestId: ballotId })).alreadyRecorded, true);
  assert.equal((await post('primaries', 'bob', { ...ballot, requestId: randomUUID() })).voted, true);

  // Notables: model reply, fallback, templates-only, muted persona.
  await r.call('world', null);
  const draft = JSON.stringify({ title: 'Public record', summary: 'The public ledger records settled work.', claims: ['completedShifts'] });
  let invalid = false;
  r.setFixtureAiBinding({ async run(model, input) {
    if (model.includes('llama-guard')) return { response: 'safe' };
    return { response: JSON.stringify(input).includes('Answer the question field') ? (invalid ? '{}' : draft) : 'supported' };
  } });
  r.setFixtureAiFlags({ notables: true });
  const modelAsk = { ...ask, requestId: randomUUID() };
  assert.equal((await post('notables', 'alice', modelAsk)).source, 'model');
  assert.equal((await r.call('notables', 'alice', modelAsk)).status, 409, 'a repeated inference request is refused');
  assert.equal((await post('notables', 'bob', { ...ask, question: 'How should I read the news?' }, randomUUID())).source, 'model');
  invalid = true;
  const fallback = await post('notables', 'alice', ask, randomUUID());
  assert.equal(fallback.source, 'authored');
  r.setFixtureEnv('HARIMU_AI_TEMPLATES_ONLY', 'all');
  assert.equal((await post('notables', 'alice', { ...ask, requestId: randomUUID() })).templatesOnly, true);
  r.setFixtureEnv('HARIMU_AI_TEMPLATES_ONLY', undefined);
  r.setFixtureEnv('HARIMU_AI_MUTED_PERSONAS', 'kindle-journalist');
  assert.equal((await post('notables', 'alice', { ...ask, requestId: randomUUID() })).personaMuted, true);

  r.setNow(r.now + 72 * 3600 * 1000);
  const closed = await post('primaries', 'alice', { ...ballot, requestId: ballotId });
  assert.equal(closed.status, 'closed'); assert.ok(closed.result);
  assert.equal((await post('primaries', 'alice', { action: 'leave' })).yourParty, null);

  const bad = (route, kind, v, label) => assert.ok(problems(schemas[route][kind], v).length > 0, `${route} ${label} passed validation`);
  bad('canvassing', 'request', { action: 'complete' }, 'complete without questId');
  bad('canvassing', 'request', { action: 'start', requestId: 'bad' }, 'bad requestId');
  bad('canvassing', 'response', { ...completed, capacity: 'full' }, 'text capacity');
  bad('primaries', 'request', { action: 'join', partyId: 'unknown' }, 'unknown party');
  bad('primaries', 'request', { ...ballot, ranking: [ranking[0], ranking[0], ranking[0]] }, 'duplicate ranking');
  bad('primaries', 'response', { ...closed, extra: 1 }, 'extra key');
  bad('notables', 'request', { ...ask, message: 'extra' }, 'extra key');
  bad('notables', 'request', { ...ask, topic: 'private' }, 'unknown topic');
  bad('notables', 'response', { status: 200, reply: 'x', source: 'unknown' }, 'unknown source');
});
