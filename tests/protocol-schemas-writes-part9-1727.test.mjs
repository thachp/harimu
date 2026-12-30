/** #1727: v1 HTTP JSON Schemas for gameplay POST writes part 9: congregations and reports. Live handlers on SQLite and Postgres. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';

const read = name => JSON.parse(readFileSync(new URL(`../protocol/schemas/v1/http/${name}.json`, import.meta.url), 'utf8'));
const routes = ['congregations', 'reports'];
const schemas = Object.fromEntries(routes.map(r => [r, { request: read(`${r}-post-request`), response: read(`${r}-post-response`) }]));
const errorEnvelope = read('error-envelope');
const congregationsGet = read('congregations');
const gameDay = 7200 * 1000;

function problems(s, v, path = '$', root = s) {
  const errors = [], fail = why => errors.push(`${path} ${why}`);
  if (s.$ref) {
    const name = s.$ref.replace('#/$defs/', '');
    return problems(root.$defs[name], v, path, root);
  }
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
    if (s.maxItems !== undefined && v.length > s.maxItems) fail('maxItems');
    if (s.items) v.forEach((item, i) => errors.push(...problems(s.items, item, `${path}[${i}]`, root)));
  }
  return errors;
}
const ok = (s, v, label) => assert.deepEqual(problems(s, v), [], `${label}: ${JSON.stringify(v).slice(0, 300)}`);

test('the part 9 write schemas pin required lists and core field types', () => {
  for (const route of routes) {
    assert.equal(schemas[route].request.$schema, 'https://json-schema.org/draft/2020-12/schema');
    assert.equal(schemas[route].response.$schema, 'https://json-schema.org/draft/2020-12/schema');
  }
  assert.deepEqual(schemas.congregations.request.required, ['action']);
  assert.equal(schemas.congregations.request.additionalProperties, true);
  assert.deepEqual(schemas.congregations.request.properties.action.enum, ['join-congregation', 'leave-congregation', 'stand-for-officiant', 'stand-down', 'officiate']);
  assert.equal(schemas.congregations.request.properties.requestId.pattern, '^[A-Za-z0-9-]{8,64}$');
  assert.deepEqual(schemas.congregations.response.oneOf[0].required, ['ok', 'state']);
  assert.deepEqual(schemas.congregations.response.oneOf[1].required, ['ok', 'seated', 'state']);
  assert.deepEqual(schemas.congregations.response.$defs.panel.required, ['enabled', 'congregations', 'you', 'officiantChallengeGameDays', 'explanation']);
  assert.equal(schemas.congregations.response.$defs.panel.properties.congregations.items.properties.officiant.properties.sinceGameDay.minimum, undefined);
  assert.deepEqual(schemas.congregations.response.$defs.panel.properties.congregations.items.properties.officiant.properties.name.type, ['string', 'null']);
  assert.deepEqual(congregationsGet.properties.congregations.items.properties.officiant.properties.name.type, ['string', 'null']);
  assert.deepEqual(schemas.congregations.response.$defs.panel.properties.you.properties.congregationId.type, ['string', 'null']);
  assert.deepEqual(schemas.congregations.response.$defs.panel.properties.you.properties.changeBlockedReason.type, ['string', 'null']);
  assert.deepEqual(schemas.reports.request.$defs.note.type, ['string', 'null']);
  assert.equal(schemas.reports.request.oneOf.length, 5);
  assert.equal(schemas.reports.request.oneOf[0].additionalProperties, true);
  assert.deepEqual(schemas.reports.request.oneOf[0].required, ['targetKind', 'targetId', 'reasonId']);
  assert.deepEqual(schemas.reports.response.required, ['ok']);
  assert.equal(schemas.reports.response.additionalProperties, false);
  assert.equal(schemas.reports.response.properties.ok.const, true);
});

for (const backend of ['sqlite', 'postgres']) test(`${backend}: live congregation and report writes match the schemas`, async t => {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  const post = async (route, user, body, key, status = 200) => {
    ok(schemas[route].request, body, `${route} request`);
    const res = await r.call(route, user, body, 'https://fixture.invalid', '', key ? { 'Idempotency-Key': key } : {});
    assert.equal(res.status, status, `${route} ${body.action ?? body.targetKind}: ${JSON.stringify(res.data)}`);
    ok(schemas[route].response, res.data, `${route} response`);
    return res.data;
  };

  const congOff = await r.call('congregations', 'alice', { action: 'join-congregation', requestId: randomUUID() });
  assert.equal(congOff.status, 403);
  ok(errorEnvelope, congOff.data, 'congregations flag off');
  const reportsOff = await r.call('reports', 'alice', { targetKind: 'citizen-name', targetId: 'bob', reasonId: 'spam-other', requestId: randomUUID() });
  assert.equal(reportsOff.status, 404);
  ok(errorEnvelope, reportsOff.data, 'reports flag off');

  r.setFaith(true);
  r.setFixtureEnv('HARIMU_REPORTS_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_PROTOCOL_HEADER_ENABLED', 'true');
  for (const [route, body] of [['congregations', { action: 'join-congregation', requestId: randomUUID() }], ['reports', { targetKind: 'citizen-name', targetId: 'bob', reasonId: 'spam-other', requestId: randomUUID() }]]) {
    const signedOut = await r.call(route, null, body);
    assert.equal(signedOut.status, 401);
    ok(errorEnvelope, signedOut.data, `${route} signed out`);
  }

  const faith = async user => {
    const res = await r.call('faith', user, { action: 'choose-faith', faithId: 'kinward-rite', requestId: randomUUID() });
    assert.equal(res.status, 200, JSON.stringify(res.data));
  };
  await faith('alice'); await faith('bob');

  const joinId = randomUUID();
  const joined = await post('congregations', 'alice', { action: 'join-congregation' }, joinId);
  assert.equal(joined.state.you.congregationId, 'kinward-rite:forgehaven');
  assert.equal(joined.state.you.officiantOptIn, false);
  assert.equal((await post('congregations', 'alice', { action: 'join-congregation', requestId: joinId })).replay, true);

  const stood = await post('congregations', 'alice', { action: 'stand-for-officiant', requestId: randomUUID() });
  assert.equal(stood.seated, true);
  assert.equal(stood.state.you.isOfficiant, true);
  assert.ok(stood.state.congregations.find(c => c.id === 'kinward-rite:forgehaven').officiant);

  await post('congregations', 'bob', { action: 'join-congregation', requestId: randomUUID() });
  const challenged = await post('congregations', 'bob', { action: 'stand-for-officiant', requestId: randomUUID() });
  assert.equal(challenged.seated, false);

  const officiateId = randomUUID();
  const served = await post('congregations', 'alice', { action: 'officiate', requestId: officiateId });
  assert.equal(served.state.you.officiatedToday, true);
  assert.equal((await post('congregations', 'alice', { action: 'officiate', requestId: officiateId })).replay, true);

  const down = await post('congregations', 'alice', { action: 'stand-down', requestId: randomUUID() });
  assert.equal(down.state.you.officiantOptIn, false);
  assert.equal('seated' in down, false);

  r.setNow(r.now + gameDay);
  const left = await post('congregations', 'alice', { action: 'leave-congregation', requestId: randomUUID() });
  assert.equal(left.state.you.congregationId, null);
  const leaveId = randomUUID();
  const bobLeft = await post('congregations', 'bob', { action: 'leave-congregation', requestId: leaveId });
  assert.equal(bobLeft.state.you.congregationId, null);
  assert.equal(bobLeft.state.congregations.find(c => c.id === 'kinward-rite:forgehaven').officiant, null);
  assert.equal((await post('congregations', 'bob', { action: 'leave-congregation', requestId: leaveId })).replay, true);

  const enrolled = await r.call('citizen', 'unnamed', { action: 'enroll', nationId: 'kindle', expectedNationId: null });
  assert.equal(enrolled.status, 200, JSON.stringify(enrolled.data));
  assert.equal((await r.db.prepare("SELECT display_name FROM citizens WHERE clerk_user_id='unnamed'").first()).display_name, null);
  await faith('unnamed');
  await post('congregations', 'unnamed', { action: 'join-congregation', requestId: randomUUID() });
  const unnamedStood = await post('congregations', 'unnamed', { action: 'stand-for-officiant', requestId: randomUUID() });
  assert.equal(unnamedStood.seated, true);
  assert.equal(unnamedStood.state.congregations.find(c => c.id === 'kinward-rite:forgehaven').officiant.name, null);
  const unnamedGet = await r.call('congregations', 'unnamed');
  assert.equal(unnamedGet.status, 200, JSON.stringify(unnamedGet.data));
  assert.equal(unnamedGet.data.congregations.find(c => c.id === 'kinward-rite:forgehaven').officiant.name, null);
  ok(congregationsGet, unnamedGet.data, 'unnamed officiant GET');

  const messageId = randomUUID();
  const posted = await r.call('square', 'bob', { action: 'post', id: messageId, text: 'hello square', expectedNationId: 'kindle' });
  assert.equal(posted.status, 200, JSON.stringify(posted.data));
  const report = { targetKind: 'citizen-message', targetId: messageId, reasonId: 'hate-harassment', note: '  rude  ', requestId: randomUUID() };
  assert.deepEqual(await post('reports', 'alice', report, undefined, 201), { ok: true });
  assert.deepEqual(await post('reports', 'alice', report, undefined, 201), { ok: true });

  const headerId = randomUUID();
  assert.deepEqual(await post('reports', 'alice', { targetKind: 'citizen-name', targetId: 'bob', reasonId: 'spam-other', note: null }, headerId, 201), { ok: true });

  const notableId = randomUUID();
  const { ownerPrefix } = await r.importModule('lib/notables.ts');
  await r.db.prepare("INSERT INTO harimu_ai_reservations(request_id,utc_day,next_utc_day,model,reserved_micro,started_at,status) VALUES (?,'2026-10-22','2026-10-23','fixture',1,1,'finished')").bind((await ownerPrefix('alice')) + notableId).run();
  assert.deepEqual(await post('reports', 'alice', { targetKind: 'notable-reply', targetId: notableId, reasonId: 'ai-inappropriate', requestId: randomUUID() }, undefined, 201), { ok: true });

  const bad = (route, kind, v, label) => assert.ok(problems(schemas[route][kind], v).length > 0, `${route} ${label} passed validation`);
  bad('congregations', 'request', { action: 'join' }, 'unknown action');
  bad('congregations', 'request', { action: 'join-congregation', requestId: 'short' }, 'short requestId');
  bad('congregations', 'response', { ok: true }, 'missing state');
  bad('congregations', 'response', { ok: true, seated: true, replay: true, state: joined.state }, 'seated with replay');
  bad('reports', 'request', { targetKind: 'citizen-message', targetId: messageId, reasonId: 'ai-inappropriate' }, 'AI reason on a human message');
  bad('reports', 'request', { targetKind: 'citizen-message', targetId: 'bob', reasonId: 'spam-other' }, 'non-uuid message id');
  bad('reports', 'request', { targetKind: 'square-poster', targetId: 'poster', reasonId: 'spam-other' }, 'poster id without coordinates');
  bad('reports', 'response', { error: 'Invalid request.' }, 'error body');
  bad('reports', 'response', { ok: true, extra: 1 }, 'extra key');
});
