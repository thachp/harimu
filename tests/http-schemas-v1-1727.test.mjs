/** #1727 HTTP public-read schemas (ARC ruling 7792393999). Live handlers only. No flag, no runtime change.
 *  The checker is the same subset used by tests/protocol-schemas-v1-1727.test.mjs. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';
import { localRuntime } from './helpers/local-runtime.mjs';

const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const names = ['version', 'world-snapshot', 'city-summary', 'world', 'error-envelope'];
const schemas = Object.fromEntries(names.map(name => [name, JSON.parse(read(`protocol/schemas/v1/http/${name}.json`))]));
const versionRoute = () => {
  const exports = {};
  new Function('exports', '__HARIMU_BUILD_SHA__', '__HARIMU_BUILT_AT__', ts.transpileModule(read('app/api/version/route.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(exports, 'a'.repeat(40), '2026-12-16T00:00:00.000Z');
  return exports;
};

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

test('the five HTTP schemas are draft 2020-12 and closed', () => {
  for (const name of names) {
    assert.equal(schemas[name].$schema, 'https://json-schema.org/draft/2020-12/schema');
    assert.equal(schemas[name].additionalProperties, false);
  }
  assert.ok(problems(schemas['error-envelope'], {}).some(e => e.includes('error')));
  assert.ok(problems(schemas.version, { sha: 'abc', builtAt: null, extra: 1 }).includes('$.extra unexpected'));
  const required = {
    version: ['sha', 'builtAt'],
    'world-snapshot': ['asOf', 'gameDay', 'nations', 'map', 'wars', 'treaties', 'priceIndex', 'news'],
    'city-summary': ['cityId', 'nationId', 'presenceKey', 'name', 'capital', 'role', 'kind', 'tier', 'tierName', 'districtSlots', 'districts'],
    world: ['worldAges', 'faithFestivalHud', 'simulation', 'nations', 'workOrders', 'planningTasks', 'worldEvents'],
    'error-envelope': ['error'],
  };
  for (const [name, keys] of Object.entries(required)) assert.deepEqual(schemas[name].required, keys, name);
  const news = schemas['world-snapshot'].properties.news.items;
  assert.deepEqual(news.required, ['kind', 'headline', 'detail', 'location', 'occurredAt']);
  assert.deepEqual(news.properties.occurredAtUnix.type, ['integer', 'null']);
  assert.equal(news.properties.occurredAtUnix.minimum, undefined, 'a pre-1970 instant stays unbounded');
  assert.equal(schemas['world-snapshot'].properties.wars.items.properties.declaredAt.type, 'integer');
  assert.equal(schemas['world-snapshot'].properties.wars.items.properties.declaredAt.minimum, undefined);
  assert.equal(schemas['world-snapshot'].properties.asOf.type, 'integer');
  assert.equal(schemas.world.properties.worldAges.type, 'boolean');
  assert.equal(schemas.world.properties.worldEvents.items.properties.occurredAtUnix.minimum, undefined);
  assert.equal(schemas['city-summary'].properties.capital.type, 'boolean');
  assert.equal(schemas['city-summary'].properties.kind.enum.join(','), 'catalog,outpost,founded');
  assert.equal(schemas.version.properties.sha.type, 'string');
  assert.deepEqual(schemas.version.properties.builtAt.type, ['string', 'null']);
  assert.equal(schemas.version.properties.features.properties.realtimeCity.type, 'boolean');
  assert.equal(schemas.version.properties.features.properties.bearerOriginBypass.type, 'boolean');
  assert.equal(schemas.world.properties.nations.items.properties.stability.type, 'number');
  assert.equal(schemas['error-envelope'].properties.code.type, 'string');
});

for (const backend of ['sqlite', 'postgres']) test(`${backend}: live public reads match the v1 HTTP schemas`, async t => {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  const [snap, summary, header, httpErr] = await Promise.all([
    r.importModule('app/api/world/snapshot/route.ts'),
    r.importModule('app/api/cities/summary/route.ts'),
    r.importModule('lib/protocol-header.ts'),
    r.importModule('lib/http-error-envelope.ts'),
  ]);
  const version = versionRoute();
  ok(schemas.version, await (await version.GET()).json());
  const featureKeys = [...Object.keys(header.PROTOCOL_FEATURES), 'world-read-pure', ...Object.keys(header.PROTOCOL_CAPABILITIES)];
  assert.deepEqual(Object.keys(schemas.version.properties.features.properties).sort(), featureKeys.sort(), 'every live features key is in the schema');
  const enriched = await header.withProtocolHeader(new Request('https://fixture.invalid/api/version'), version.GET(), { HARIMU_PROTOCOL_HEADER_ENABLED: 'true', HARIMU_REALTIME_CITY_ENABLED: 'true', HARIMU_BEARER_ORIGIN_BYPASS_ENABLED: 'true' });
  const featuresOn = await enriched.json();
  ok(schemas.version, featuresOn);
  assert.equal(featuresOn.features.realtimeCity, true);
  assert.equal(featuresOn.features.bearerOriginBypass, true);
  assert.deepEqual(featuresOn.protocol, { min: 1, max: 1 });
  const featuresOff = await (await header.withProtocolHeader(new Request('https://fixture.invalid/api/version'), version.GET(), { HARIMU_PROTOCOL_HEADER_ENABLED: 'true' })).json();
  ok(schemas.version, featuresOff);
  assert.equal('realtimeCity' in featuresOff.features, false);
  assert.equal('bearerOriginBypass' in featuresOff.features, false);
  const refused = header.protocolRefusal(new Request('https://fixture.invalid/api/version', { headers: { 'Harimu-Protocol': '7' } }));
  ok(schemas['error-envelope'], await refused.json());

  await r.db.prepare("INSERT INTO world_events (kind, headline, detail, location, occurred_at, sort_order) VALUES ('wire', 'Tranquility', 'A pre-1970 wire.', 'Moon', ?, 50)").bind('1969-07-20T20:17:40Z').run();
  r.setFixtureEnv('HARIMU_WORLD_SNAPSHOT_ENABLED', 'true');
  ok(schemas['world-snapshot'], await (await snap.GET()).json());
  const now = Math.floor(r.now / 1000);
  await r.db.prepare("INSERT INTO wars (id,request_id,pair_key,attacker_nation,defender_nation,casus_belli,declared_by,declared_at,mobilization_ends_at) VALUES ('w-http','r-http','aurelle:kindle','kindle','aurelle','border','fixture',?,?)").bind(now - 3 * 86400, now - 86400).run();
  await r.db.prepare("INSERT INTO treaties (id,request_id,pair_key,kind,proposer_nation,other_nation,proposed_by,proposed_at,status,decided_at,ratified_at,ends_at) VALUES ('t-http','rt-http','kindle:korund','trade','kindle','korund','fixture',?,'in_force',?,?,?)").bind(now - 5 * 86400, now - 4 * 86400, now - 4 * 86400, now + 30 * 86400).run();
  await r.db.prepare("INSERT INTO world_cities (id,nation_id,name,tier,center_x,center_y,authority,founded_by,request_id,founded_at) VALUES ('city-kindle-21-13','kindle','Emberford',1,21,13,'kindle-charter','alice','found-http',?)").bind(now).run();
  r.setFixtureEnv('HARIMU_WORLD_NUMERIC_FIELDS_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_CITY_ID_SUMMARY_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_WAR_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_DIPLOMACY_ENABLED', 'true');
  const snapOn = await (await snap.GET()).json();
  ok(schemas['world-snapshot'], snapOn);
  assert.equal(snapOn.news.find(item => item.occurredAt === '1969-07-20T20:17:40Z').occurredAtUnix, -14182940);
  assert.ok(snapOn.wars.some(war => war.status === 'active' && war.attacker === 'kindle' && war.defender === 'aurelle'));
  assert.ok(snapOn.treaties.some(treaty => treaty.kind === 'trade' && treaty.nations.includes('kindle') && treaty.nations.includes('korund')));

  r.setFixtureEnv('HARIMU_WORLD_SNAPSHOT_ENABLED', 'false');
  const missing = await snap.GET();
  assert.equal(missing.status, 404);
  ok(schemas['error-envelope'], await missing.clone().json());
  const wrapped = await httpErr.applyHttpErrorEnvelope({ HARIMU_HTTP_ERROR_ENVELOPE_ENABLED: 'true' }, new Request('https://fixture.invalid/api/world/snapshot'), missing);
  const err = await wrapped.json();
  ok(schemas['error-envelope'], err);
  assert.equal(err.code, 'world.not_found');
  assert.equal(typeof err.requestId, 'string');

  const cityOf = async id => summary.GET(new Request(`https://fixture.invalid/api/cities/summary?cityId=${id}`));
  const catalog = await (await cityOf('forgehaven')).json();
  ok(schemas['city-summary'], catalog);
  assert.equal(catalog.kind, 'catalog');
  const outpost = await (await cityOf('ashby-crossing')).json();
  ok(schemas['city-summary'], outpost);
  assert.equal(outpost.kind, 'outpost');
  const founded = await (await cityOf('city-kindle-21-13')).json();
  ok(schemas['city-summary'], founded);
  assert.equal(founded.kind, 'founded');
  const world = await r.call('world');
  assert.equal(world.status, 200);
  ok(schemas.world, world.data);
  assert.equal(world.data.worldEvents.find(item => item.occurredAt === '1969-07-20T20:17:40Z').occurredAtUnix, -14182940);
});
