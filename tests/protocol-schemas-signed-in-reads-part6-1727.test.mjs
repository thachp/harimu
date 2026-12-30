/** #1727: v1 HTTP JSON Schemas for signed-in player reads part 6. Live handlers only. No flag, no runtime change.
 *  Checker is the same JSON Schema subset as tests/protocol-schemas-signed-in-reads-part4-1727.test.mjs. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';

const read = file => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));
const names = ['primaries', 'canvassing', 'rallies', 'planks'];
const schemas = Object.fromEntries(names.map(name => [name, read(`protocol/schemas/v1/http/${name}.json`)]));
const errorOff = read('protocol/schemas/v1/http/error-envelope.json');
const eligible = (r, user) => r.setVerification(user, { userId: user, emailVerified: true, phoneVerified: true, phoneUnique: true, revoked: false, checkedAt: r.now, expiresAt: r.now + 60000 });

const typeOk = (type, value) => {
  if (type === 'object') return value !== null && typeof value === 'object' && !Array.isArray(value);
  if (type === 'array') return Array.isArray(value);
  if (type === 'integer') return typeof value === 'number' && Number.isInteger(value);
  if (type === 'number') return typeof value === 'number' && Number.isFinite(value);
  if (type === 'null') return value === null;
  return typeof value === type;
};
function problems(schema, value, path = '$') {
  const errors = [];
  if ('const' in schema && value !== schema.const) errors.push(`${path} const`);
  if (schema.enum && !schema.enum.includes(value)) errors.push(`${path} enum`);
  const types = schema.type === undefined ? null : (Array.isArray(schema.type) ? schema.type : [schema.type]);
  if (types && !types.some(type => typeOk(type, value))) errors.push(`${path} type`);
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) errors.push(`${path} minimum`);
    if (schema.maximum !== undefined && value > schema.maximum) errors.push(`${path} maximum`);
  }
  if (typeof value === 'string' && schema.pattern && !new RegExp(schema.pattern).test(value)) errors.push(`${path} pattern`);
  if (value !== null && typeof value === 'object' && !Array.isArray(value) && (schema.properties || schema.required || schema.additionalProperties === false)) {
    for (const key of schema.required ?? []) if (!(key in value)) errors.push(`${path}.${key} required`);
    if (schema.additionalProperties === false) for (const key of Object.keys(value)) if (!schema.properties?.[key]) errors.push(`${path}.${key} unexpected`);
    for (const [key, sub] of Object.entries(schema.properties ?? {})) if (key in value) errors.push(...problems(sub, value[key], `${path}.${key}`));
  }
  if (Array.isArray(value) && (schema.items || schema.prefixItems || schema.minItems !== undefined || schema.maxItems !== undefined)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push(`${path} minItems`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push(`${path} maxItems`);
    if (schema.prefixItems) schema.prefixItems.forEach((sub, i) => { if (i < value.length) errors.push(...problems(sub, value[i], `${path}[${i}]`)); });
    if (schema.items) value.forEach((item, i) => errors.push(...problems(schema.items, item, `${path}[${i}]`)));
  }
  return errors;
}
const ok = (schema, value) => { const found = problems(schema, value); assert.deepEqual(found, [], `${found.join('; ')} ${JSON.stringify(value).slice(0, 280)}`); };

test('the four signed-in read schemas pin required lists, types and closed objects', () => {
  for (const name of names) {
    assert.equal(schemas[name].$schema, 'https://json-schema.org/draft/2020-12/schema');
    assert.equal(schemas[name].additionalProperties, false);
  }
  const required = {
    primaries: ['enabled', 'nationId', 'id', 'scope', 'status', 'opensAt', 'closesAt', 'parties', 'hopefuls', 'yourParty', 'canChangeParty', 'voted', 'privacyReady', 'privacyReason', 'result', 'announcements', 'eligibility'],
    canvassing: ['enabled', 'member', 'partyId', 'partyName', 'candidate', 'district', 'cost', 'capacity', 'durationSeconds', 'today', 'visibility', 'eligibility'],
    rallies: ['rallies', 'eligible'],
    planks: ['planks', 'eligible'],
  };
  for (const [name, keys] of Object.entries(required)) assert.deepEqual(schemas[name].required, keys, name);
  assert.equal(schemas.primaries.properties.status.enum.join(','), 'waiting,open,closed');
  assert.deepEqual(schemas.primaries.properties.opensAt.type, ['integer', 'null']);
  assert.equal(schemas.primaries.properties.opensAt.minimum, undefined, 'a stored or derived instant stays unbounded');
  assert.equal(schemas.primaries.properties.closesAt.minimum, undefined);
  assert.deepEqual(schemas.primaries.properties.result.type, ['object', 'null']);
  assert.deepEqual(schemas.primaries.properties.hopefuls.items.required, ['id', 'partyId', 'name', 'platform', 'ai']);
  assert.deepEqual(schemas.canvassing.properties.today.type, ['object', 'null']);
  assert.equal(schemas.canvassing.properties.today.properties.startedAt.minimum, undefined);
  assert.equal(schemas.canvassing.properties.today.properties.stage.enum.join(','), 'active,ready,completed');
  assert.deepEqual(schemas.canvassing.properties.candidate.type, ['object', 'null']);
  assert.deepEqual(schemas.rallies.properties.rallies.items.required, ['id', 'candidateId', 'candidateName', 'cityId', 'cityName', 'startsAt', 'speech', 'humans', 'aiCrowd', 'crowd', 'attending']);
  assert.equal(schemas.rallies.properties.rallies.items.properties.startsAt.minimum, undefined);
  assert.equal(schemas.rallies.properties.rallies.items.properties.speech.properties.ai.const, true);
  assert.deepEqual(schemas.planks.properties.planks.required, ['party', 'planks', 'mine', 'max']);
  assert.deepEqual(schemas.planks.properties.planks.properties.party.type, ['object', 'null']);
  assert.equal(schemas.planks.properties.planks.properties.planks.items.properties.votes.type, 'integer');
  assert.ok(problems(schemas.primaries, { enabled: true, nationId: 'kindle', id: 'p', scope: null, status: 'waiting', opensAt: null, closesAt: null, parties: [], hopefuls: [], yourParty: null, canChangeParty: true, voted: false, privacyReady: false, privacyReason: 'x', result: null, announcements: [] }).some(e => e.includes('eligibility')));
  assert.ok(problems(schemas.primaries, { enabled: true, nationId: 'kindle', id: 'p', scope: null, status: 'tabloid', opensAt: null, closesAt: null, parties: [], hopefuls: [], yourParty: null, canChangeParty: true, voted: false, privacyReady: false, privacyReason: 'x', result: null, announcements: [], eligibility: { eligible: false, scope: 'tier1', reason: 'x', verification: { tier: 0, countedActionsEligible: false, status: 'unavailable', reason: 'x' } } }).some(e => e.includes('enum')));
  assert.ok(problems(schemas.canvassing, { enabled: true, member: false, partyId: null, partyName: null, candidate: null, district: { id: 'forgehaven', name: 'Forgehaven' }, cost: 2, capacity: 18, durationSeconds: 3600, today: null, visibility: [] }).some(e => e.includes('eligibility')));
  assert.ok(problems(schemas.canvassing, { enabled: true, member: false, partyId: null, partyName: null, candidate: null, district: { id: 'forgehaven', name: 'Forgehaven' }, cost: 2, capacity: '18', durationSeconds: 3600, today: null, visibility: [], eligibility: { eligible: false, scope: 'tier1', reason: 'x', verification: { tier: 0, countedActionsEligible: false, status: 'unavailable', reason: 'x' } } }).some(e => e.includes('capacity')));
  assert.ok(problems(schemas.rallies, { rallies: [] }).some(e => e.includes('eligible')));
  assert.ok(problems(schemas.rallies, { eligible: true, rallies: [{ id: 'r', candidateId: 'c', candidateName: 'C', cityId: 'forgehaven', cityName: 'Forgehaven', startsAt: '1', speech: { text: 't', ai: true }, humans: 0, aiCrowd: 40, crowd: 40, attending: false }] }).some(e => e.includes('startsAt')));
  assert.ok(problems(schemas.planks, { eligible: true }).some(e => e.includes('planks')));
  assert.ok(problems(schemas.planks, { eligible: true, planks: { party: null, planks: [{ key: 'k', card: 'c', votes: '0' }], mine: [], max: 3 } }).some(e => e.includes('votes')));
});

for (const backend of ['sqlite', 'postgres']) test(`${backend}: live signed-in reads match the v1 HTTP schemas`, async t => {
  const r = await localRuntime({ backend, ballotPrivacyReady: true }); t.after(() => r.close());
  eligible(r, 'alice'); eligible(r, 'bob');
  for (const route of ['primaries', 'canvassing']) {
    const off = await r.call(route);
    assert.equal(off.status, 404); assert.deepEqual(off.data, { enabled: false });
  }
  for (const route of ['rallies', 'planks']) {
    const off = await r.call(route);
    assert.equal(off.status, 404); ok(errorOff, off.data);
  }
  r.setFixtureEnv('HARIMU_PRIMARIES_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_CANVASSING_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_KINDLE_RALLIES_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_PLANK_VOTES_ENABLED', 'true');
  for (const route of names) {
    const signedOut = await r.call(route);
    assert.equal(signedOut.status, 401); ok(errorOff, signedOut.data);
  }

  const waiting = await r.call('primaries', 'alice');
  assert.equal(waiting.status, 200); ok(schemas.primaries, waiting.data);
  assert.equal(waiting.data.status, 'waiting'); assert.equal(waiting.data.result, null); assert.equal(waiting.data.yourParty, null);
  assert.ok(waiting.data.parties.length > 0); assert.ok(waiting.data.hopefuls.length > 0); assert.deepEqual(waiting.data.announcements, []);
  assert.equal((await r.call('primaries', 'alice', { action: 'join', partyId: 'steady-hand' })).status, 200);
  const nowS = Math.floor(r.now / 1000);
  r.setFixtureEnv('HARIMU_PRIMARIES_OPEN_AT', String(nowS));
  const open = await r.call('primaries', 'alice');
  ok(schemas.primaries, open.data); assert.equal(open.data.status, 'open'); assert.equal(open.data.yourParty, 'steady-hand'); assert.equal(typeof open.data.opensAt, 'number');
  const { hopefulIdsOf } = await r.importModule('lib/primaries-rules.ts');
  eligible(r, 'alice');
  const voted = await r.call('primaries', 'alice', { action: 'vote', electionId: open.data.id, requestId: randomUUID(), ranking: hopefulIdsOf('steady-hand') });
  assert.equal(voted.status, 200, JSON.stringify(voted.data));
  r.setNow(open.data.closesAt * 1000 + 1000); eligible(r, 'alice'); eligible(r, 'bob');
  const closed = await r.call('primaries', 'alice');
  ok(schemas.primaries, closed.data); assert.equal(closed.data.status, 'closed'); assert.equal(closed.data.voted, true);
  assert.ok(closed.data.announcements.length > 0); assert.equal(typeof closed.data.result.nominees['steady-hand'], 'string');
  const badPrimary = structuredClone(closed.data); delete badPrimary.eligibility.verification;
  assert.ok(problems(schemas.primaries, badPrimary).some(e => e.includes('verification')));
  badPrimary.eligibility = structuredClone(closed.data.eligibility); badPrimary.opensAt = '1';
  assert.ok(problems(schemas.primaries, badPrimary).some(e => e.includes('opensAt')));
  r.setFixtureEnv('HARIMU_KINDLE_VOTER_TENURE_ENABLED', 'true'); r.setDormancy(true);
  const tenure = await r.call('primaries', 'alice');
  ok(schemas.primaries, tenure.data); assert.equal(typeof tenure.data.eligibility.tenure.daysRemaining, 'number'); assert.equal(typeof tenure.data.eligibility.activity.eligible, 'boolean');

  const outsider = await r.call('canvassing', 'bob');
  assert.equal(outsider.status, 200); ok(schemas.canvassing, outsider.data);
  assert.equal(outsider.data.member, false); assert.equal(outsider.data.today, null); assert.ok(outsider.data.visibility.length > 0);
  await r.db.prepare('INSERT INTO party_members (clerk_user_id,party_id,joined_at) VALUES (?,?,?) ON CONFLICT(clerk_user_id) DO UPDATE SET party_id=excluded.party_id').bind('alice', 'steady-hand', Math.floor(r.now / 1000)).run();
  const member = await r.call('canvassing', 'alice');
  ok(schemas.canvassing, member.data); assert.equal(member.data.member, true); assert.equal(member.data.candidate.id, 'ines-varro'); assert.equal(member.data.today, null);
  eligible(r, 'alice');
  const started = await r.call('canvassing', 'alice', { action: 'start', requestId: randomUUID() });
  assert.equal(started.status, 200, JSON.stringify(started.data));
  const active = await r.call('canvassing', 'alice');
  ok(schemas.canvassing, active.data); assert.equal(active.data.today.stage, 'active'); assert.equal(active.data.today.completedAt, null);
  r.setNow((active.data.today.completesAt) * 1000); eligible(r, 'alice'); eligible(r, 'bob');
  assert.equal((await r.call('canvassing', 'alice', { action: 'complete', questId: active.data.today.id, requestId: randomUUID() })).status, 200);
  const done = await r.call('canvassing', 'alice');
  ok(schemas.canvassing, done.data); assert.equal(done.data.today.stage, 'completed'); assert.equal(typeof done.data.today.points, 'number');
  assert.ok(done.data.visibility.some(v => v.districts.some(d => d.points > 0)));
  const badCanvass = structuredClone(done.data); delete badCanvass.today.stage;
  assert.ok(problems(schemas.canvassing, badCanvass).some(e => e.includes('stage')));
  badCanvass.today = structuredClone(done.data.today); badCanvass.capacity = '16';
  assert.ok(problems(schemas.canvassing, badCanvass).some(e => e.includes('capacity')));

  const rallies = await r.call('rallies', 'alice');
  assert.equal(rallies.status, 200); ok(schemas.rallies, rallies.data);
  assert.equal(rallies.data.rallies.length, 3); assert.equal(rallies.data.rallies[0].attending, false); assert.equal(rallies.data.eligible, true);
  eligible(r, 'alice');
  assert.equal((await r.call('rallies', 'alice', { rallyId: rallies.data.rallies[0].id })).status, 200);
  const attended = await r.call('rallies', 'alice');
  ok(schemas.rallies, attended.data); assert.equal(attended.data.rallies[0].attending, true); assert.ok(attended.data.rallies[0].humans > 0);
  const badRally = structuredClone(attended.data); delete badRally.rallies[0].speech;
  assert.ok(problems(schemas.rallies, badRally).some(e => e.includes('speech')));
  badRally.rallies = structuredClone(attended.data.rallies); badRally.rallies[0].startsAt = '1';
  assert.ok(problems(schemas.rallies, badRally).some(e => e.includes('startsAt')));

  const emptyPlanks = await r.call('planks', 'bob');
  assert.equal(emptyPlanks.status, 200); ok(schemas.planks, emptyPlanks.data);
  assert.equal(emptyPlanks.data.planks.party, null); assert.deepEqual(emptyPlanks.data.planks.planks, []);
  const listed = await r.call('planks', 'alice');
  ok(schemas.planks, listed.data); assert.equal(listed.data.planks.party.id, 'steady-hand'); assert.ok(listed.data.planks.planks.length > 0);
  eligible(r, 'alice');
  assert.equal((await r.call('planks', 'alice', { action: 'upvote', pledgeKey: listed.data.planks.planks[0].key })).status, 200);
  const votedPlank = await r.call('planks', 'alice');
  ok(schemas.planks, votedPlank.data); assert.ok(votedPlank.data.planks.mine.length > 0); assert.ok(votedPlank.data.planks.planks[0].votes > 0);
  const badPlank = structuredClone(votedPlank.data); delete badPlank.planks.max;
  assert.ok(problems(schemas.planks, badPlank).some(e => e.includes('max')));
  badPlank.planks = structuredClone(votedPlank.data.planks); badPlank.planks.planks[0] = { ...badPlank.planks.planks[0], votes: '1' };
  assert.ok(problems(schemas.planks, badPlank).some(e => e.includes('votes')));
});
