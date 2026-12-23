/** #1727: v1 HTTP JSON Schemas for the remaining public player reads. Live handlers only. No flag, no runtime change.
 *  Checker is the same JSON Schema subset as tests/protocol-schemas-public-reads-1727.test.mjs, including prefixItems. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';

const read = file => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));
const names = ['world-ownership', 'army-positions', 'army-battles', 'congregations'];
const schemas = Object.fromEntries(names.map(name => [name, read(`protocol/schemas/v1/http/${name}.json`)]));
const errorOff = read('protocol/schemas/v1/http/error-envelope.json');
const armyOn = { HARIMU_ARMIES_ENABLED: 'true', HARIMU_WAR_ENABLED: 'true', HARIMU_ARMY_MAP_ENABLED: 'true', HARIMU_ARMY_SUPPLY_ENABLED: 'true', HARIMU_ARMY_BATTLES_ENABLED: 'true', HARIMU_ARMY_DRILLS_ENABLED: 'true' };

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

test('the four remaining public-read schemas pin required lists, types and closed objects', () => {
  for (const name of names) {
    assert.equal(schemas[name].$schema, 'https://json-schema.org/draft/2020-12/schema');
    assert.equal(schemas[name].additionalProperties, false);
  }
  const required = {
    'world-ownership': ['width', 'height', 'cells', 'totals'],
    'army-positions': ['width', 'height', 'units'],
    'army-battles': ['battles'],
    congregations: ['enabled', 'congregations', 'you', 'officiantChallengeGameDays', 'explanation'],
  };
  for (const [name, keys] of Object.entries(required)) assert.deepEqual(schemas[name].required, keys, name);
  assert.deepEqual(schemas['world-ownership'].properties.cells.items.prefixItems.map(item => item.type), ['integer', 'integer', 'string']);
  assert.deepEqual(schemas['army-positions'].properties.units.items.required, ['unitId', 'nationId', 'name', 'x', 'y', 'status', 'towardNationId']);
  assert.deepEqual(schemas['army-positions'].properties.units.items.properties.towardNationId.type, ['string', 'null']);
  assert.equal(schemas['army-positions'].properties.units.items.properties.status.enum.join(','), 'home,marching,staged');
  assert.deepEqual(schemas['army-battles'].properties.battles.items.required, ['attackerNationId', 'defenderNationId', 'startedAt', 'key', 'attackerUnit', 'defenderUnit', 'warId', 'stored', 'rounds', 'attackerStrength', 'defenderStrength', 'status', 'retreated']);
  assert.equal(schemas['army-battles'].properties.battles.items.properties.startedAt.type, 'integer');
  assert.equal(schemas['army-battles'].properties.battles.items.properties.startedAt.minimum, undefined, 'a stored or derived instant stays unbounded');
  assert.equal(schemas['army-battles'].properties.battles.items.properties.stored.type, 'boolean');
  assert.deepEqual(schemas.congregations.properties.you.type, ['object', 'null']);
  assert.equal(schemas.congregations.properties.congregations.items.properties.joinable.type, 'boolean');
  assert.equal(schemas.congregations.properties.donations.properties.yours.items.properties.donatedAt.minimum, undefined);
  assert.ok(problems(schemas['world-ownership'], { width: 30, height: 24, cells: [[0, 0]], totals: [] }).some(e => e.includes('minItems')));
  assert.ok(problems(schemas['world-ownership'], { width: 30, height: 24, totals: [] }).some(e => e.includes('cells')));
  assert.ok(problems(schemas['army-positions'], { width: 30, height: 24, units: [{ unitId: 'u', nationId: 'kindle', name: 'Guard', x: 1, y: 1, status: 'home' }] }).some(e => e.includes('towardNationId')));
  assert.ok(problems(schemas['army-positions'], { width: 30, height: 24, units: [{ unitId: 'u', nationId: 'kindle', name: 'Guard', x: '1', y: 1, status: 'home', towardNationId: null }] }).some(e => e.includes('.x')));
  assert.ok(problems(schemas['army-battles'], {}).some(e => e.includes('battles')));
  assert.ok(problems(schemas['army-battles'], { battles: [{ attackerNationId: 'kindle', defenderNationId: 'korund', startedAt: 1, key: 'k', attackerUnit: 'a', defenderUnit: 'd', warId: 'w', stored: false, rounds: 0, attackerStrength: 1, defenderStrength: 1, status: 'ongoing', retreated: 'draw' }] }).some(e => e.includes('enum')));
  assert.ok(problems(schemas.congregations, { enabled: true, congregations: [], you: null, officiantChallengeGameDays: 7 }).some(e => e.includes('explanation')));
  assert.ok(problems(schemas.congregations, { enabled: 'yes', congregations: [], you: null, officiantChallengeGameDays: 7, explanation: 'x' }).some(e => e.includes('enabled')));
});

for (const backend of ['sqlite', 'postgres']) test(`${backend}: live remaining public reads match the v1 HTTP schemas`, async t => {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  const ownOff = await r.call('world/ownership');
  assert.equal(ownOff.status, 404); ok(errorOff, ownOff.data);
  r.setMapOverlays(true);
  const ownWarOff = await r.call('world/ownership');
  assert.equal(ownWarOff.status, 200); ok(schemas['world-ownership'], ownWarOff.data);
  assert.equal('contested' in ownWarOff.data, false); assert.equal('occupied' in ownWarOff.data, false);
  r.setFixtureEnv('HARIMU_WAR_ENABLED', 'true');
  const own = await r.call('world/ownership');
  assert.equal(own.status, 200); ok(schemas['world-ownership'], own.data);
  assert.ok(Array.isArray(own.data.contested) && Array.isArray(own.data.occupied));
  const badOwn = structuredClone(own.data); delete badOwn.cells;
  assert.ok(problems(schemas['world-ownership'], badOwn).some(e => e.includes('cells')));
  badOwn.cells = structuredClone(own.data.cells); badOwn.cells[0] = [badOwn.cells[0][0], badOwn.cells[0][1], 1];
  assert.ok(problems(schemas['world-ownership'], badOwn).some(e => e.includes('[2]')));

  const posOff = await r.call('army/positions');
  assert.equal(posOff.status, 404); ok(errorOff, posOff.data);
  for (const [flag, value] of Object.entries({ HARIMU_ARMIES_ENABLED: 'true', HARIMU_WAR_ENABLED: 'true', HARIMU_ARMY_MAP_ENABLED: 'true' })) r.setFixtureEnv(flag, value);
  const posHome = await r.call('army/positions');
  assert.equal(posHome.status, 200); ok(schemas['army-positions'], posHome.data);
  assert.equal(posHome.data.units.length, 3); assert.equal('supply' in posHome.data.units[0], false);
  r.setFixtureEnv('HARIMU_ARMY_SUPPLY_ENABLED', 'true');
  const posSupply = await r.call('army/positions');
  ok(schemas['army-positions'], posSupply.data);
  assert.equal(typeof posSupply.data.units[0].supply.cut, 'boolean'); assert.equal('rangeSquares' in posSupply.data.units[0].supply, false);

  const batOff = await r.call('army/battles');
  assert.equal(batOff.status, 404); ok(errorOff, batOff.data);
  for (const [flag, value] of Object.entries(armyOn)) r.setFixtureEnv(flag, value);
  const batEmpty = await r.call('army/battles');
  assert.equal(batEmpty.status, 200); ok(schemas['army-battles'], batEmpty.data); assert.deepEqual(batEmpty.data.battles, []);

  const at = new Date(r.now).toISOString();
  for (let i = 0; i < 10; i++) {
    await r.db.prepare("INSERT INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at) VALUES (?,?,?,18,0,'Good standing',?,?)").bind(`k${i}`, 'korund', `k${i}`, at, at).run();
    await r.db.prepare("INSERT INTO army_members (clerk_user_id, unit_id, stance, joined_at, request_id) VALUES (?,?,?,?,?)").bind(`k${i}`, 'korund-home-guard', 'hold', 0, `k-req-${backend}-${i}`).run();
    await r.db.prepare("INSERT INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at) VALUES (?,?,?,18,0,'Good standing',?,?)").bind(`a${i}`, 'kindle', `a${i}`, at, at).run();
    await r.db.prepare("INSERT INTO army_members (clerk_user_id, unit_id, stance, joined_at, request_id) VALUES (?,?,?,?,?)").bind(`a${i}`, 'kindle-home-guard', 'hold', 0, `a-req-${backend}-${i}`).run();
  }
  const M = await r.importModule('lib/army-map.ts');
  const now = Math.floor(r.now / 1000);
  const march = M.unitMarch('kindle', [{ id: 'w', attacker_nation: 'kindle', defender_nation: 'korund', mobilization_ends_at: 0, declared_at: 0 }], 1);
  const mob = now - M.marchArrivalAt(march) - 60;
  await r.db.prepare("INSERT INTO wars (id,request_id,pair_key,attacker_nation,defender_nation,casus_belli,declared_by,declared_at,mobilization_ends_at) VALUES (?,?,?,?,?,?,?,?,?)").bind(`w-${backend}`, `r-${backend}`, `kindle:korund:${backend}`, 'kindle', 'korund', '', 'AI', mob - 172800, mob).run();
  const posStaged = await r.call('army/positions');
  ok(schemas['army-positions'], posStaged.data);
  assert.equal(posStaged.data.units.find(u => u.nationId === 'kindle').status, 'staged');
  r.setFixtureEnv('HARIMU_BATTLE_TERRAIN_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_ARMY_QUARTERMASTER_ENABLED', 'true');
  const posOn = await r.call('army/positions');
  ok(schemas['army-positions'], posOn.data);
  const kindle = posOn.data.units.find(u => u.nationId === 'kindle');
  assert.equal(typeof kindle.staging.defenseBonusPct, 'number'); assert.equal(typeof kindle.supply.rangeSquares, 'number');
  const badPos = structuredClone(posOn.data); delete badPos.units[0].status;
  assert.ok(problems(schemas['army-positions'], badPos).some(e => e.includes('status')));

  const ongoingOut = await r.call('army/battles');
  ok(schemas['army-battles'], ongoingOut.data);
  assert.equal(ongoingOut.data.battles[0].status, 'ongoing'); assert.equal('stances' in ongoingOut.data.battles[0], false);
  const ongoingAlice = await r.call('army/battles', 'a0');
  ok(schemas['army-battles'], ongoingAlice.data);
  assert.deepEqual(Object.keys(ongoingAlice.data.battles[0].stances), ['attacker']);
  r.setFixtureEnv('HARIMU_BATTLE_TERRAIN_ENABLED', 'true');
  const ongoingTerrain = await r.call('army/battles');
  ok(schemas['army-battles'], ongoingTerrain.data);
  assert.equal(typeof ongoingTerrain.data.battles[0].terrainBonusPct, 'number');
  const badBat = structuredClone(ongoingTerrain.data); badBat.battles[0] = { ...badBat.battles[0], stored: 'no' };
  assert.ok(problems(schemas['army-battles'], badBat).some(e => e.includes('stored')));
  const AB = await r.importModule('lib/army-battle.ts');
  await r.db.prepare('UPDATE wars SET declared_at = declared_at - ?, mobilization_ends_at = mobilization_ends_at - ? WHERE id=?').bind(AB.BATTLE_ROUND_SECONDS * 8, AB.BATTLE_ROUND_SECONDS * 8, `w-${backend}`).run();
  await AB.recordFinishedBattles(r.db, Math.floor(r.now / 1000));
  const stored = await r.call('army/battles');
  ok(schemas['army-battles'], stored.data);
  assert.equal(stored.data.battles[0].stored, true); assert.equal('terrain' in stored.data.battles[0], false);
  assert.ok(stored.data.battles[0].stances.attacker && stored.data.battles[0].stances.defender);

  const congOff = await r.call('congregations');
  assert.equal(congOff.status, 200); ok(schemas.congregations, congOff.data);
  assert.equal(congOff.data.enabled, false); assert.equal(congOff.data.you, null); assert.equal('donations' in congOff.data, false);
  r.setFaith(true);
  const congOut = await r.call('congregations');
  ok(schemas.congregations, congOut.data); assert.equal(congOut.data.you, null);
  const congAlice = await r.call('congregations', 'alice');
  ok(schemas.congregations, congAlice.data); assert.equal(congAlice.data.you.congregationId, null);
  r.setFixtureEnv('HARIMU_CONGREGATION_DONATIONS_ENABLED', 'true');
  const congDonOut = await r.call('congregations');
  ok(schemas.congregations, congDonOut.data); assert.equal(congDonOut.data.donations, null);
  await r.call('faith', 'alice', { action: 'choose-faith', faithId: 'kinward-rite', requestId: randomUUID() });
  assert.equal((await r.call('congregations', 'alice', { action: 'join-congregation', requestId: randomUUID() })).status, 200);
  const congMember = await r.call('congregations', 'alice');
  ok(schemas.congregations, congMember.data);
  assert.equal(congMember.data.you.congregationId, 'kinward-rite:forgehaven');
  assert.equal(congMember.data.donations.congregationId, 'kinward-rite:forgehaven');
  const badCong = structuredClone(congMember.data); delete badCong.explanation;
  assert.ok(problems(schemas.congregations, badCong).some(e => e.includes('explanation')));
});
