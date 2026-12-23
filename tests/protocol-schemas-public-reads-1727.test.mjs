/** #1727: v1 HTTP JSON Schemas for the remaining clean public reads. Live handlers only. No flag, no runtime change.
 *  Checker is the same JSON Schema subset as tests/protocol-schemas-v1-1727.test.mjs, plus prefixItems for overlay tuples. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';

const read = file => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));
const names = ['world-squares', 'world-resources', 'world-unrest', 'jobs-types'];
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
  if (Array.isArray(value) && (schema.items || schema.prefixItems || schema.minItems !== undefined || schema.maxItems !== undefined)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push(`${path} minItems`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push(`${path} maxItems`);
    if (schema.prefixItems) schema.prefixItems.forEach((sub, i) => { if (i < value.length) errors.push(...problems(sub, value[i], `${path}[${i}]`)); });
    if (schema.items) value.forEach((item, i) => errors.push(...problems(schema.items, item, `${path}[${i}]`)));
  }
  return errors;
}
const ok = (schema, value) => { const found = problems(schema, value); assert.deepEqual(found, [], `${found.join('; ')} ${JSON.stringify(value).slice(0, 280)}`); };

test('the four public-read schemas pin required lists, types and closed objects', () => {
  for (const name of names) {
    assert.equal(schemas[name].$schema, 'https://json-schema.org/draft/2020-12/schema');
    assert.equal(schemas[name].additionalProperties, false);
  }
  const required = {
    'world-squares': ['width', 'height', 'zones', 'rules', 'source', 'squares'],
    'world-resources': ['width', 'height', 'cells', 'totals'],
    'world-unrest': ['width', 'height', 'nations', 'cells', 'unpublished'],
    'jobs-types': ['jobTypes'],
  };
  for (const [name, keys] of Object.entries(required)) assert.deepEqual(schemas[name].required, keys, name);
  assert.deepEqual(schemas['world-squares'].properties.squares.items.required, ['x', 'y', 'zone', 'owner', 'terrain', 'resource', 'feature']);
  assert.deepEqual(schemas['world-squares'].properties.squares.items.properties.owner.type, ['string', 'null']);
  assert.equal(schemas['world-squares'].properties.source.enum.join(','), 'table,seed');
  assert.equal(schemas['world-squares'].properties.fogged.const, true);
  assert.deepEqual(schemas['world-resources'].properties.cells.items.prefixItems.map(item => item.type), ['integer', 'integer', 'string']);
  assert.equal(schemas['world-resources'].properties.totals.items.properties.squares.type, 'integer');
  assert.deepEqual(schemas['world-unrest'].properties.nations.items.required, ['nationId', 'unrest', 'band']);
  assert.equal(schemas['world-unrest'].properties.nations.items.properties.unrest.type, 'number');
  assert.equal(schemas['world-unrest'].properties.cells.items.prefixItems[2].enum.join(','), 'Calm,Tense,Riot');
  assert.deepEqual(schemas['jobs-types'].properties.jobTypes.items.required, ['id', 'name', 'family', 'playable', 'jobs']);
  assert.equal(schemas['jobs-types'].properties.jobTypes.items.properties.playable.type, 'boolean');
  assert.equal(schemas['jobs-types'].properties.jobTypes.items.properties.jobs.items.properties.nation.enum.join(','), 'kindle,korund,aurelle');
  assert.ok(problems(schemas['world-squares'], { width: 30, height: 24, zones: {}, rules: {}, source: 'table' }).some(e => e.includes('squares')));
  assert.ok(problems(schemas['world-squares'], { width: 30, height: 24, zones: { heartland: 'H', frontier: 'F', wildlands: 'W', commons: 'C' }, rules: { heartland: 'H', frontier: 'F', wildlands: 'W', commons: 'C' }, source: 'table', squares: [], extra: 1 }).includes('$.extra unexpected'));
  assert.ok(problems(schemas['world-resources'], { width: 30, height: 24, cells: [[0, 0]], totals: [] }).some(e => e.includes('minItems')));
  assert.ok(problems(schemas['world-resources'], { width: '30', height: 24, cells: [], totals: [] }).some(e => e.includes('width')));
  assert.ok(problems(schemas['world-unrest'], { width: 30, height: 24, nations: [{ nationId: 'kindle', unrest: 45 }], cells: [], unpublished: [] }).some(e => e.includes('band')));
  assert.ok(problems(schemas['world-unrest'], { width: 30, height: 24, nations: [], cells: [[0, 0, 'Panic']], unpublished: [] }).some(e => e.includes('enum')));
  assert.ok(problems(schemas['jobs-types'], {}).some(e => e.includes('jobTypes')));
  assert.ok(problems(schemas['jobs-types'], { jobTypes: [{ id: 'farming', name: 'Farming', family: 'primary', playable: 'yes', jobs: [] }] }).some(e => e.includes('playable')));
});

for (const backend of ['sqlite', 'postgres']) test(`${backend}: live public reads match the v1 HTTP schemas`, async t => {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  const squares = await r.call('world/squares');
  assert.equal(squares.status, 200);
  ok(schemas['world-squares'], squares.data);
  assert.equal(squares.data.squares.length, squares.data.width * squares.data.height);
  assert.equal('fogged' in squares.data, false);
  assert.equal('climate' in squares.data.squares[0], false);
  assert.equal('terrainBonusPct' in squares.data.squares[0], false);
  const mutated = structuredClone(squares.data);
  delete mutated.squares;
  assert.ok(problems(schemas['world-squares'], mutated).some(e => e.includes('squares')));
  mutated.squares = structuredClone(squares.data.squares);
  mutated.squares[0] = { ...mutated.squares[0], x: '0' };
  assert.ok(problems(schemas['world-squares'], mutated).some(e => e.includes('.x')));

  for (const [flag, value] of Object.entries({
    NEXT_PUBLIC_HARIMU_CLIMATE_BIOME: 'true', NEXT_PUBLIC_HARIMU_SEA_LANES: 'true',
    HARIMU_ARMIES_ENABLED: 'true', HARIMU_WAR_ENABLED: 'true', HARIMU_ARMY_MAP_ENABLED: 'true',
    HARIMU_ARMY_SUPPLY_ENABLED: 'true', HARIMU_ARMY_BATTLES_ENABLED: 'true', HARIMU_BATTLE_TERRAIN_ENABLED: 'true',
  })) r.setFixtureEnv(flag, value);
  const squaresOn = await r.call('world/squares');
  assert.equal(squaresOn.status, 200);
  ok(schemas['world-squares'], squaresOn.data);
  assert.equal(typeof squaresOn.data.zones.sea_lanes, 'string');
  assert.ok(squaresOn.data.squares.some(square => typeof square.climate === 'string'));
  assert.equal(typeof squaresOn.data.squares[0].terrainBonusPct, 'number');

  const resourcesOff = await r.call('world/resources');
  assert.equal(resourcesOff.status, 404);
  ok(errorOff, resourcesOff.data);
  const unrestOff = await r.call('world/unrest');
  assert.equal(unrestOff.status, 404);
  ok(errorOff, unrestOff.data);
  r.setMapOverlays(true);
  const resources = await r.call('world/resources');
  assert.equal(resources.status, 200);
  ok(schemas['world-resources'], resources.data);
  assert.ok(resources.data.cells.length > 0);
  const badCell = structuredClone(resources.data);
  badCell.cells[0] = [badCell.cells[0][0], badCell.cells[0][1], 1];
  assert.ok(problems(schemas['world-resources'], badCell).some(e => e.includes('[2]')));

  await r.db.prepare('INSERT INTO nation_stability_scores (nation_id,tick,scheduled_at,computed_at,stability,unrest,inputs_json,breakdown_json) VALUES (?,?,?,?,?,?,?,?)').bind('kindle', 1, 1, 1, 50, 45, '{}', '{}').run();
  await r.db.prepare('INSERT INTO nation_stability_scores (nation_id,tick,scheduled_at,computed_at,stability,unrest,inputs_json,breakdown_json) VALUES (?,?,?,?,?,?,?,?)').bind('korund', 1, 1, 1, 23, 77, '{}', '{}').run();
  const unrest = await r.call('world/unrest');
  assert.equal(unrest.status, 200);
  ok(schemas['world-unrest'], unrest.data);
  assert.deepEqual(unrest.data.nations.map(n => n.nationId), ['kindle']);
  assert.deepEqual(unrest.data.unpublished, ['korund']);
  const badBand = structuredClone(unrest.data);
  badBand.nations[0] = { ...badBand.nations[0], band: 1 };
  assert.ok(problems(schemas['world-unrest'], badBand).some(e => e.includes('band')));

  const jobsOff = await r.call('jobs/types');
  assert.equal(jobsOff.status, 404);
  ok(errorOff, jobsOff.data);
  r.setFixtureEnv('HARIMU_MVP_JOB_TYPES_ENABLED', 'true');
  const jobs = await r.call('jobs/types');
  assert.equal(jobs.status, 200);
  ok(schemas['jobs-types'], jobs.data);
  assert.equal(jobs.data.jobTypes.length, 8);
  const badJobs = structuredClone(jobs.data);
  delete badJobs.jobTypes[0].playable;
  assert.ok(problems(schemas['jobs-types'], badJobs).some(e => e.includes('playable')));
});
