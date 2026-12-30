/** #1727: v1 HTTP JSON Schemas for gameplay POST writes part 7: city travel, home moves, news and civic rank sharing. Live handlers on SQLite and Postgres. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';

const read = name => JSON.parse(readFileSync(new URL(`../protocol/schemas/v1/http/${name}.json`, import.meta.url), 'utf8'));
const routes = ['city', 'city-home', 'news', 'citizen-civic-rank'];
const schemas = Object.fromEntries(routes.map(r => [r, { request: read(`${r}-post-request`), response: read(`${r}-post-response`) }]));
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

for (const backend of ['sqlite', 'postgres']) test(`${backend}: live city, home, news and civic rank writes match the schemas`, async t => {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  const flag = (f, v = 'true') => r.setFixtureEnv(f, v);
  const post = async (route, user, body, key) => {
    ok(schemas[route].request, body, `${route} request`);
    const endpoint = route === 'citizen-civic-rank' ? 'citizen/civic-rank' : route;
    const res = await r.call(endpoint, user, body, 'https://fixture.invalid', '', key ? { 'Idempotency-Key': key } : {});
    assert.equal(res.status, 200, `${route} ${body.action ?? ''}: ${JSON.stringify(res.data)}`);
    ok(schemas[route].response, res.data, `${route} response`);
    return res.data;
  };
  await r.call('citizen', 'alice'); await r.call('citizen', 'bob');
  const disabled = [['city-home', 'HARIMU_HOME_CITY_MOVE_ENABLED', { cityId: 'tarrek-foundry', requestId: randomUUID() }],
    ['news', 'HARIMU_KINDLE_NEWSPAPERS_ENABLED', { action: 'found-paper', name: 'Morning Paper', requestId: randomUUID() }],
    ['citizen-civic-rank', 'HARIMU_RANK_BRAG_ENABLED', { action: 'share-rank', id: randomUUID() }]];
  for (const [route, f, body] of disabled) {
    flag(f, 'false');
    const off = await r.call(route === 'citizen-civic-rank' ? 'citizen/civic-rank' : route, 'alice', body);
    assert.equal(off.status, 404);
    ok(errorEnvelope, off.data, `${route} flag off`);
    flag(f);
  }
  for (const f of ['HARIMU_PROTOCOL_HEADER_ENABLED', 'HARIMU_INTERNAL_PERMIT_ENABLED', 'HARIMU_AURELLE_BROADSHEETS_ENABLED',
    'HARIMU_KORUND_STATE_MEDIA_WRITERS_ENABLED', 'HARIMU_CIVIC_RANK_ENABLED', 'HARIMU_CITY_CHAT_ENABLED']) flag(f);

  flag('HARIMU_TRAVEL_ENABLED', 'false');
  const instant = await post('city', 'alice', { action: 'travel', cityId: 'tarrek-foundry' });
  assert.equal(instant.currentCityId, 'tarrek-foundry');
  assert.equal(instant.homeCityId, 'forgehaven');
  flag('HARIMU_CITY_TIER_UNLOCKS_ENABLED'); flag('HARIMU_REPORTS_ENABLED');
  assert.equal((await post('city', 'alice', { action: 'travel', cityId: 'forgehaven' })).reportsEnabled, true);

  await r.db.prepare("INSERT INTO citizen_economy_events (id,clerk_user_id,kind,item,quantity_delta,wallet_delta,occurred_at) VALUES (?,?,'sell','fixture-cash',-1,?,1)")
    .bind(randomUUID(), 'alice', 5000).run();
  const move = { cityId: 'tarrek-foundry', requestId: randomUUID() };
  assert.equal((await post('city-home', 'alice', move)).replayed, false);
  r.setNow(r.now + 1000);
  assert.equal((await post('city-home', 'alice', move)).replayed, true);

  const paper = { action: 'found-paper', name: 'Morning Paper', requestId: randomUUID() };
  const founded = await post('news', 'alice', paper);
  assert.deepEqual(await post('news', 'alice', paper), founded);
  await post('news', 'alice', { action: 'publish', headline: 'City news', paragraphs: ['First paragraph.', 'Second paragraph.'] }, randomUUID());

  const iso = ms => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
  for (let i = 0; i < 3; i++) await r.db.prepare("INSERT INTO work_shifts (id,clerk_user_id,work_order_id,order_name,output,capacity_spent,started_at,completes_at,claimed_at) VALUES (?,'alice','harvest','Harvest','food',1,?,?,?)")
    .bind(`w7-${i}`, iso(r.now - 7200000), iso(r.now - 3600000), iso(r.now - 1000)).run();
  const share = { action: 'share-rank', id: randomUUID() };
  const shared = await post('citizen-civic-rank', 'alice', share);
  assert.deepEqual(await post('citizen-civic-rank', 'alice', share), shared);
  r.setNow(r.now + 11000);
  await post('citizen-civic-rank', 'alice', { action: 'share-rank' }, randomUUID());

  flag('HARIMU_TRAVEL_ENABLED');
  const journey = { action: 'travel', cityId: 'ashby-crossing' }, journeyKey = randomUUID();
  const started = await post('city', 'alice', journey, journeyKey);
  assert.equal(started.timed, true);
  assert.equal((await post('city', 'alice', journey, journeyKey)).replay, true);

  await r.db.prepare("UPDATE citizens SET nation_id='aurelle' WHERE clerk_user_id='bob'").run();
  await post('news', 'bob', { action: 'found-paper', name: 'Court Letters' }, randomUUID());
  await post('news', 'bob', { action: 'publish', headline: 'Court news', paragraphs: ['One paragraph.'], requestId: randomUUID() });

  r.setNow(r.now + 86400000);
  await r.db.prepare("UPDATE citizens SET nation_id='korund' WHERE clerk_user_id='bob'").run();
  flag('HARIMU_TRAVEL_ENABLED', 'false');
  const permit = { action: 'request-permit', cityId: 'strova-mines', requestId: randomUUID() };
  assert.equal((await post('city-home', 'bob', permit)).permit.status, 'pending');
  r.setNow(r.now + 61000);
  const granted = await post('city-home', 'bob', permit);
  assert.equal(granted.permit.status, 'granted');
  assert.equal(granted.permit.requestId, permit.requestId);
  assert.equal(granted.replayed, true);
  const filed = { action: 'file-state-media', entryId: 'ksm-holds' }, fileKey = randomUUID();
  const article = await post('news', 'bob', filed, fileKey);
  assert.equal(article.article.requestId, fileKey);
  assert.deepEqual(await post('news', 'bob', filed, fileKey), article);

  const bad = (route, kind, v, label) => assert.ok(problems(schemas[route][kind], v).length > 0, `${route} ${label} passed validation`);
  bad('city', 'request', { action: 'travel' }, 'travel without cityId');
  bad('city', 'request', { action: 'travel', cityId: 'forgehaven', requestId: 'x' }, 'short requestId');
  bad('city', 'response', { ...instant, foundationTruce: {} }, 'GET-only foundation truce');
  bad('city-home', 'request', { cityId: 3 }, 'numeric cityId');
  bad('city-home', 'response', { ok: true, replayed: false }, 'incomplete result');
  bad('news', 'request', { action: 'publish', headline: 'News', paragraphs: [] }, 'no paragraphs');
  bad('news', 'request', { action: 'publish', headline: 'News', paragraphs: ['a', 'b', 'c'] }, 'three paragraphs');
  bad('news', 'request', { ...filed, text: 'free text' }, 'extra state media key');
  bad('news', 'response', { error: 'Invalid request.' }, 'error body');
  bad('citizen-civic-rank', 'request', { action: 'share-rank', id: 'nope' }, 'invalid id');
  bad('citizen-civic-rank', 'response', { ...shared, userId: 'alice' }, 'leaked userId');
});
