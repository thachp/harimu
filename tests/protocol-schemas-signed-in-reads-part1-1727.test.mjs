/** #1727: v1 HTTP JSON Schemas for the first four signed-in player reads. Live handlers only. No flag, no runtime change.
 *  Checker is the same JSON Schema subset as tests/protocol-schemas-public-reads-1727.test.mjs. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';

const read = file => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));
const names = ['citizen', 'news', 'city', 'square'];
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
    citizen: ['aurellePlan', 'election', 'collectivePetitions', 'korundPlan', 'firstWeek', 'flags', 'simulation', 'verification', 'economy', 'market', 'playerMarket', 'government', 'shifts', 'profile', 'plan', 'decision'],
    news: ['nationId', 'title', 'style', 'fetchedAt', 'statistics', 'items', 'reportsEnabled'],
    city: ['nationId', 'homeCityId', 'currentCityId', 'presence', 'coResidents'],
    square: ['nationId', 'cityId', 'messages', 'present', 'reportsEnabled'],
  };
  for (const [name, keys] of Object.entries(required)) assert.deepEqual(schemas[name].required, keys, name);
  assert.deepEqual(schemas.citizen.properties.profile.required, ['nationId', 'displayName', 'capacity', 'influence', 'standing', 'waterSecurity', 'wardStability', 'citizenship']);
  assert.deepEqual(schemas.citizen.properties.profile.properties.nationId.type, ['string', 'null']);
  assert.equal(schemas.citizen.properties.profile.properties.capacity.type, 'integer');
  assert.equal(schemas.citizen.properties.simulation.type, 'object');
  assert.equal(schemas.news.properties.style.enum.join(','), 'press,state,court');
  assert.deepEqual(schemas.news.properties.items.items.required, ['id', 'title', 'text', 'occurredAt', 'source']);
  assert.equal(schemas.news.properties.items.items.properties.occurredAt.minimum, undefined, 'a stored instant stays unbounded');
  assert.equal(schemas.news.properties.fetchedAt.type, 'integer');
  assert.deepEqual(schemas.city.properties.presence.items.required, ['cityId', 'present']);
  assert.equal(schemas.city.properties.coResidents.items.properties.kind.enum.join(','), 'human,ai');
  assert.equal(schemas.city.properties.captureHistory.properties.capturedAt.minimum, undefined);
  assert.deepEqual(schemas.square.properties.messages.items.required, ['id', 'handle', 'body', 'postedAt', 'mine']);
  assert.equal(schemas.square.properties.messages.items.properties.postedAt.minimum, undefined);
  assert.equal(schemas.square.properties.present.type, 'integer');
  assert.ok(problems(schemas.citizen, { aurellePlan: {}, election: null, collectivePetitions: null, korundPlan: {}, firstWeek: { completed: [] }, flags: {}, simulation: {}, verification: {}, economy: {}, market: {}, playerMarket: {}, government: null, shifts: [], profile: null, plan: null }).some(e => e.includes('decision')));
  assert.ok(problems(schemas.citizen, { ...Object.fromEntries(required.citizen.map(k => [k, k === 'profile' || k === 'plan' || k === 'decision' || k === 'election' || k === 'collectivePetitions' || k === 'government' || k === 'firstWeek' ? null : k === 'shifts' ? [] : {}])), extra: 1 }).includes('$.extra unexpected'));
  assert.ok(problems(schemas.news, { nationId: 'kindle', title: 'Kindle Press', style: 'press', fetchedAt: 1, statistics: { citizens: 0, completedShifts: 0, food: 0 }, items: [] }).some(e => e.includes('reportsEnabled')));
  assert.ok(problems(schemas.news, { nationId: 'kindle', title: 'Kindle Press', style: 'tabloid', fetchedAt: 1, statistics: { citizens: 0, completedShifts: 0, food: 0 }, items: [], reportsEnabled: false }).some(e => e.includes('enum')));
  assert.ok(problems(schemas.city, { nationId: 'kindle', homeCityId: 'forgehaven', currentCityId: 'forgehaven', presence: [] }).some(e => e.includes('coResidents')));
  assert.ok(problems(schemas.city, { nationId: 'kindle', homeCityId: 'forgehaven', currentCityId: 'forgehaven', presence: [{ cityId: 'forgehaven', present: '0' }], coResidents: [] }).some(e => e.includes('present')));
  assert.ok(problems(schemas.square, { nationId: 'kindle', cityId: 'forgehaven', messages: [], present: 0 }).some(e => e.includes('reportsEnabled')));
  assert.ok(problems(schemas.square, { nationId: 'kindle', cityId: 'forgehaven', messages: [{ id: 'm', handle: 'A', body: 'hi', postedAt: 1, mine: 'yes' }], present: 0, reportsEnabled: false }).some(e => e.includes('mine')));
});

for (const backend of ['sqlite', 'postgres']) test(`${backend}: live signed-in reads match the v1 HTTP schemas`, async t => {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  for (const endpoint of names) {
    const signedOut = await r.call(endpoint);
    assert.equal(signedOut.status, 401); ok(errorOff, signedOut.data);
  }

  const citizen = await r.call('citizen', 'alice');
  assert.equal(citizen.status, 200); ok(schemas.citizen, citizen.data);
  assert.equal(citizen.data.profile.nationId, 'kindle');
  assert.equal(citizen.data.profile.displayName, 'Private alice');
  const badCitizen = structuredClone(citizen.data); delete badCitizen.profile.capacity;
  assert.ok(problems(schemas.citizen, badCitizen).some(e => e.includes('capacity')));
  badCitizen.profile = structuredClone(citizen.data.profile); badCitizen.profile.capacity = '18';
  assert.ok(problems(schemas.citizen, badCitizen).some(e => e.includes('capacity')));

  const newsOut = await r.call('news', 'alice');
  assert.equal(newsOut.status, 200); ok(schemas.news, newsOut.data);
  assert.equal(newsOut.data.nationId, 'kindle'); assert.equal(newsOut.data.style, 'press');
  const badNews = structuredClone(newsOut.data); delete badNews.items;
  assert.ok(problems(schemas.news, badNews).some(e => e.includes('items')));
  if (newsOut.data.items[0]) { badNews.items = structuredClone(newsOut.data.items); badNews.items[0] = { ...badNews.items[0], occurredAt: '1' }; assert.ok(problems(schemas.news, badNews).some(e => e.includes('occurredAt'))); }

  const city = await r.call('city', 'alice');
  assert.equal(city.status, 200); ok(schemas.city, city.data);
  assert.equal(city.data.currentCityId, 'forgehaven'); assert.equal('tierName' in city.data, false);
  const badCity = structuredClone(city.data); delete badCity.presence;
  assert.ok(problems(schemas.city, badCity).some(e => e.includes('presence')));
  for (const [flag, value] of Object.entries({
    HARIMU_CITY_TIER_UNLOCKS_ENABLED: 'true', HARIMU_CITY_TIER_FESTIVAL_NOTE_ENABLED: 'true', HARIMU_CITY_SPECIALTY_NOTE_ENABLED: 'true',
    HARIMU_CITY_CAPTURE_NOTE_ENABLED: 'true', HARIMU_CITY_CIVIC_UNIT_NOTE_ENABLED: 'true', HARIMU_CITY_TIER_POPULATION_NOTE_ENABLED: 'true',
    HARIMU_CITY_GOVERNOR_NOTE_ENABLED: 'true', HARIMU_REPORTS_ENABLED: 'true',
  })) r.setFixtureEnv(flag, value);
  const cityOn = await r.call('city', 'alice');
  assert.equal(cityOn.status, 200); ok(schemas.city, cityOn.data);
  assert.equal(cityOn.data.tierName, 'Village'); assert.equal(cityOn.data.reportsEnabled, true);

  const square = await r.call('square', 'alice');
  assert.equal(square.status, 200); ok(schemas.square, square.data);
  const posted = await r.call('square', 'alice', { action: 'post', id: randomUUID(), text: 'Square schema ping.', expectedNationId: 'kindle' });
  assert.equal(posted.status, 200, posted.data.error);
  const squarePosted = await r.call('square', 'alice');
  ok(schemas.square, squarePosted.data);
  assert.equal(squarePosted.data.messages.at(-1).body, 'Square schema ping.');
  assert.equal(squarePosted.data.messages.at(-1).mine, true);
  const badSquare = structuredClone(squarePosted.data); delete badSquare.messages[0].postedAt;
  assert.ok(problems(schemas.square, badSquare).some(e => e.includes('postedAt')));
});
