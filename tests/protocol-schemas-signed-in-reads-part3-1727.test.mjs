/** #1727: v1 HTTP JSON Schemas for signed-in player reads part 3. Live handlers only. No flag, no runtime change.
 *  Checker is the same JSON Schema subset as tests/protocol-schemas-signed-in-reads-part1-1727.test.mjs. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';

const read = file => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));
const names = ['assembly', 'army', 'faith', 'travel'];
const schemas = Object.fromEntries(names.map(name => [name, read(`protocol/schemas/v1/http/${name}.json`)]));
const errorOff = read('protocol/schemas/v1/http/error-envelope.json');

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
  if (Array.isArray(value) && (schema.items || schema.minItems !== undefined || schema.maxItems !== undefined)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push(`${path} minItems`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push(`${path} maxItems`);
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
    assembly: ['enabled', 'nationId', 'id', 'scope', 'status', 'opensAt', 'closesAt', 'nextOpensAt', 'seats', 'districts', 'parties', 'yourDistrict', 'voted', 'privacyReady', 'privacyReason', 'result', 'headlines', 'eligibility'],
    army: ['army'],
    faith: ['enabled', 'supported', 'nationId', 'faith', 'hiddenFaith', 'options', 'devotion', 'worship', 'worshipBlockedReason', 'changeAvailableAt', 'changeBlockedReason', 'festivals', 'holiday', 'banEvents', 'missionary', 'underground', 'leaveCost', 'royalFavor', 'leaveBlockedReason'],
    travel: ['enabled', 'supported', 'location', 'traveling'],
  };
  for (const [name, keys] of Object.entries(required)) assert.deepEqual(schemas[name].required, keys, name);
  assert.deepEqual(schemas.army.properties.army.required, ['unit', 'member', 'stance']);
  assert.equal(schemas.assembly.properties.status.enum.join(','), 'waiting,open,closed');
  assert.deepEqual(schemas.assembly.properties.opensAt.type, ['integer', 'null']);
  assert.equal(schemas.assembly.properties.opensAt.minimum, undefined, 'a stored instant stays unbounded');
  assert.equal(schemas.assembly.properties.nextOpen.properties.at.minimum, undefined);
  assert.deepEqual(schemas.faith.properties.nationId.type, ['string', 'null']);
  assert.equal(schemas.faith.properties.festivals.items.properties.gameDay.minimum, undefined);
  assert.deepEqual(schemas.travel.properties.location.type, ['object', 'null']);
  assert.equal(schemas.travel.properties.traveling.properties.departedAt.minimum, undefined);
  assert.ok(problems(schemas.assembly, { enabled: true, nationId: 'kindle', id: 'a', scope: null, status: 'waiting', opensAt: null, closesAt: null, nextOpensAt: null, seats: { perDistrict: 6, up: 3 }, districts: [], parties: [], yourDistrict: { id: 'forgehaven', name: 'Forgehaven' }, voted: false, privacyReady: false, privacyReason: 'x', result: null, headlines: [] }).some(e => e.includes('eligibility')));
  assert.ok(problems(schemas.assembly, { enabled: true, nationId: 'kindle', id: 'a', scope: null, status: 'tabloid', opensAt: null, closesAt: null, nextOpensAt: null, seats: { perDistrict: 6, up: 3 }, districts: [], parties: [], yourDistrict: { id: 'forgehaven', name: 'Forgehaven' }, voted: false, privacyReady: false, privacyReason: 'x', result: null, headlines: [], eligibility: { eligible: false, scope: 'tier1', reason: 'x', verification: { tier: 0, countedActionsEligible: false, status: 'unavailable', reason: 'x' } } }).some(e => e.includes('enum')));
  assert.ok(problems(schemas.army, { army: { unit: { id: 'kindle-home-guard', name: 'Kindle Home Guard', officer: 'Captain Arden', memberCount: 0 }, member: false, stance: null } }).some(e => e.includes('openToVolunteers')));
  assert.ok(problems(schemas.army, { army: { unit: null, member: false, stance: 'charge' } }).some(e => e.includes('enum')));
  assert.ok(problems(schemas.faith, { enabled: false, supported: true, nationId: 'kindle', faith: { id: 'unaffiliated', name: 'Unaffiliated', chosen: false, chosenAt: null }, hiddenFaith: null, options: { public: [], hidden: [] }, devotion: { value: 0, max: 100, tier: null, explanation: 'x' }, worship: null, worshipBlockedReason: 'x', changeAvailableAt: null, changeBlockedReason: 'x', festivals: [], holiday: null, banEvents: [], missionary: null, underground: null, leaveCost: null, royalFavor: null }).some(e => e.includes('leaveBlockedReason')));
  assert.ok(problems(schemas.faith, { enabled: false, supported: true, nationId: 'kindle', faith: { id: 'unaffiliated', name: 'Unaffiliated', chosen: false, chosenAt: '1' }, hiddenFaith: null, options: { public: [], hidden: [] }, devotion: { value: 0, max: 100, tier: null, explanation: 'x' }, worship: null, worshipBlockedReason: 'x', changeAvailableAt: null, changeBlockedReason: 'x', festivals: [], holiday: null, banEvents: [], missionary: null, underground: null, leaveCost: null, royalFavor: null, leaveBlockedReason: null }).some(e => e.includes('chosenAt')));
  assert.ok(problems(schemas.travel, { enabled: false, supported: true, location: { x: 5, y: 4, cityId: 'forgehaven', label: 'Forgehaven' } }).some(e => e.includes('traveling')));
  assert.ok(problems(schemas.travel, { enabled: false, supported: true, location: { x: '5', y: 4, cityId: 'forgehaven', label: 'Forgehaven' }, traveling: null }).some(e => e.includes('x')));
});

for (const backend of ['sqlite', 'postgres']) test(`${backend}: live signed-in reads match the v1 HTTP schemas`, async t => {
  const r = await localRuntime({ backend, ballotPrivacyReady: true }); t.after(() => r.close());
  const assemblyOff = await r.call('assembly');
  assert.equal(assemblyOff.status, 404); assert.deepEqual(assemblyOff.data, { enabled: false });
  const armyOff = await r.call('army');
  assert.equal(armyOff.status, 404); ok(errorOff, armyOff.data);
  for (const route of ['faith', 'travel']) {
    const signedOut = await r.call(route);
    assert.equal(signedOut.status, 401); ok(errorOff, signedOut.data);
  }

  const faithOff = await r.call('faith', 'alice');
  assert.equal(faithOff.status, 200); ok(schemas.faith, faithOff.data);
  assert.equal(faithOff.data.enabled, false); assert.equal(faithOff.data.missionary, null); assert.equal('harmony' in faithOff.data, false);
  const travelOff = await r.call('travel', 'alice');
  assert.equal(travelOff.status, 200); ok(schemas.travel, travelOff.data);
  assert.equal(travelOff.data.enabled, false); assert.equal('foundationTruce' in travelOff.data, false);

  r.setFixtureEnv('HARIMU_KINDLE_ASSEMBLY_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_ARMIES_ENABLED', 'true'); r.setFixtureEnv('HARIMU_WAR_ENABLED', 'true');
  for (const route of ['assembly', 'army']) {
    const signedOut = await r.call(route);
    assert.equal(signedOut.status, 401); ok(errorOff, signedOut.data);
  }

  const waiting = await r.call('assembly', 'alice');
  assert.equal(waiting.status, 200); ok(schemas.assembly, waiting.data);
  assert.equal(waiting.data.status, 'waiting'); assert.equal(waiting.data.result, null); assert.equal('nextOpen' in waiting.data, false);
  const nowS = Math.floor(r.now / 1000);
  r.setFixtureEnv('HARIMU_KINDLE_CYCLE_START_AT', String(nowS));
  r.setFixtureEnv('HARIMU_KINDLE_ASSEMBLY_NEXT_OPEN_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_KINDLE_VOTER_TENURE_ENABLED', 'true'); r.setDormancy(true);
  const nextOpen = await r.call('assembly', 'alice');
  ok(schemas.assembly, nextOpen.data); assert.equal(nextOpen.data.nextOpen.proposal, true); assert.equal(typeof nextOpen.data.eligibility.tenure.daysRemaining, 'number');
  const badAssembly = structuredClone(nextOpen.data); delete badAssembly.eligibility.verification;
  assert.ok(problems(schemas.assembly, badAssembly).some(e => e.includes('verification')));
  badAssembly.eligibility = structuredClone(nextOpen.data.eligibility); badAssembly.opensAt = '1';
  assert.ok(problems(schemas.assembly, badAssembly).some(e => e.includes('opensAt')));

  const army = await r.call('army', 'alice');
  assert.equal(army.status, 200); ok(schemas.army, army.data);
  assert.equal(army.data.army.unit.id, 'kindle-home-guard'); assert.equal('strength' in army.data.army.unit, false);
  assert.equal(army.data.army.newcomerShield.proposal, true);
  r.setFixtureEnv('HARIMU_ARMY_DRILLS_ENABLED', 'true'); r.setFixtureEnv('HARIMU_ARMY_MAP_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_ARMY_SUPPLY_ENABLED', 'true'); r.setFixtureEnv('HARIMU_ARMY_QUARTERMASTER_ENABLED', 'true');
  const armyOn = await r.call('army', 'alice');
  ok(schemas.army, armyOn.data); assert.equal(typeof armyOn.data.army.unit.strength, 'number'); assert.equal(typeof armyOn.data.army.unit.supply.rangeSquares, 'number');
  const badArmy = structuredClone(armyOn.data); delete badArmy.army.unit.memberCount;
  assert.ok(problems(schemas.army, badArmy).some(e => e.includes('memberCount')));
  badArmy.army = structuredClone(armyOn.data.army); badArmy.army.unit.memberCount = '0';
  assert.ok(problems(schemas.army, badArmy).some(e => e.includes('memberCount')));

  r.setFaith(true);
  const faith = await r.call('faith', 'alice');
  assert.equal(faith.status, 200); ok(schemas.faith, faith.data);
  assert.equal(faith.data.enabled, true); assert.equal(faith.data.missionary.mission, null); assert.equal('harmony' in faith.data, false);
  const chose = await r.call('faith', 'alice', { action: 'choose-faith', faithId: 'kinward-rite', requestId: randomUUID() });
  assert.equal(chose.status, 200, JSON.stringify(chose.data));
  r.setFixtureEnv('HARIMU_RELIGIOUS_HARMONY_ENABLED', 'true');
  const faithOn = await r.call('faith', 'alice');
  ok(schemas.faith, faithOn.data); assert.equal(faithOn.data.worship.faithId, 'kinward-rite'); assert.equal(typeof faithOn.data.harmony.line, 'string');
  const badFaith = structuredClone(faithOn.data); delete badFaith.devotion.value;
  assert.ok(problems(schemas.faith, badFaith).some(e => e.includes('value')));
  badFaith.devotion = structuredClone(faithOn.data.devotion); badFaith.festivals[0] = { ...badFaith.festivals[0], joined: 'no' };
  assert.ok(problems(schemas.faith, badFaith).some(e => e.includes('joined')));

  r.setTravel(true);
  const travel = await r.call('travel', 'alice');
  assert.equal(travel.status, 200); ok(schemas.travel, travel.data);
  assert.equal(travel.data.location.cityId, 'forgehaven'); assert.equal(travel.data.traveling, null);
  const started = await r.call('travel', 'alice', { action: 'start-travel', x: travel.data.location.x + 1, y: travel.data.location.y, requestId: randomUUID() });
  assert.equal(started.status, 200, JSON.stringify(started.data));
  const moving = await r.call('travel', 'alice');
  ok(schemas.travel, moving.data); assert.equal(moving.data.location, null); assert.equal(typeof moving.data.traveling.secondsLeft, 'number');
  const badTravel = structuredClone(moving.data); delete badTravel.traveling.secondsLeft;
  assert.ok(problems(schemas.travel, badTravel).some(e => e.includes('secondsLeft')));
  badTravel.traveling = structuredClone(moving.data.traveling); badTravel.traveling.departedAt = '1';
  assert.ok(problems(schemas.travel, badTravel).some(e => e.includes('departedAt')));
});
