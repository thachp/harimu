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
  const enriched = await header.withProtocolHeader(new Request('https://fixture.invalid/api/version'), version.GET(), { HARIMU_PROTOCOL_HEADER_ENABLED: 'true', HARIMU_REALTIME_CITY_ENABLED: 'true' });
  const featuresOn = await enriched.json();
  ok(schemas.version, featuresOn);
  assert.equal(featuresOn.features.realtimeCity, true);
  assert.deepEqual(featuresOn.protocol, { min: 1, max: 1 });
  const featuresOff = await (await header.withProtocolHeader(new Request('https://fixture.invalid/api/version'), version.GET(), { HARIMU_PROTOCOL_HEADER_ENABLED: 'true' })).json();
  ok(schemas.version, featuresOff);
  assert.equal('realtimeCity' in featuresOff.features, false);
  const refused = header.protocolRefusal(new Request('https://fixture.invalid/api/version', { headers: { 'Harimu-Protocol': '7' } }));
  ok(schemas['error-envelope'], await refused.json());

  await r.db.prepare("INSERT INTO world_events (kind, headline, detail, location, occurred_at, sort_order) VALUES ('wire', 'Tranquility', 'A pre-1970 wire.', 'Moon', ?, 50)").bind('1969-07-20T20:17:40Z').run();
  r.setFixtureEnv('HARIMU_WORLD_SNAPSHOT_ENABLED', 'true');
  ok(schemas['world-snapshot'], await (await snap.GET()).json());
  r.setFixtureEnv('HARIMU_WORLD_NUMERIC_FIELDS_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_CITY_ID_SUMMARY_ENABLED', 'true');
  const snapOn = await (await snap.GET()).json();
  ok(schemas['world-snapshot'], snapOn);
  assert.equal(snapOn.news.find(item => item.occurredAt === '1969-07-20T20:17:40Z').occurredAtUnix, -14182940);

  r.setFixtureEnv('HARIMU_WORLD_SNAPSHOT_ENABLED', 'false');
  const missing = await snap.GET();
  assert.equal(missing.status, 404);
  ok(schemas['error-envelope'], await missing.clone().json());
  const wrapped = await httpErr.applyHttpErrorEnvelope({ HARIMU_HTTP_ERROR_ENVELOPE_ENABLED: 'true' }, new Request('https://fixture.invalid/api/world/snapshot'), missing);
  const err = await wrapped.json();
  ok(schemas['error-envelope'], err);
  assert.equal(err.code, 'world.not_found');
  assert.equal(typeof err.requestId, 'string');

  const city = await summary.GET(new Request('https://fixture.invalid/api/cities/summary?cityId=forgehaven'));
  assert.equal(city.status, 200);
  ok(schemas['city-summary'], await city.json());
  const world = await r.call('world');
  assert.equal(world.status, 200);
  ok(schemas.world, world.data);
  assert.equal(world.data.worldEvents.find(item => item.occurredAt === '1969-07-20T20:17:40Z').occurredAtUnix, -14182940);
});
