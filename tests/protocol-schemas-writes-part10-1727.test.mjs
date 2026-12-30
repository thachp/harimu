/** #1727: v1 HTTP JSON Schemas for gameplay POST writes part 10: faith commands and holy-site pilgrimage/charity. Live handlers on SQLite and Postgres. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';

const read = name => JSON.parse(readFileSync(new URL(`../protocol/schemas/v1/http/${name}.json`, import.meta.url), 'utf8'));
const routes = ['faith', 'faith-holy-sites'];
const schemas = Object.fromEntries(routes.map(r => [r, { request: read(`${r}-post-request`), response: read(`${r}-post-response`) }]));
const errorEnvelope = read('error-envelope');
const DAY = 7200 * 1000;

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
      else if (s.additionalProperties && typeof s.additionalProperties === 'object') errors.push(...problems(s.additionalProperties, v[k], `${path}.${k}`));
    }
  }
  if (Array.isArray(v)) {
    if (s.maxItems !== undefined && v.length > s.maxItems) fail('maxItems');
    if (s.items) v.forEach((item, i) => errors.push(...problems(s.items, item, `${path}[${i}]`)));
  }
  return errors;
}
const ok = (s, v, label) => assert.deepEqual(problems(s, v), [], `${label}: ${JSON.stringify(v).slice(0, 300)}`);

for (const backend of ['sqlite', 'postgres']) test(`${backend}: live faith and holy-site writes match the schemas`, async t => {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  const endpoint = route => route === 'faith-holy-sites' ? 'faith/holy-sites' : route;
  const post = async (route, user, body, key) => {
    ok(schemas[route].request, body, `${route} request`);
    const res = await r.call(endpoint(route), user, body, 'https://fixture.invalid', '', key ? { 'Idempotency-Key': key } : {});
    assert.equal(res.status, 200, `${route} ${body.action ?? ''}: ${JSON.stringify(res.data)}`);
    ok(schemas[route].response, res.data, `${route} response`);
    return res.data;
  };
  const citizen = async (id, nation) => {
    const at = new Date(r.now).toISOString();
    await r.db.prepare("INSERT INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at) VALUES (?,?,?,18,0,'Good standing',?,?)").bind(id, nation, id, at, at).run();
  };

  const faithOut = await r.call('faith', null, { action: 'attend-worship', requestId: randomUUID() });
  assert.equal(faithOut.status, 401); ok(errorEnvelope, faithOut.data, 'faith signed out');
  const faithOff = await r.call('faith', 'alice', { action: 'attend-worship', requestId: randomUUID() });
  assert.equal(faithOff.status, 403); ok(errorEnvelope, faithOff.data, 'faith flag off');
  const sitesOff = await r.call('faith/holy-sites', 'alice', { action: 'charity', requestId: randomUUID() });
  assert.equal(sitesOff.status, 404); ok(errorEnvelope, sitesOff.data, 'holy-sites flag off');

  r.setFaith(true);
  r.setFixtureEnv('HARIMU_PROTOCOL_HEADER_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_RELIGIOUS_HARMONY_ENABLED', 'true');
  const sitesOut = await r.call('faith/holy-sites', null, { action: 'charity', requestId: randomUUID() });
  assert.equal(sitesOut.status, 401); ok(errorEnvelope, sitesOut.data, 'holy-sites signed out');

  const choose = { action: 'choose-faith', faithId: 'kinward-rite', requestId: randomUUID() };
  const chosen = await post('faith', 'alice', choose);
  assert.equal(chosen.state.faith.id, 'kinward-rite'); assert.equal(chosen.replay, undefined);
  assert.equal((await post('faith', 'alice', choose)).replay, true);

  const worship = { action: 'attend-worship', requestId: randomUUID() };
  const worshipped = await post('faith', 'alice', worship);
  assert.equal(typeof worshipped.completion, 'string'); assert.equal(worshipped.state.worship.worshippedToday, true);
  assert.equal((await post('faith', 'alice', worship)).replay, true);

  const muted = await post('faith', 'alice', { action: 'mute-missionaries', muted: true, requestId: randomUUID() });
  assert.equal(muted.state.missionary.muted, true);
  const headerMute = randomUUID();
  assert.equal((await post('faith', 'alice', { action: 'mute-missionaries', muted: false }, headerMute)).state.missionary.muted, false);

  const festival = chosen.state.festivals.find(f => f.faithId === 'kinward-rite');
  r.setNow(festival.gameDay * DAY + 1000);
  const join = { action: 'join-festival', festivalId: festival.id, requestId: randomUUID() };
  const joined = await post('faith', 'alice', join);
  assert.equal(joined.state.festivals.find(f => f.id === festival.id).joined, true);
  assert.equal((await post('faith', 'alice', join)).replay, true);

  await citizen('kai', 'korund');
  assert.equal((await post('faith', 'kai', { action: 'choose-faith', faithId: 'unaffiliated', hiddenFaithId: 'open-hand', requestId: randomUUID() })).state.hiddenFaith.id, 'open-hand');
  const quiet = { action: 'worship-underground', requestId: randomUUID() };
  assert.equal((await post('faith', 'kai', quiet)).state.underground.worshippedToday, true);
  assert.equal((await post('faith', 'kai', quiet)).replay, true);
  const noDuty = await r.call('faith', 'kai', { action: 'appeal-duty', requestId: randomUUID() });
  assert.equal(noDuty.status, 409); ok(errorEnvelope, noDuty.data, 'appeal without duty');

  for (let i = 0; i < 14; i++) {
    const day = await r.call('faith', 'alice', { action: 'attend-worship', requestId: randomUUID() });
    assert.equal(day.status, 200, JSON.stringify(day.data));
    r.setNow(r.now + DAY);
  }
  await citizen('ava', 'aurelle');
  await r.db.prepare("INSERT INTO citizen_faith (user_id,nation_id,faith_id,chosen_at,request_id) VALUES ('ava','aurelle','open-hand',?,?)").bind(Math.floor(r.now / 1000), randomUUID()).run();
  const ask = { action: 'request-mission', hostNation: 'aurelle', requestId: randomUUID() };
  const mission = await post('faith', 'alice', ask);
  const missionId = mission.state.missionary.mission.id;
  assert.equal((await post('faith', 'alice', ask)).replay, true);
  const accepted = await post('faith', 'alice', { action: 'accept-mission', requestId: randomUUID() });
  assert.equal(accepted.state.missionary.mission.status, 'traveling');
  const travel = (await r.importModule('lib/missionaries.ts')).missionTravelSeconds('kindle', 'aurelle');
  r.setNow(r.now + travel * 1000);
  const declined = await post('faith', 'ava', { action: 'answer-mission', missionId, answer: 'decline', requestId: randomUUID() });
  assert.equal(typeof declined.completion, 'string');

  const pilgrimage = { action: 'pilgrimage', siteId: 'hearth-of-first-names', requestId: randomUUID() };
  const gone = await post('faith-holy-sites', 'alice', pilgrimage);
  assert.equal(gone.outcome, 'granted'); assert.equal(gone.replayed, false);
  assert.equal((await post('faith-holy-sites', 'alice', pilgrimage)).replayed, true);
  const siteKey = randomUUID();
  assert.equal((await post('faith-holy-sites', 'bob', { action: 'pilgrimage', siteId: 'high-retreat' }, siteKey)).outcome, 'denied');
  assert.equal((await post('faith-holy-sites', 'bob', { action: 'pilgrimage', siteId: 'high-retreat' }, siteKey)).replayed, true);

  await post('faith', 'bob', { action: 'choose-faith', faithId: 'open-hand', requestId: randomUUID() });
  assert.equal((await r.call('congregations', 'bob', { action: 'join-congregation', requestId: randomUUID() })).status, 200);
  assert.equal((await r.call('congregations', 'bob', { action: 'stand-for-officiant', requestId: randomUUID() })).status, 200);
  const charity = { action: 'charity', requestId: randomUUID() };
  assert.equal((await post('faith-holy-sites', 'bob', charity)).outcome, 'given');
  assert.equal((await post('faith-holy-sites', 'bob', charity)).replayed, true);

  const bad = (route, kind, v, label) => assert.ok(problems(schemas[route][kind], v).length > 0, `${route} ${label} passed validation`);
  bad('faith', 'request', { action: 'choose-faith', requestId: randomUUID() }, 'choose without faithId');
  bad('faith', 'request', { action: 'join-festival', festivalId: 'Night', requestId: randomUUID() }, 'festivalId case');
  bad('faith', 'request', { action: 'answer-mission', missionId: 'mission-1', answer: 'maybe', requestId: randomUUID() }, 'unknown answer');
  bad('faith', 'request', { action: 'mute-missionaries', muted: 'yes', requestId: randomUUID() }, 'muted not boolean');
  bad('faith', 'request', { action: 'attend-worship', requestId: 'x' }, 'short requestId');
  bad('faith', 'request', { action: 'unknown', requestId: randomUUID() }, 'unknown action');
  bad('faith', 'response', { error: 'Sign in required.' }, 'error body');
  bad('faith', 'response', { ok: true }, 'missing state');
  bad('faith', 'response', { ...chosen, harmony: { line: 'x' } }, 'GET-only harmony');
  bad('faith-holy-sites', 'request', { action: 'pilgrimage', requestId: randomUUID() }, 'pilgrimage without siteId');
  bad('faith-holy-sites', 'request', { action: 'pilgrimage', siteId: 'prism-spire', requestId: randomUUID() }, 'unknown site');
  bad('faith-holy-sites', 'request', { action: 'charity', requestId: 'short' }, 'short requestId');
  bad('faith-holy-sites', 'response', { ok: true, act: 'pilgrimage', outcome: 'granted', siteId: 'hearth-of-first-names', nationId: 'aurelle' }, 'missing replayed');
  bad('faith-holy-sites', 'response', { error: 'Not found.' }, 'error body');
});
