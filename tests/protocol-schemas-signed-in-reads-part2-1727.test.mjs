/** #1727: v1 HTTP JSON Schemas for signed-in player reads part 2. Live handlers only. No flag, no runtime change.
 *  Checker is the same JSON Schema subset as tests/protocol-schemas-public-reads-part2-1727.test.mjs. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';

const read = file => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));
const names = ['election', 'petitions', 'addresses', 'city-chat'];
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
    election: ['nationId', 'id', 'candidates', 'status', 'opensAt', 'closesAt', 'voted', 'result', 'privacyReady', 'privacyReason', 'electionEligibility', 'verification'],
    petitions: ['nationId', 'asOf', 'weeklyHumans', 'petitions', 'verification', 'cabinetResponses'],
    addresses: ['nationId', 'currentWeek', 'nextAddressAt', 'addresses', 'nextBeforeWeek', 'reportsEnabled'],
    'city-chat': ['nationId', 'cityId', 'messages', 'reportsEnabled'],
  };
  for (const [name, keys] of Object.entries(required)) assert.deepEqual(schemas[name].required, keys, name);
  assert.equal(schemas.election.properties.status.enum.join(','), 'waiting,open,closed');
  assert.deepEqual(schemas.election.properties.opensAt.type, ['integer', 'null']);
  assert.equal(schemas.election.properties.opensAt.minimum, undefined, 'a stored or derived instant stays unbounded');
  assert.deepEqual(schemas.election.properties.result.type, ['object', 'null']);
  assert.equal(schemas.election.properties.result.properties.rounds.items.properties.eliminated.type.join(','), 'string,null');
  assert.equal(schemas.election.properties.nextOpen.properties.at.minimum, undefined);
  assert.deepEqual(schemas.petitions.properties.petitions.items.required, ['id', 'title', 'demand', 'createdAt', 'expiresAt', 'weeklyHumans', 'threshold', 'signatures', 'signed', 'mine', 'status', 'reachedAt', 'response']);
  assert.deepEqual(schemas.petitions.properties.petitions.items.properties.reachedAt.type, ['integer', 'null']);
  assert.equal(schemas.petitions.properties.asOf.minimum, undefined);
  assert.equal(schemas.petitions.properties.petitions.items.properties.status.enum.join(','), 'collecting,expired,awaiting-response,responded');
  assert.deepEqual(schemas.addresses.properties.addresses.items.required, ['id', 'week', 'scheduledAt', 'publishedAt', 'leaderName', 'office', 'title', 'transcript', 'provenance', 'agree', 'disagree', 'ownReaction']);
  assert.deepEqual(schemas.addresses.properties.nextBeforeWeek.type, ['integer', 'null']);
  assert.equal(schemas.addresses.properties.addresses.items.properties.scheduledAt.minimum, undefined);
  assert.deepEqual(schemas['city-chat'].properties.messages.items.required, ['id', 'handle', 'body', 'postedAt', 'mine']);
  assert.equal(schemas['city-chat'].properties.messages.items.properties.postedAt.type, 'integer');
  assert.equal(schemas['city-chat'].properties.messages.items.properties.postedAt.minimum, undefined);
  assert.ok(problems(schemas.election, { nationId: 'kindle', id: 'e', candidates: [], status: 'waiting', opensAt: null, closesAt: null, voted: false, result: null, privacyReady: false, privacyReason: 'x', electionEligibility: { eligible: false, scope: 'tier1', reason: 'x' } }).some(e => e.includes('verification')));
  assert.ok(problems(schemas.election, { nationId: 'kindle', id: 'e', candidates: [{ id: 'a', name: 'A', platform: 'p' }, { id: 'b', name: 'B', platform: 'p' }, { id: 'c', name: 'C', platform: 'p' }], status: 'waiting', opensAt: '1', closesAt: null, voted: false, result: null, privacyReady: false, privacyReason: 'x', electionEligibility: { eligible: false, scope: 'tier1', reason: 'x' }, verification: { tier: 0, countedActionsEligible: false, status: 'unavailable', reason: 'x' } }).some(e => e.includes('opensAt')));
  assert.ok(problems(schemas.petitions, { nationId: 'kindle', asOf: 1, weeklyHumans: 0, petitions: [], verification: { tier: 0, countedActionsEligible: false, status: 'unavailable', reason: 'x' } }).some(e => e.includes('cabinetResponses')));
  assert.ok(problems(schemas.petitions, { nationId: 'kindle', asOf: 1, weeklyHumans: 0, petitions: [{ id: 'p', title: 't', demand: 'd', createdAt: 1, expiresAt: 2, weeklyHumans: 1, threshold: 1, signatures: 1, signed: true, mine: true, status: 'collecting', reachedAt: null }], verification: { tier: 0, countedActionsEligible: false, status: 'unavailable', reason: 'x' }, cabinetResponses: false }).some(e => e.includes('response')));
  assert.ok(problems(schemas.addresses, { nationId: 'kindle', currentWeek: 0, nextAddressAt: 1, addresses: [], reportsEnabled: false }).some(e => e.includes('nextBeforeWeek')));
  assert.ok(problems(schemas.addresses, { nationId: 'kindle', currentWeek: 0, nextAddressAt: 1, nextBeforeWeek: null, reportsEnabled: false, addresses: [{ id: 'a', week: 0, scheduledAt: 1, publishedAt: 1, leaderName: 'L', office: 'O', title: 'T', transcript: 'x', provenance: 'authored-poc', agree: 0, disagree: 0, ownReaction: 'maybe' }] }).some(e => e.includes('enum')));
  assert.ok(problems(schemas['city-chat'], { nationId: 'kindle', cityId: 'forgehaven', messages: [] }).some(e => e.includes('reportsEnabled')));
  assert.ok(problems(schemas['city-chat'], { nationId: 'kindle', cityId: 'forgehaven', reportsEnabled: false, messages: [{ id: 'm', handle: 'h', body: 'b', postedAt: '1', mine: true }] }).some(e => e.includes('postedAt')));
});

for (const backend of ['sqlite', 'postgres']) test(`${backend}: live signed-in reads match the v1 HTTP schemas`, async t => {
  const r = await localRuntime({ backend, presidentialCalendar: true, ballotPrivacyReady: true }); t.after(() => r.close());
  for (const route of ['election', 'petitions', 'addresses']) {
    const signedOut = await r.call(route);
    assert.equal(signedOut.status, 401); ok(errorOff, signedOut.data);
  }
  const chatOff = await r.call('city-chat');
  assert.equal(chatOff.status, 404); ok(errorOff, chatOff.data);
  r.setFixtureEnv('HARIMU_CITY_CHAT_ENABLED', 'true');
  const chatOut = await r.call('city-chat');
  assert.equal(chatOut.status, 401); ok(errorOff, chatOut.data);

  const waiting = await r.call('election', 'alice');
  assert.equal(waiting.status, 200); ok(schemas.election, waiting.data);
  assert.equal(waiting.data.status, 'waiting'); assert.equal(waiting.data.opensAt, null); assert.equal(waiting.data.result, null);
  assert.equal('certification' in waiting.data, false); assert.equal('nextOpen' in waiting.data, false);
  eligible(r, 'alice');
  const open = await r.call('election', 'alice');
  ok(schemas.election, open.data); assert.equal(open.data.status, 'open'); assert.equal(typeof open.data.opensAt, 'number');
  const { candidateIds } = await r.importModule('lib/elections.ts');
  const voted = await r.call('election', 'alice', { action: 'vote', electionId: open.data.id, requestId: randomUUID(), ranking: [...candidateIds] });
  assert.equal(voted.status, 200, JSON.stringify(voted.data));
  r.setNow(voted.data.closesAt * 1000 + 1000); eligible(r, 'alice');
  const closed = await r.call('election', 'alice');
  ok(schemas.election, closed.data); assert.equal(closed.data.status, 'closed'); assert.equal(closed.data.result.humanBallots, 1);
  assert.equal('turnout' in closed.data.result, false);
  const badEl = structuredClone(closed.data); delete badEl.verification;
  assert.ok(problems(schemas.election, badEl).some(e => e.includes('verification')));
  badEl.verification = structuredClone(closed.data.verification); badEl.result = { ...badEl.result, humanBallots: '1' };
  assert.ok(problems(schemas.election, badEl).some(e => e.includes('humanBallots')));
  r.setFixtureEnv('HARIMU_KINDLE_CERTIFICATION_ENABLED', 'true');
  const awaiting = await r.call('election', 'alice');
  ok(schemas.election, awaiting.data); assert.equal(awaiting.data.certification.state, 'awaiting'); assert.equal(typeof awaiting.data.result.turnout, 'string');
  r.setNow(r.now + 24 * 3600 * 1000); eligible(r, 'alice');
  r.setFixtureEnv('HARIMU_KINDLE_PRESIDENTIAL_NEXT_OPEN_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_KINDLE_VOTER_TENURE_ENABLED', 'true'); r.setDormancy(true);
  const certified = await r.call('election', 'alice');
  ok(schemas.election, certified.data);
  assert.equal(certified.data.certification.state, 'certified'); assert.equal(typeof certified.data.certification.transition.endsAt, 'number');
  assert.equal(certified.data.nextOpen.proposal, true); assert.equal(typeof certified.data.electionEligibility.tenure.daysRemaining, 'number');
  assert.equal(typeof certified.data.electionEligibility.activity.eligible, 'boolean');

  const emptyPets = await r.call('petitions', 'alice');
  assert.equal(emptyPets.status, 200); ok(schemas.petitions, emptyPets.data); assert.deepEqual(emptyPets.data.petitions, []);
  const created = await r.call('petitions', 'alice', { action: 'create', requestId: randomUUID(), title: 'Repair the public waterworks', demand: 'Publish an audited plan to repair the district waterworks.' });
  assert.equal(created.status, 200, JSON.stringify(created.data));
  const listed = await r.call('petitions', 'alice');
  ok(schemas.petitions, listed.data); assert.equal(listed.data.petitions[0].signed, true); assert.equal(listed.data.petitions[0].response, null);
  await r.recordCabinetResponse({ petitionId: listed.data.petitions[0].id, sessionAt: Math.floor(r.now / 1000), transcript: 'The Cabinet will publish the repair plan this week.' }, Math.floor(r.now / 1000));
  const responded = await r.call('petitions', 'bob');
  ok(schemas.petitions, responded.data); assert.equal(responded.data.petitions[0].status, 'responded'); assert.equal(typeof responded.data.petitions[0].response.at, 'number');
  const badPet = structuredClone(responded.data); delete badPet.petitions[0].status;
  assert.ok(problems(schemas.petitions, badPet).some(e => e.includes('status')));

  await r.call('world', null);
  const archive = await r.call('addresses', 'alice');
  assert.equal(archive.status, 200); ok(schemas.addresses, archive.data);
  assert.equal(archive.data.addresses[0].ownReaction, null); assert.equal(archive.data.nextBeforeWeek, null); assert.equal(archive.data.reportsEnabled, false);
  await r.call('addresses', 'alice', { action: 'react', requestId: randomUUID(), addressId: archive.data.addresses[0].id, expectedNationId: 'kindle', reaction: 'agree' });
  r.setFixtureEnv('HARIMU_REPORTS_ENABLED', 'true');
  const reacted = await r.call('addresses', 'alice');
  ok(schemas.addresses, reacted.data); assert.equal(reacted.data.addresses[0].ownReaction, 'agree'); assert.equal(reacted.data.reportsEnabled, true);
  const badAddr = structuredClone(reacted.data); badAddr.addresses[0] = { ...badAddr.addresses[0], agree: '1' };
  assert.ok(problems(schemas.addresses, badAddr).some(e => e.includes('agree')));

  const emptyChat = await r.call('city-chat', 'alice');
  assert.equal(emptyChat.status, 200); ok(schemas['city-chat'], emptyChat.data); assert.deepEqual(emptyChat.data.messages, []);
  const posted = await r.call('city-chat', 'alice', { action: 'post', id: randomUUID(), text: 'Forgehaven market opens at dawn', expectedCityId: emptyChat.data.cityId });
  assert.equal(posted.status, 200, JSON.stringify(posted.data));
  const chat = await r.call('city-chat', 'bob');
  ok(schemas['city-chat'], chat.data); assert.equal(chat.data.messages[0].mine, false); assert.equal(chat.data.reportsEnabled, true);
  const badChat = structuredClone(chat.data); delete badChat.messages[0].handle;
  assert.ok(problems(schemas['city-chat'], badChat).some(e => e.includes('handle')));
});
