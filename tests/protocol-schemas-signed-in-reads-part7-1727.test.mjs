/** #1727: v1 HTTP JSON Schemas for signed-in player reads part 7. Live handlers only. No flag, no runtime change.
 *  Checker is the same JSON Schema subset as tests/protocol-schemas-signed-in-reads-part5-1727.test.mjs. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';

const read = file => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));
const names = ['citizen-civic-rank', 'citizen-i-voted', 'city-home', 'aurelle-charters'];
const schemas = Object.fromEntries(names.map(name => [name, read(`protocol/schemas/v1/http/${name}.json`)]));
const errorOff = read('protocol/schemas/v1/http/error-envelope.json');
const origin = 'https://fixture.invalid';
const DAY = 24 * 3600;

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
const closed = (schema, path = '$') => {
  const types = schema.type === undefined ? [] : (Array.isArray(schema.type) ? schema.type : [schema.type]);
  if (schema.properties || types.includes('object')) assert.equal(schema.additionalProperties, false, path);
  for (const [key, sub] of Object.entries(schema.properties ?? {})) closed(sub, `${path}.${key}`);
  if (schema.items) closed(schema.items, `${path}[]`);
};
const iso = ms => new Date(ms).toISOString();
async function settled(r, user, n, beforeMs) {
  for (let i = 0; i < n; i++) await r.db.prepare("INSERT INTO work_shifts (id,clerk_user_id,work_order_id,order_name,output,capacity_spent,started_at,completes_at,claimed_at) VALUES (?,?,'harvest','Harvest','food',1,?,?,?)")
    .bind(`s1727p7-${user}-${i}`, user, iso(beforeMs - 7200000), iso(beforeMs - 3600000), iso(beforeMs - 1000)).run();
}

test('the four signed-in read schemas pin required lists, types and closed objects', () => {
  for (const name of names) {
    assert.equal(schemas[name].$schema, 'https://json-schema.org/draft/2020-12/schema');
    closed(schemas[name], name);
  }
  const required = {
    'citizen-civic-rank': ['civicRank'],
    'citizen-i-voted': ['badges'],
    'city-home': ['nationId', 'homeCityId', 'currentCityId', 'feeMinor', 'currency', 'cooldownSeconds', 'nextMoveAt', 'permitRequired', 'permit'],
    'aurelle-charters': ['charter', 'favor', 'rules'],
  };
  for (const [name, keys] of Object.entries(required)) assert.deepEqual(schemas[name].required, keys, name);
  assert.deepEqual(schemas['citizen-civic-rank'].properties.civicRank.type, ['object', 'null']);
  assert.equal(schemas['citizen-civic-rank'].properties.civicRank.properties.rank.enum.join(','), 'Resident,Citizen,Emberwarden,Leading Citizen');
  assert.deepEqual(schemas['citizen-civic-rank'].properties.civicRank.properties.progress.properties.needs.type, ['object', 'null']);
  assert.equal(schemas['citizen-i-voted'].properties.badges.maxItems, 1);
  assert.equal(schemas['citizen-i-voted'].properties.badges.items.properties.kind.enum.join(','), 'civic,poc,primary,assembly');
  assert.equal(schemas['citizen-i-voted'].properties.badges.items.properties.votedAt.minimum, undefined, 'a stored instant stays unbounded');
  assert.equal(schemas['city-home'].properties.feeMinor.const, 1000);
  assert.equal(schemas['city-home'].properties.cooldownSeconds.const, 604800);
  assert.deepEqual(schemas['city-home'].properties.nextMoveAt.type, ['integer', 'null']);
  assert.equal(schemas['city-home'].properties.nextMoveAt.minimum, undefined);
  assert.deepEqual(schemas['city-home'].properties.permit.type, ['object', 'null']);
  assert.equal(schemas['city-home'].properties.permit.properties.status.enum.join(','), 'none,pending,granted');
  assert.deepEqual(schemas['aurelle-charters'].properties.charter.type, ['object', 'null']);
  assert.equal(schemas['aurelle-charters'].properties.charter.properties.kind.const, 'market-stall');
  assert.equal(schemas['aurelle-charters'].properties.rules.properties.grantFavorCost.const, 20);
  assert.equal(schemas['aurelle-charters'].properties.rules.properties.termSeconds.const, 604800);
  assert.ok(problems(schemas['citizen-civic-rank'], {}).some(e => e.includes('civicRank')));
  assert.ok(problems(schemas['citizen-civic-rank'], { civicRank: { rank: 'Resident', next: 'Citizen', progress: { have: { shifts: 0, civicActs: 0, walletMinor: 0 }, needs: { shifts: 3, civicActs: 0, walletMinor: 0 } } }, extra: 1 }).includes('$.extra unexpected'));
  assert.ok(problems(schemas['citizen-civic-rank'], { civicRank: { rank: 'Mayor', next: 'Citizen', progress: { have: { shifts: 0, civicActs: 0, walletMinor: 0 }, needs: { shifts: 3, civicActs: 0, walletMinor: 0 } } } }).some(e => e.includes('enum')));
  assert.ok(problems(schemas['citizen-i-voted'], {}).some(e => e.includes('badges')));
  assert.ok(problems(schemas['citizen-i-voted'], { badges: [{ kind: 'civic', electionId: 'e', votedAt: '1' }] }).some(e => e.includes('votedAt')));
  assert.ok(problems(schemas['citizen-i-voted'], { badges: [{ kind: 'civic', electionId: 'e', votedAt: 1 }, { kind: 'poc', electionId: 'p', votedAt: 2 }] }).some(e => e.includes('maxItems')));
  assert.ok(problems(schemas['city-home'], { nationId: 'kindle', homeCityId: 'forgehaven', currentCityId: 'forgehaven', feeMinor: 1000, currency: 'SPK', cooldownSeconds: 604800, nextMoveAt: null, permitRequired: false }).some(e => e.includes('permit')));
  assert.ok(problems(schemas['city-home'], { nationId: 'kindle', homeCityId: 'forgehaven', currentCityId: 'forgehaven', feeMinor: 500, currency: 'SPK', cooldownSeconds: 604800, nextMoveAt: null, permitRequired: false, permit: null }).some(e => e.includes('const')));
  assert.ok(problems(schemas['aurelle-charters'], { charter: null, favor: 0 }).some(e => e.includes('rules')));
  assert.ok(problems(schemas['aurelle-charters'], { charter: { kind: 'market-stall', grantedAt: 't', expiresAt: 't', active: true, revoked: false }, favor: '0', rules: { grantFavorCost: 20, renewFavorCost: 10, termSeconds: 604800, renewWindowSeconds: 172800 } }).some(e => e.includes('favor')));
});

for (const backend of ['sqlite', 'postgres']) test(`${backend}: live signed-in reads match the v1 HTTP schemas`, async t => {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  for (const route of ['citizen/civic-rank', 'citizen/i-voted', 'city-home', 'aurelle/charters']) {
    const off = await r.call(route);
    assert.equal(off.status, 404); ok(errorOff, off.data);
  }

  r.setFixtureEnv('HARIMU_CIVIC_RANK_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_I_VOTED_BADGE_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_HOME_CITY_MOVE_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_AURELLE_CHARTERS_ENABLED', 'true');
  for (const route of ['citizen/civic-rank', 'citizen/i-voted', 'city-home', 'aurelle/charters']) {
    const signedOut = await r.call(route);
    assert.equal(signedOut.status, 401); ok(errorOff, signedOut.data);
  }

  const resident = await r.call('citizen/civic-rank', 'alice');
  assert.equal(resident.status, 200); ok(schemas['citizen-civic-rank'], resident.data);
  assert.equal(resident.data.civicRank.rank, 'Resident'); assert.equal(resident.data.civicRank.next, 'Citizen');
  await settled(r, 'alice', 3, r.now);
  const citizenRank = await r.call('citizen/civic-rank', 'alice');
  ok(schemas['citizen-civic-rank'], citizenRank.data); assert.equal(citizenRank.data.civicRank.rank, 'Citizen');
  await r.db.prepare("UPDATE citizens SET nation_id='korund' WHERE clerk_user_id='bob'").run();
  const noLadder = await r.call('citizen/civic-rank', 'bob');
  ok(schemas['citizen-civic-rank'], noLadder.data); assert.equal(noLadder.data.civicRank, null);
  const badRank = structuredClone(citizenRank.data); delete badRank.civicRank.progress.have;
  assert.ok(problems(schemas['citizen-civic-rank'], badRank).some(e => e.includes('have')));
  badRank.civicRank = structuredClone(citizenRank.data.civicRank); badRank.civicRank.rank = 1;
  assert.ok(problems(schemas['citizen-civic-rank'], badRank).some(e => e.includes('rank')));

  const emptyBadges = await r.call('citizen/i-voted', 'alice');
  assert.equal(emptyBadges.status, 200); ok(schemas['citizen-i-voted'], emptyBadges.data); assert.deepEqual(emptyBadges.data.badges, []);
  await r.db.prepare("INSERT INTO civic_elections (id,nation_id,candidates_json,opens_at,closes_at) VALUES ('civic-1727-p7','kindle',?,0,259200)").bind(JSON.stringify(['a', 'b', 'c'])).run();
  await r.db.prepare("INSERT INTO civic_voter_receipts (election_id,clerk_user_id,request_id,checked_at,ballot_written,policy) VALUES ('civic-1727-p7','alice','rq-1727-p7',300,1,'tier1-human-v1')").run();
  const voted = await r.call('citizen/i-voted', 'alice');
  ok(schemas['citizen-i-voted'], voted.data);
  assert.deepEqual(voted.data.badges, [{ kind: 'civic', electionId: 'civic-1727-p7', votedAt: 300 }]);
  const badVote = structuredClone(voted.data); delete badVote.badges[0].kind;
  assert.ok(problems(schemas['citizen-i-voted'], badVote).some(e => e.includes('kind')));
  badVote.badges = structuredClone(voted.data.badges); badVote.badges[0].votedAt = '300';
  assert.ok(problems(schemas['citizen-i-voted'], badVote).some(e => e.includes('votedAt')));

  const home = await r.call('city-home', 'alice');
  assert.equal(home.status, 200); ok(schemas['city-home'], home.data);
  assert.equal(home.data.nationId, 'kindle'); assert.equal(home.data.currency, 'SPK'); assert.equal(home.data.nextMoveAt, null); assert.equal(home.data.permit, null); assert.equal(home.data.permitRequired, false);
  await r.db.prepare("INSERT INTO citizen_economy_events (id,clerk_user_id,kind,item,quantity_delta,wallet_delta,occurred_at) VALUES (?,?,'sell','fixture-cash',-1,5000,1)").bind(randomUUID(), 'alice').run();
  const moved = await r.call('city-home', 'alice', { cityId: 'tarrek-foundry', requestId: randomUUID() });
  assert.equal(moved.status, 200, JSON.stringify(moved.data));
  const afterMove = await r.call('city-home', 'alice');
  ok(schemas['city-home'], afterMove.data); assert.equal(afterMove.data.homeCityId, 'tarrek-foundry'); assert.equal(typeof afterMove.data.nextMoveAt, 'number');
  const at = iso(r.now);
  await r.db.prepare("INSERT INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at) VALUES ('ava','aurelle','ava',18,0,'Good standing',?,?)").bind(at, at).run();
  const aurelleHome = await r.call('city-home', 'ava');
  ok(schemas['city-home'], aurelleHome.data); assert.equal(aurelleHome.data.currency, null);
  await r.db.prepare("INSERT INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at) VALUES ('kim','korund','kim',18,0,'Good standing',?,?)").bind(at, at).run();
  r.setFixtureEnv('HARIMU_INTERNAL_PERMIT_ENABLED', 'true');
  const korundHome = await r.call('city-home', 'kim', undefined, origin, '?cityId=strova-mines');
  ok(schemas['city-home'], korundHome.data);
  assert.equal(korundHome.data.currency, 'LN'); assert.equal(korundHome.data.permitRequired, true); assert.equal(korundHome.data.permit.status, 'none');
  const asked = await r.call('city-home', 'kim', { action: 'request-permit', cityId: 'strova-mines', requestId: randomUUID() });
  assert.equal(asked.status, 200, JSON.stringify(asked.data));
  const pending = await r.call('city-home', 'kim', undefined, origin, '?cityId=strova-mines');
  ok(schemas['city-home'], pending.data); assert.equal(pending.data.permit.status, 'pending');
  const badHome = structuredClone(afterMove.data); delete badHome.feeMinor;
  assert.ok(problems(schemas['city-home'], badHome).some(e => e.includes('feeMinor')));
  badHome.feeMinor = 1000; badHome.nextMoveAt = '1';
  assert.ok(problems(schemas['city-home'], badHome).some(e => e.includes('nextMoveAt')));

  const none = await r.call('aurelle/charters', 'ava');
  assert.equal(none.status, 200); ok(schemas['aurelle-charters'], none.data);
  assert.equal(none.data.charter, null); assert.equal(none.data.favor, 0); assert.equal(none.data.rules.grantFavorCost, 20);
  for (let n = 0; n < 15; n++) {
    const id = randomUUID(), when = iso(r.now - 86400000);
    await r.db.batch([r.db.prepare('INSERT INTO work_shifts VALUES (?,?,?,?,?,?,?,?,?)').bind(id, 'ava', 'aurelle-food-estate', 'Estate fixture', '4 state food', 4, when, when, when),
      r.db.prepare('INSERT INTO aurelle_settlements VALUES (?,?,?,?,?,?)').bind(id, 'ava', 800, 4, 2, Math.floor(r.now / 1000))]);
  }
  const granted = await r.call('aurelle/charters', 'ava', { action: 'request-charter', requestId: randomUUID() });
  assert.equal(granted.status, 200, JSON.stringify(granted.data));
  const held = await r.call('aurelle/charters', 'ava');
  ok(schemas['aurelle-charters'], held.data);
  assert.equal(held.data.charter.kind, 'market-stall'); assert.equal(held.data.charter.active, true); assert.equal(held.data.charter.revoked, false); assert.equal(held.data.favor, 10);
  r.setNow(r.now + (7 * DAY + 5) * 1000);
  const lapsed = await r.call('aurelle/charters', 'ava');
  ok(schemas['aurelle-charters'], lapsed.data); assert.equal(lapsed.data.charter.active, false); assert.equal(lapsed.data.charter.revoked, false);
  const badCharter = structuredClone(held.data); delete badCharter.rules.renewWindowSeconds;
  assert.ok(problems(schemas['aurelle-charters'], badCharter).some(e => e.includes('renewWindowSeconds')));
  badCharter.rules = structuredClone(held.data.rules); badCharter.charter = { ...badCharter.charter, extra: 1 };
  assert.ok(problems(schemas['aurelle-charters'], badCharter).some(e => e.includes('unexpected')));
});
