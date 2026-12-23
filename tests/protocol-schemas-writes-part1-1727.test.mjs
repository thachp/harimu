/** #1727: v1 HTTP JSON Schemas for the first four gameplay POST write routes (#1782 Idempotency-Key routes):
 *  POST /api/petitions, POST /api/election, POST /api/addresses, POST /api/city-chat. Request and 200 response schemas live in
 *  protocol/schemas/v1/http/<route>-post-{request,response}.json. Live handlers on SQLite and Postgres. No flag, no runtime change.
 *  Checker: the #1771 subset plus anyOf, oneOf, maxLength and uniqueItems. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { localRuntime as fixtureRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';

const routes = ['petitions', 'election', 'addresses', 'city-chat'];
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
  const r = await fixtureRuntime({ backend, ballotPrivacyReady: true, presidentialCalendar: true }); t.after(() => r.close());
  const now = Math.floor(r.now / 1000), iso = new Date(r.now).toISOString();
  for (let i = 0; i < 60; i++) { // enough weekly humans that a petition stays open for a second signer
    const id = `fixture-human-${i}`;
    await r.db.prepare("INSERT INTO citizens (clerk_user_id,nation_id,created_at,updated_at) VALUES (?,'kindle',?,?)").bind(id, iso, iso).run();
    await r.db.prepare("INSERT INTO civic_human_activity VALUES (?,?,'tier1-human-v1')").bind(id, now).run();
    eligible(r, id);
  }
  for (const u of ['alice', 'bob']) eligible(r, u);
  await r.call('world', null);
  r.setFixtureEnv('HARIMU_CITY_CHAT_ENABLED', 'true');
  /** Send a body (and optional Idempotency-Key), and check the request against the route's request schema. */
  const post = async (route, user, body, key) => {
    ok(schemas[route].request, body, `${route} request`);
    const res = await r.call(route, user, body, 'https://fixture.invalid', '', key === undefined ? {} : { 'Idempotency-Key': key });
    return res;
  };
  const success = (route, res, label) => { assert.equal(res.status, 200, `${label}: ${JSON.stringify(res.data)}`); ok(schemas[route].response, res.data, label); return res.data; };
  return { r, post, success };
}

test('schema files: eight draft 2020-12 write schemas; responses closed, requests open to ignored extra keys', () => {
  for (const route of routes) {
    for (const kind of ['request', 'response']) assert.equal(schemas[route][kind].$schema, 'https://json-schema.org/draft/2020-12/schema', `${route} ${kind}`);
    assert.equal(schemas[route].response.additionalProperties, false, `${route} response closed`);
  }
});

for (const backend of ['sqlite', 'postgres']) test(`${backend}: live write requests and 200 responses match the schemas, including action variants, replays and Idempotency-Key`, async t => {
  const { r, post, success } = await fixture(t, backend);
  // petitions: create, replay, sign by another citizen
  const create = { action: 'create', requestId: randomUUID(), title: 'Repair the public waterworks', demand: 'Publish an audited plan to repair the district waterworks.' };
  const created = success('petitions', await post('petitions', 'alice', create), 'petition create');
  assert.equal(created.petitions[0].id, create.requestId);
  success('petitions', await post('petitions', 'alice', create), 'petition create replay');
  const signed = success('petitions', await post('petitions', 'bob', { action: 'sign', requestId: randomUUID(), petitionId: create.requestId }), 'petition sign');
  assert.equal(signed.petitions[0].signatures, 2);
  // election: vote, replay carries alreadyRecorded
  const electionId = (await r.call('election', 'alice')).data.id;
  const vote = { action: 'vote', electionId, requestId: randomUUID(), ranking: ['mara-quell', 'ines-varro', 'tobin-achterberg'] };
  assert.equal(success('election', await post('election', 'alice', vote), 'election vote').voted, true);
  assert.equal(success('election', await post('election', 'alice', vote), 'election replay').alreadyRecorded, true);
  // addresses: react with the body requestId, then replay through Idempotency-Key only (GRAY 133 on)
  const addressId = (await r.call('addresses', 'alice')).data.addresses[0].id;
  const react = { action: 'react', requestId: randomUUID(), addressId, expectedNationId: 'kindle', reaction: 'agree' };
  assert.equal(success('addresses', await post('addresses', 'alice', react), 'address react').addresses[0].ownReaction, 'agree');
  r.setFixtureEnv('HARIMU_PROTOCOL_HEADER_ENABLED', 'true');
  const { requestId: reactId, ...reactNoId } = react;
  success('addresses', await post('addresses', 'alice', reactNoId, reactId.toUpperCase()), 'address react via Idempotency-Key');
  // city chat: post with body id, post through Idempotency-Key only, delete
  const cityId = (await r.call('city-chat', 'alice')).data.cityId;
  const posted = success('city-chat', await post('city-chat', 'alice', { action: 'post', id: randomUUID(), text: 'hello city', expectedCityId: cityId }), 'city chat post');
  assert.equal(posted.messages.at(-1).body, 'hello city');
  r.setNow(r.now + 11000);
  const headerId = randomUUID();
  const viaHeader = success('city-chat', await post('city-chat', 'alice', { action: 'post', text: 'from the header', expectedCityId: cityId }, headerId), 'city chat post via Idempotency-Key');
  assert.equal(viaHeader.messages.at(-1).id, headerId);
  const deleted = success('city-chat', await post('city-chat', 'alice', { action: 'delete', id: headerId }), 'city chat delete');
  assert.equal(deleted.messages.some(m => m.id === headerId), false);
});

test('negative cases: invalid requests and responses fail their schema', async t => {
  const { r, post, success } = await fixture(t, 'sqlite');
  const create = { action: 'create', requestId: randomUUID(), title: 'Repair the public waterworks', demand: 'Publish an audited plan to repair the district waterworks.' };
  const petitionRes = success('petitions', await post('petitions', 'alice', create), 'petition create');
  const electionId = (await r.call('election', 'alice')).data.id;
  const vote = { action: 'vote', electionId, requestId: randomUUID(), ranking: ['mara-quell', 'ines-varro', 'tobin-achterberg'] };
  const electionRes = success('election', await post('election', 'alice', vote), 'election vote');
  const addressId = (await r.call('addresses', 'alice')).data.addresses[0].id;
  const react = { action: 'react', requestId: randomUUID(), addressId, expectedNationId: 'kindle', reaction: 'agree' };
  const addressRes = success('addresses', await post('addresses', 'alice', react), 'address react');
  const cityId = (await r.call('city-chat', 'alice')).data.cityId;
  const chatPost = { action: 'post', id: randomUUID(), text: 'hello city', expectedCityId: cityId };
  const chatRes = success('city-chat', await post('city-chat', 'alice', chatPost), 'city chat post');
  const clone = x => structuredClone(x);
  const mut = (x, f) => { const c = clone(x); f(c); return c; };
  const P = schemas.petitions, E = schemas.election, A = schemas.addresses, C = schemas['city-chat'];
  // requests
  bad(P.request, mut(create, b => { b.action = 'withdraw'; }), 'petition unknown action');
  bad(P.request, mut(create, b => { delete b.demand; }), 'petition create without demand');
  bad(P.request, { action: 'sign', requestId: randomUUID() }, 'petition sign without petitionId');
  bad(P.request, { action: 'withdraw', requestId: randomUUID(), petitionId: randomUUID() }, 'petition sign-shaped body with unknown action');
  bad(P.request, mut(create, b => { b.requestId = '6ba7b810-9dad-11d1-80b4-00c04fd430c8'; }), 'petition v1 requestId');
  bad(P.request, mut(create, b => { b.requestId = 42; }), 'petition numeric requestId');
  bad(E.request, mut(vote, b => { b.ranking = ['mara-quell', 'ines-varro']; }), 'ballot with two ranks');
  bad(E.request, mut(vote, b => { b.ranking = ['mara-quell', 'mara-quell', 'ines-varro']; }), 'ballot with a duplicate rank');
  bad(E.request, mut(vote, b => { b.action = 'create'; }), 'election wrong action');
  bad(E.request, mut(vote, b => { delete b.electionId; }), 'election without electionId');
  bad(A.request, mut(react, b => { b.reaction = 'like'; }), 'reaction value');
  bad(A.request, mut(react, b => { b.addressId = 'a'.repeat(81); }), 'addressId over 80');
  bad(A.request, mut(react, b => { delete b.expectedNationId; }), 'reaction without expectedNationId');
  bad(C.request, mut(chatPost, b => { delete b.expectedCityId; }), 'post without expectedCityId');
  bad(C.request, { action: 'delete' }, 'delete without id');
  bad(C.request, mut(chatPost, b => { b.action = 'edit'; }), 'chat unknown action');
  // responses
  bad(P.response, mut(petitionRes, b => { delete b.ok; }), 'petition response without ok');
  bad(P.response, mut(petitionRes, b => { b.ok = false; }), 'petition response ok false');
  bad(P.response, mut(petitionRes, b => { b.petitions[0].status = 'pending'; }), 'petition unknown status');
  bad(P.response, mut(petitionRes, b => { b.extra = 1; }), 'petition response extra key');
  bad(P.response, { error: 'Sign in required.' }, 'petition error body');
  bad(E.response, mut(electionRes, b => { b.status = 'paused'; }), 'election unknown status');
  bad(E.response, mut(electionRes, b => { b.alreadyRecorded = false; }), 'election alreadyRecorded false');
  bad(E.response, mut(electionRes, b => { delete b.electionEligibility; }), 'election without eligibility');
  bad(A.response, mut(addressRes, b => { b.addresses[0].ownReaction = 'like'; }), 'address unknown ownReaction');
  bad(A.response, mut(addressRes, b => { b.reportsEnabled = false; }), 'address POST response with GET-only reportsEnabled');
  bad(C.response, mut(chatRes, b => { b.messages[0].mine = 'yes'; }), 'chat mine not boolean');
  bad(C.response, mut(chatRes, b => { delete b.cityId; }), 'chat without cityId');
  bad(C.response, mut(chatRes, b => { b.messages[0].userId = 'alice'; }), 'chat message leaks userId');
});

test('mutants: loosened or tightened write schemas are caught', () => {
  const tree = mutantTree();
  try {
    for (const [file, from, to] of [
      ['protocol/schemas/v1/http/petitions-post-response.json', '"ok": {"const": true}', '"ok": {"type": "boolean"}'],
      ['protocol/schemas/v1/http/petitions-post-request.json', '"action": {"const": "sign"}', '"action": {"type": "string"}'],
      ['protocol/schemas/v1/http/election-post-request.json', '"uniqueItems": true', '"uniqueItems": false'],
      ['protocol/schemas/v1/http/election-post-response.json', '"alreadyRecorded": {"const": true}', '"alreadyRecorded": {"const": false}'],
      ['protocol/schemas/v1/http/addresses-post-request.json', '"maxLength": 80', '"maxLength": 800'],
      ['protocol/schemas/v1/http/addresses-post-response.json', '"additionalProperties": false', '"additionalProperties": true'],
      ['protocol/schemas/v1/http/city-chat-post-request.json', '"required": ["action", "id"]', '"required": ["action"]'],
      ['protocol/schemas/v1/http/city-chat-post-response.json', '"additionalProperties": false,\n        "required": ["id", "handle", "body", "postedAt", "mine"]', '"additionalProperties": true,\n        "required": ["id", "handle", "body", "postedAt", "mine"]'],
    ]) {
      const restore = tree.mutate(file, from, to);
      try {
        const result = tree.run(['tests/protocol-schemas-writes-part1-1727.test.mjs'], 'negative cases');
        assert.notEqual(result.status, 0, `mutant survived: ${file} ${to}`);
        assert.doesNotMatch(`${result.stdout}${result.stderr}`, /mutant did not apply|ERR_MODULE_NOT_FOUND/, 'the mutant run itself failed');
      } finally { restore(); }
    }
  } finally { tree.close(); }
});
