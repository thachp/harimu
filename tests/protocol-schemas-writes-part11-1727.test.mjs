/** #1727: v1 HTTP JSON Schemas for gameplay POST writes part 11: army draft, party planks and rallies. Live handlers on SQLite and Postgres. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';

const read = name => JSON.parse(readFileSync(new URL(`../protocol/schemas/v1/http/${name}.json`, import.meta.url), 'utf8'));
const routes = ['army-draft', 'planks', 'rallies'];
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

for (const backend of ['sqlite', 'postgres']) test(`${backend}: live army draft, plank and rally writes match the schemas`, async t => {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  const endpoints = { 'army-draft': 'army/draft', planks: 'planks', rallies: 'rallies' };
  const post = async (route, user, body) => {
    ok(schemas[route].request, body, `${route} request`);
    const res = await r.call(endpoints[route], user, body);
    assert.equal(res.status, 200, `${route} ${body.action ?? ''}: ${JSON.stringify(res.data)}`);
    ok(schemas[route].response, res.data, `${route} response`);
    return res.data;
  };
  await r.call('citizen', 'alice'); await r.call('citizen', 'bob');
  const disabled = [
    ['army-draft', 'HARIMU_ARMIES_ENABLED', { action: 'open' }],
    ['planks', 'HARIMU_PLANK_VOTES_ENABLED', { action: 'upvote', pledgeKey: 'housing-public' }],
    ['rallies', 'HARIMU_KINDLE_RALLIES_ENABLED', { rallyId: 'rally-ines-varro-1' }]];
  for (const [route, f, body] of disabled) {
    r.setFixtureEnv(f, 'false');
    const off = await r.call(endpoints[route], 'alice', body);
    assert.equal(off.status, 404);
    ok(errorEnvelope, off.data, `${route} flag off`);
    r.setFixtureEnv(f, 'true');
  }
  r.setFixtureEnv('HARIMU_WAR_ENABLED', 'true');
  const verify = () => r.setVerification('alice', { userId: 'alice', emailVerified: true, phoneVerified: true, phoneUnique: true, revoked: false, checkedAt: r.now, expiresAt: r.now + 60000 });
  verify();

  assert.deepEqual(await post('army-draft', 'alice', { action: 'open' }), { drafted: null });
  await r.db.prepare("UPDATE citizens SET nation_id='korund' WHERE clerk_user_id='bob'").run();
  const old = new Date(r.now - 15 * 86400000).toISOString();
  await r.db.prepare("UPDATE citizens SET created_at=?, last_active_at=? WHERE clerk_user_id='bob'").bind(old, new Date(r.now).toISOString()).run();
  assert.deepEqual(await post('army-draft', 'bob', { action: 'open' }), { drafted: 1 });
  assert.deepEqual(await post('army-draft', 'bob', { action: 'open' }), { drafted: null });
  assert.deepEqual(await post('army-draft', 'bob', { action: 'stay' }), { stayed: true });
  r.setNow(r.now + 50400 * 1000);
  assert.deepEqual(await post('army-draft', 'bob', { action: 'open' }), { drafted: 0 });
  const at = new Date(r.now).toISOString();
  await r.db.prepare("INSERT INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at) VALUES ('nomad',NULL,'nomad',18,0,'Good standing',?,?)").bind(at, at).run();
  assert.deepEqual(await post('army-draft', 'nomad', { action: 'open' }), { drafted: null });

  verify();
  await r.db.prepare("INSERT INTO party_members (clerk_user_id,party_id,joined_at) VALUES ('alice','dockside-builders',?)").bind(Math.floor(r.now / 1000)).run();
  const up = { action: 'upvote', pledgeKey: 'housing-public' };
  const voted = await post('planks', 'alice', up);
  assert.deepEqual(voted.planks.mine, ['housing-public']);
  assert.deepEqual(voted.planks.planks.map(p => p.key).sort(), [...schemas.planks.request.properties.pledgeKey.enum].sort());
  assert.deepEqual(await post('planks', 'alice', up), voted);
  assert.deepEqual((await post('planks', 'alice', { ...up, action: 'withdraw' })).planks.mine, []);

  const listed = await r.call('rallies', 'alice');
  assert.equal(listed.status, 200, JSON.stringify(listed.data));
  const rallyId = listed.data.rallies[0].id;
  const attended = await post('rallies', 'alice', { rallyId });
  assert.equal(attended.rallies[0].attending, true);
  assert.deepEqual(await post('rallies', 'alice', { rallyId }), attended);

  const bad = (route, kind, v, label) => assert.ok(problems(schemas[route][kind], v).length > 0, `${route} ${label} passed validation`);
  for (const route of routes) {
    bad(route, 'request', {}, 'empty request');
    bad(route, 'response', { error: 'Invalid request.' }, 'error body');
  }
  bad('army-draft', 'request', { action: 'leave' }, 'unknown action');
  bad('army-draft', 'response', { drafted: -1 }, 'negative count');
  bad('planks', 'request', { action: 'upvote' }, 'missing pledgeKey');
  bad('planks', 'request', { action: 'upvote', pledgeKey: 'unknown' }, 'unknown plank');
  bad('planks', 'response', { ...voted, eligible: true }, 'GET-only eligible');
  bad('rallies', 'request', { rallyId: 3 }, 'numeric rallyId');
  bad('rallies', 'request', { rallyId: 'unknown' }, 'malformed rallyId');
});
