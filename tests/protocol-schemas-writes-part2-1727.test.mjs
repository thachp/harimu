/** #1727: v1 HTTP JSON Schemas for gameplay POST write routes part 2 (#1786 Idempotency-Key routes):
 *  POST /api/assembly, POST /api/army, POST /api/travel, POST /api/square. Request and 200 response schemas live in
 *  protocol/schemas/v1/http/<route>-post-{request,response}.json. Live handlers on SQLite and Postgres. No flag, no runtime change.
 *  Checker: the #1771 subset plus anyOf, oneOf, maxLength, minLength and uniqueItems. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { localRuntime as fixtureRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';

const routes = ['assembly', 'army', 'travel', 'square'];
const schema = (name, kind) => JSON.parse(readFileSync(new URL(`../protocol/schemas/v1/http/${name}-post-${kind}.json`, import.meta.url), 'utf8'));
const schemas = Object.fromEntries(routes.map(r => [r, { request: schema(r, 'request'), response: schema(r, 'response') }]));

const typeOk = (type, value) => {
  if (type === 'object') return value !== null && typeof value === 'object' && !Array.isArray(value);
  if (type === 'array') return Array.isArray(value);
  if (type === 'integer') return typeof value === 'number' && Number.isInteger(value);
  if (type === 'number') return typeof value === 'number' && Number.isFinite(value);
  if (type === 'null') return value === null;
  return typeof value === type;
};
function problems(s, value, path = '$') {
  const errors = [];
  if (s.anyOf && !s.anyOf.some(sub => problems(sub, value, path).length === 0)) errors.push(`${path} anyOf`);
  if (s.oneOf && s.oneOf.filter(sub => problems(sub, value, path).length === 0).length !== 1) errors.push(`${path} oneOf`);
  if ('const' in s && value !== s.const) errors.push(`${path} const`);
  if (s.enum && !s.enum.includes(value)) errors.push(`${path} enum`);
  const types = s.type === undefined ? null : (Array.isArray(s.type) ? s.type : [s.type]);
  if (types && !types.some(type => typeOk(type, value))) errors.push(`${path} type`);
  if (typeof value === 'number' && s.minimum !== undefined && value < s.minimum) errors.push(`${path} minimum`);
  if (typeof value === 'string') {
    if (s.pattern && !new RegExp(s.pattern).test(value)) errors.push(`${path} pattern`);
    if (s.maxLength !== undefined && value.length > s.maxLength) errors.push(`${path} maxLength`);
    if (s.minLength !== undefined && value.length < s.minLength) errors.push(`${path} minLength`);
  }
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    for (const key of s.required ?? []) if (!(key in value)) errors.push(`${path}.${key} required`);
    if (s.additionalProperties === false) for (const key of Object.keys(value)) if (!s.properties?.[key]) errors.push(`${path}.${key} unexpected`);
    for (const [key, sub] of Object.entries(s.properties ?? {})) if (key in value) errors.push(...problems(sub, value[key], `${path}.${key}`));
    if (s.additionalProperties && typeof s.additionalProperties === 'object') for (const key of Object.keys(value)) if (!s.properties?.[key]) errors.push(...problems(s.additionalProperties, value[key], `${path}.${key}`));
  }
  if (Array.isArray(value)) {
    if (s.minItems !== undefined && value.length < s.minItems) errors.push(`${path} minItems`);
    if (s.maxItems !== undefined && value.length > s.maxItems) errors.push(`${path} maxItems`);
    if (s.uniqueItems && new Set(value.map(v => JSON.stringify(v))).size !== value.length) errors.push(`${path} uniqueItems`);
    if (s.items) value.forEach((item, i) => errors.push(...problems(s.items, item, `${path}[${i}]`)));
  }
  return errors;
}
const ok = (s, value, label = '') => { const found = problems(s, value); assert.deepEqual(found, [], `${label}: ${found.join('; ')} ${JSON.stringify(value).slice(0, 280)}`); };
const bad = (s, value, label) => assert.ok(problems(s, value).length > 0, `${label} passed validation: ${JSON.stringify(value).slice(0, 200)}`);

const eligible = (r, u) => r.setVerification(u, { userId: u, emailVerified: true, phoneVerified: true, phoneUnique: true, revoked: false, checkedAt: r.now, expiresAt: r.now + 60000 });
async function fixture(t, backend) {
  const r = await fixtureRuntime({ backend, ballotPrivacyReady: true }); t.after(() => r.close());
  for (const u of ['alice', 'bob']) eligible(r, u);
  await r.call('world', null);
  const nowS = () => Math.floor(r.now / 1000);
  r.setFixtureEnv('HARIMU_KINDLE_ASSEMBLY_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_KINDLE_ASSEMBLY_OPEN_AT', String(nowS() - 3600)); // manual open: the Assembly window is open now
  r.setFixtureEnv('HARIMU_ARMIES_ENABLED', 'true'); r.setFixtureEnv('HARIMU_WAR_ENABLED', 'true');
  r.setTravel(true);
  await r.call('world', null);
  /** Send a body (and optional Idempotency-Key), and check the request against the route's request schema. */
  const post = async (route, user, body, key) => {
    ok(schemas[route].request, body, `${route} request`);
    return r.call(route, user, body, 'https://fixture.invalid', '', key === undefined ? {} : { 'Idempotency-Key': key });
  };
  const success = (route, res, label) => { assert.equal(res.status, 200, `${label}: ${JSON.stringify(res.data)}`); ok(schemas[route].response, res.data, label); return res.data; };
  const ownedNeighbour = async () => {
    const here = (await r.call('travel', 'alice')).data.location;
    const rows = (await r.db.prepare("SELECT x,y,owner FROM world_squares").all()).results;
    const near = rows.find(q => q.owner === 'kindle' && Math.max(Math.abs(q.x - here.x), Math.abs(q.y - here.y)) === 1);
    assert.ok(near, 'an adjacent Kindle-owned square');
    return { x: Number(near.x), y: Number(near.y) };
  };
  return { r, post, success, ownedNeighbour, nowS };
}

test('schema files: eight draft 2020-12 write schemas; responses closed, requests open to ignored extra keys', () => {
  for (const route of routes) {
    for (const kind of ['request', 'response']) {
      assert.equal(schemas[route][kind].$schema, 'https://json-schema.org/draft/2020-12/schema', `${route} ${kind}`);
      assert.equal('$id' in schemas[route][kind], false, `${route} ${kind} has no $id`);
    }
    assert.equal(schemas[route].response.additionalProperties, false, `${route} response closed`);
  }
});

for (const backend of ['sqlite', 'postgres']) test(`${backend}: live write requests and 200 responses match the schemas, including action variants, replays and Idempotency-Key`, async t => {
  const { r, post, success, ownedNeighbour } = await fixture(t, backend);
  // assembly: vote, replay carries alreadyRecorded, replay through Idempotency-Key only (GRAY 133 on)
  const assembly = (await r.call('assembly', 'alice')).data;
  assert.equal(assembly.status, 'open');
  const vote = { action: 'vote', electionId: assembly.id, requestId: randomUUID(), partyId: 'steady-hand' };
  assert.equal(success('assembly', await post('assembly', 'alice', vote), 'assembly vote').voted, true);
  assert.equal(success('assembly', await post('assembly', 'alice', vote), 'assembly replay').alreadyRecorded, true);
  r.setFixtureEnv('HARIMU_PROTOCOL_HEADER_ENABLED', 'true');
  const { requestId: voteId, ...voteNoId } = vote;
  assert.equal(success('assembly', await post('assembly', 'alice', voteNoId, voteId.toUpperCase()), 'assembly replay via Idempotency-Key').alreadyRecorded, true);
  r.setFixtureEnv('HARIMU_PROTOCOL_HEADER_ENABLED', undefined);

  // army: join, join replay, stance, leave, and join through Idempotency-Key only
  const unitId = (await r.call('army', 'alice')).data.army.unit.id;
  const join = { action: 'join', unitId, requestId: randomUUID() };
  const joined = success('army', await post('army', 'alice', join), 'army join');
  assert.equal(joined.army.member, true); assert.equal(joined.replayed, false);
  assert.equal(success('army', await post('army', 'alice', join), 'army join replay').replayed, true);
  assert.equal(success('army', await post('army', 'alice', { action: 'stance', stance: 'advance', requestId: randomUUID() }), 'army stance').army.stance, 'advance');
  const left = success('army', await post('army', 'alice', { action: 'leave', requestId: randomUUID() }), 'army leave');
  assert.equal(left.army.member, false); assert.equal(left.army.stance, null);
  r.setFixtureEnv('HARIMU_PROTOCOL_HEADER_ENABLED', 'true');
  const headerJoin = success('army', await post('army', 'alice', { action: 'join', unitId }, randomUUID()), 'army join via Idempotency-Key');
  assert.equal(headerJoin.army.member, true);
  r.setFixtureEnv('HARIMU_PROTOCOL_HEADER_ENABLED', undefined);

  // travel: start-travel, replay while travelling, start through Idempotency-Key only, replay after arrival
  const to = await ownedNeighbour();
  const travel = { action: 'start-travel', ...to, requestId: randomUUID() };
  const started = success('travel', await post('travel', 'alice', travel), 'travel start');
  assert.equal(started.state.traveling.to.x, to.x); assert.equal(started.replay, undefined);
  assert.equal(success('travel', await post('travel', 'alice', travel), 'travel replay').replay, true);
  r.setFixtureEnv('HARIMU_PROTOCOL_HEADER_ENABLED', 'true');
  const { requestId: travelId, ...travelNoId } = travel;
  assert.equal(success('travel', await post('travel', 'alice', travelNoId, travelId), 'travel replay via Idempotency-Key').replay, true);
  r.setFixtureEnv('HARIMU_PROTOCOL_HEADER_ENABLED', undefined);
  r.setNow(r.now + 3 * 86400 * 1000);
  for (const u of ['alice', 'bob']) eligible(r, u);
  const arrived = success('travel', await post('travel', 'alice', travel), 'travel replay after arrival');
  assert.equal(arrived.replay, true); assert.equal(arrived.state.location.x, to.x);

  // square: post, post replay, post through Idempotency-Key only, presence on and off, delete
  const id = randomUUID();
  const posted = success('square', await post('square', 'alice', { action: 'post', id, text: 'hello square', expectedNationId: 'kindle' }), 'square post');
  assert.equal(posted.messages.at(-1).id, id);
  success('square', await post('square', 'alice', { action: 'post', id, text: 'hello square', expectedNationId: 'kindle' }), 'square post replay');
  r.setNow(r.now + 11000);
  r.setFixtureEnv('HARIMU_PROTOCOL_HEADER_ENABLED', 'true');
  const headerId = randomUUID();
  const viaHeader = success('square', await post('square', 'alice', { action: 'post', text: 'from the header', expectedNationId: 'kindle' }, headerId), 'square post via Idempotency-Key');
  assert.equal(viaHeader.messages.at(-1).id, headerId);
  r.setFixtureEnv('HARIMU_PROTOCOL_HEADER_ENABLED', undefined);
  assert.equal(success('square', await post('square', 'alice', { action: 'presence', active: true }), 'square presence on').present >= 1, true);
  success('square', await post('square', 'bob', { action: 'presence', active: false, expectedNationId: 'kindle' }), 'square presence off');
  const deleted = success('square', await post('square', 'alice', { action: 'delete', id, expectedNationId: 'kindle' }), 'square delete');
  assert.equal(deleted.messages.some(m => m.id === id), false);
});

test('negative cases: invalid requests and responses fail their schema', async t => {
  const { r, post, success, ownedNeighbour } = await fixture(t, 'sqlite');
  const assembly = (await r.call('assembly', 'alice')).data;
  const vote = { action: 'vote', electionId: assembly.id, requestId: randomUUID(), partyId: 'open-ledger' };
  const assemblyRes = success('assembly', await post('assembly', 'alice', vote), 'assembly vote');
  const unitId = (await r.call('army', 'alice')).data.army.unit.id;
  const join = { action: 'join', unitId, requestId: randomUUID() };
  const armyRes = success('army', await post('army', 'alice', join), 'army join');
  const to = await ownedNeighbour();
  const travel = { action: 'start-travel', ...to, requestId: randomUUID() };
  const travelRes = success('travel', await post('travel', 'alice', travel), 'travel start');
  const squarePost = { action: 'post', id: randomUUID(), text: 'hello square', expectedNationId: 'kindle' };
  const squareRes = success('square', await post('square', 'bob', squarePost), 'square post');
  const clone = x => structuredClone(x);
  const mut = (x, f) => { const c = clone(x); f(c); return c; };
  const A = schemas.assembly, M = schemas.army, T = schemas.travel, Q = schemas.square;
  // requests
  bad(A.request, mut(vote, b => { b.action = 'abstain'; }), 'assembly unknown action');
  bad(A.request, mut(vote, b => { delete b.partyId; }), 'assembly without partyId');
  bad(A.request, mut(vote, b => { b.partyId = 'royalists'; }), 'assembly unknown party');
  bad(A.request, mut(vote, b => { delete b.electionId; }), 'assembly without electionId');
  bad(A.request, mut(vote, b => { b.requestId = '6ba7b810-9dad-11d1-80b4-00c04fd430c8'; }), 'assembly v1 requestId');
  bad(M.request, mut(join, b => { delete b.unitId; }), 'army join without unitId');
  bad(M.request, mut(join, b => { b.unitId = 'u'.repeat(65); }), 'army unitId over 64');
  bad(M.request, { action: 'stance', stance: 'retreat', requestId: randomUUID() }, 'army unknown stance');
  bad(M.request, { action: 'stance', requestId: randomUUID() }, 'army stance without stance');
  bad(M.request, { action: 'march', requestId: randomUUID() }, 'army unknown action');
  bad(M.request, { action: 'leave', requestId: 'short' }, 'army requestId too short');
  bad(M.request, { action: 'leave', requestId: 'has spaces here' }, 'army requestId with spaces');
  bad(T.request, mut(travel, b => { b.action = 'cancel-travel'; }), 'travel wrong action');
  bad(T.request, mut(travel, b => { b.x = 1.5; }), 'travel fractional x');
  bad(T.request, mut(travel, b => { delete b.y; }), 'travel without y');
  bad(T.request, mut(travel, b => { b.requestId = 'x'.repeat(65); }), 'travel requestId over 64');
  bad(Q.request, mut(squarePost, b => { delete b.expectedNationId; }), 'square post without expectedNationId');
  bad(Q.request, mut(squarePost, b => { delete b.text; }), 'square post without text');
  bad(Q.request, { action: 'delete', expectedNationId: 'kindle' }, 'square delete without id');
  bad(Q.request, { action: 'delete', id: 'not-a-uuid', expectedNationId: 'kindle' }, 'square delete with a bad id');
  bad(Q.request, { action: 'presence' }, 'square presence without active');
  bad(Q.request, { action: 'presence', active: 'yes' }, 'square presence active not boolean');
  bad(Q.request, mut(squarePost, b => { b.action = 'edit'; }), 'square unknown action');
  // responses
  bad(A.response, mut(assemblyRes, b => { delete b.ok; }), 'assembly response without ok');
  bad(A.response, mut(assemblyRes, b => { b.alreadyRecorded = false; }), 'assembly alreadyRecorded false');
  bad(A.response, mut(assemblyRes, b => { b.status = 'paused'; }), 'assembly unknown status');
  bad(A.response, mut(assemblyRes, b => { delete b.eligibility; }), 'assembly without eligibility');
  bad(A.response, mut(assemblyRes, b => { b.districts[0].seatsUp['steady-hand'] = -1; }), 'assembly negative seats');
  bad(A.response, mut(assemblyRes, b => { b.extra = 1; }), 'assembly response extra key');
  bad(A.response, { error: 'Sign in required.' }, 'assembly error body');
  bad(M.response, mut(armyRes, b => { delete b.replayed; }), 'army without replayed');
  bad(M.response, mut(armyRes, b => { b.army.stance = 'retreat'; }), 'army unknown stance');
  bad(M.response, mut(armyRes, b => { b.army.unit.strength = 10; }), 'army POST unit with GET-only strength');
  bad(M.response, mut(armyRes, b => { b.army.newcomerShield = {}; }), 'army POST with GET-only newcomerShield');
  bad(M.response, mut(armyRes, b => { b.army.member = 'yes'; }), 'army member not boolean');
  bad(T.response, mut(travelRes, b => { b.ok = false; }), 'travel ok false');
  bad(T.response, mut(travelRes, b => { b.replay = false; }), 'travel replay false');
  bad(T.response, mut(travelRes, b => { delete b.state.traveling.to.label; }), 'travel place without label');
  bad(T.response, mut(travelRes, b => { b.nationFoundationTruce = {}; }), 'travel POST with GET-only truce field');
  bad(T.response, mut(travelRes, b => { b.durationSeconds = -1; }), 'travel negative duration');
  bad(Q.response, mut(squareRes, b => { b.messages[0].mine = 'yes'; }), 'square mine not boolean');
  bad(Q.response, mut(squareRes, b => { delete b.present; }), 'square without present');
  bad(Q.response, mut(squareRes, b => { b.messages[0].userId = 'alice'; }), 'square message leaks userId');
  bad(Q.response, mut(squareRes, b => { delete b.reportsEnabled; }), 'square without reportsEnabled');
});

test('mutants: loosened or tightened write schemas are caught', () => {
  const tree = mutantTree();
  let caught = 0;
  try {
    for (const [file, from, to] of [
      ['protocol/schemas/v1/http/assembly-post-request.json', '"partyId": {"enum": ["steady-hand", "open-ledger", "dockside-builders"]}', '"partyId": {"type": "string"}'],
      ['protocol/schemas/v1/http/assembly-post-response.json', '"alreadyRecorded": {"const": true}', '"alreadyRecorded": {"const": false}'],
      ['protocol/schemas/v1/http/army-post-request.json', '"maxLength": 64', '"maxLength": 640'],
      ['protocol/schemas/v1/http/army-post-request.json', '"stance": {"enum": ["hold", "advance", "fall_back"]}', '"stance": {"type": "string"}'],
      ['protocol/schemas/v1/http/army-post-response.json', '"required": ["army", "replayed"]', '"required": ["army"]'],
      ['protocol/schemas/v1/http/travel-post-request.json', '"x": {"type": "integer"}', '"x": {"type": "number"}'],
      ['protocol/schemas/v1/http/travel-post-response.json', '"replay": {"const": true}', '"replay": {"const": false}'],
      ['protocol/schemas/v1/http/square-post-request.json', '"required": ["action", "id", "expectedNationId"]', '"required": ["action", "expectedNationId"]'],
      ['protocol/schemas/v1/http/square-post-response.json', '"additionalProperties": false,\n        "required": ["id", "handle", "body", "postedAt", "mine"]', '"additionalProperties": true,\n        "required": ["id", "handle", "body", "postedAt", "mine"]'],
    ]) {
      const restore = tree.mutate(file, from, to);
      try {
        const result = tree.run(['tests/protocol-schemas-writes-part2-1727.test.mjs'], 'negative cases');
        const output = `${result.stdout}${result.stderr}`;
        assert.doesNotMatch(output, /mutant did not apply|ERR_MODULE_NOT_FOUND/, `the mutant run itself failed: ${file}`);
        assert.notEqual(result.status, 0, `mutant survived: ${file} ${to}`);
        caught++;
      } finally { restore(); }
    }
  } finally { tree.close(); }
  assert.equal(caught, 9);
});
