/** #1727: v1 HTTP JSON Schemas for signed-in player reads part 9. Live handlers only. No flag, no runtime change.
 *  Checker is the part 8 subset. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';

const read = file => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));
const names = ['kindle-budget', 'party-donations'];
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
  if (schema.oneOf && schema.oneOf.filter(sub => problems(sub, value, path).length === 0).length !== 1) errors.push(`${path} oneOf`);
  if ('const' in schema && value !== schema.const) errors.push(`${path} const`);
  if (schema.enum && !schema.enum.includes(value)) errors.push(`${path} enum`);
  const types = schema.type === undefined ? null : (Array.isArray(schema.type) ? schema.type : [schema.type]);
  if (types && !types.some(type => typeOk(type, value))) errors.push(`${path} type`);
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) errors.push(`${path} minimum`);
  }
  if (typeof value === 'string' && schema.pattern && !new RegExp(schema.pattern).test(value)) errors.push(`${path} pattern`);
  const extra = schema.additionalProperties && typeof schema.additionalProperties === 'object' ? schema.additionalProperties : null;
  if (value !== null && typeof value === 'object' && !Array.isArray(value) && (schema.properties || schema.required || schema.additionalProperties === false || extra)) {
    for (const key of schema.required ?? []) if (!(key in value)) errors.push(`${path}.${key} required`);
    if (schema.additionalProperties === false) for (const key of Object.keys(value)) if (!schema.properties?.[key]) errors.push(`${path}.${key} unexpected`);
    if (extra) for (const key of Object.keys(value)) if (!schema.properties?.[key]) errors.push(...problems(extra, value[key], `${path}.${key}`));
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

for (const backend of ['sqlite', 'postgres']) test(backend + ': live Kindle budget and party donations reads match the schemas', async t => {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  const route = name => name === 'kindle-budget' ? 'kindle/budget' : name;
  const get = async (name, user) => {
    const res = await r.call(route(name), user);
    assert.equal(res.status, 200, name + ': ' + JSON.stringify(res.data).slice(0, 500));
    ok(schemas[name], res.data);
    return res.data;
  };
  const fail = async (name, user, status, expected) => {
    const res = await r.call(route(name), user);
    assert.equal(res.status, status, name + ': ' + JSON.stringify(res.data));
    assert.deepEqual(res.data, expected);
    ok(errorOff, res.data);
    assert.ok(problems(schemas[name], res.data).length > 0, 'error passed as a success response');
  };
  const run = (sql, ...args) => r.db.prepare(sql).bind(...args).run();
  const replace = (value, change) => { const copy = structuredClone(value); change(copy); return copy; };
  const rejects = (name, value, changes) => {
    for (const [label, change] of changes) {
      const bad = replace(value, change);
      assert.ok(problems(schemas[name], bad).length > 0, name + ' invalid response passed: ' + label);
    }
  };

  await r.call('citizen', 'alice'); await r.call('citizen', 'bob');
  await run("UPDATE citizens SET nation_id='kindle' WHERE clerk_user_id IN ('alice','bob')");
  const now = 1_800_000_000, dayStart = Math.floor(now / 7200) * 7200;
  r.setNow(now * 1000);

  // Both routes return 404 while their own flag is off, and remain independent.
  const notFound = { error: 'Not found.', reason: 'not_found' };
  for (const name of names) {
    await fail(name, 'alice', 404, notFound);
    await fail(name, null, 404, notFound);
  }
  r.setFixtureEnv('HARIMU_KINDLE_BUDGET_VIEW_ENABLED', 'true');
  await fail('party-donations', 'alice', 404, notFound);
  r.setFixtureEnv('HARIMU_KINDLE_BUDGET_VIEW_ENABLED', 'false');
  r.setFixtureEnv('HARIMU_PARTY_DONATIONS_ENABLED', 'true');
  await fail('kindle-budget', 'alice', 404, notFound);
  r.setFixtureEnv('HARIMU_KINDLE_BUDGET_VIEW_ENABLED', 'true');

  // Budget: empty, then populated from every ledger source.
  const others = ['Defense', 'Infrastructure', 'Culture, propaganda and faith', 'Administration', 'Reserves'];
  const categories = welfare => ['Defense', 'Infrastructure', 'Welfare', 'Culture, propaganda and faith', 'Administration', 'Reserves']
    .map(name => ({ name, spentMinor: name === 'Welfare' ? welfare : null }));
  const base = { treasuryMinor: 0, todayTaxMinor: 0, gameDayStartsAt: new Date(dayStart * 1000).toISOString(), ratePercent: 0, rateSource: 'set by the AI Assembly', categories: categories(null) };
  assert.deepEqual(await get('kindle-budget', 'alice'), { budget: base });
  r.setFixtureEnv('HARIMU_KINDLE_SALES_TAX_ENABLED', 'true');
  assert.deepEqual(await get('kindle-budget', 'alice'), { budget: { ...base, salesTaxTodayMinor: 0 } });

  const tax = async (id, user, gross, amount, at) => {
    const iso = new Date(at * 1000).toISOString();
    await run("INSERT INTO work_shifts (id,clerk_user_id,work_order_id,order_name,output,capacity_spent,started_at,completes_at,claimed_at) VALUES (?,?,'harvest','Harvest','food',1,?,?,?)", id, user, iso, iso, iso);
    await run("INSERT INTO shift_settlements (shift_id,clerk_user_id,wage_minor,item,quantity,settled_at) VALUES (?,?,?,'food',1,?)", id, user, gross, iso);
    await run('INSERT INTO shift_income_tax (shift_id,clerk_user_id,gross_minor,tax_minor,rate_percent,settled_at) VALUES (?,?,?,?,15,?)', id, user, gross, amount, iso);
  };
  await tax('r9-old', 'alice', 1000, 150, dayStart - 1);
  await tax('r9-today', 'alice', 2000, 300, dayStart);
  for (const [id, at, amount] of [['r9-f1', dayStart - 1, 7], ['r9-f2', dayStart, 5]]) {
    await run("INSERT INTO player_listings (id,seller_id,item,quantity,unit_minor,created_at) VALUES (?,'bob','food',1,100,1)", 'l-' + id);
    await run("INSERT INTO player_fills (request_id,listing_id,buyer_id,seller_id,item,quantity,amount_minor,filled_at) VALUES (?,?,'alice','bob','food',1,100,?)", id, 'l-' + id, at);
    await run("INSERT INTO player_fill_sales_tax (request_id,seller_id,tax_minor,charged_at) VALUES (?,'bob',?,?)", id, amount, at);
  }
  const shield = (key, credit, status, reason) => run(
    'INSERT INTO savings_shield_credits (absence_key,clerk_user_id,absence_started_at,returned_at,balance_minor,index_start_tenths,index_end_tenths,credit_minor,status,reason) VALUES (?,?,?,?,10000,1000,1100,?,?,?)',
    key, 'alice', now - 40 * 86400, now, credit, status, reason);
  await shield('r9-skip', 0, 'skipped', 'no_index_rise');
  assert.equal((await get('kindle-budget', 'alice')).budget.categories[2].spentMinor, null, 'skipped credit is not spending');
  await shield('r9-paid', 750, 'paid', 'paid');
  await run("UPDATE economy_funds SET initial_minor = 5000 WHERE id = 'kindle-treasury'");
  await run("UPDATE citizens SET display_name=NULL WHERE clerk_user_id='bob'");
  r.setFixtureEnv('HARIMU_KINDLE_INCOME_TAX_ENABLED', 'true');
  const populated = await get('kindle-budget', 'bob');
  assert.deepEqual(populated, { budget: { ...base, treasuryMinor: 5000 + 450 + 12 - 750, todayTaxMinor: 300, salesTaxTodayMinor: 5, ratePercent: 15, categories: categories(750) } });
  r.setFixtureEnv('HARIMU_KINDLE_SALES_TAX_ENABLED', 'false');
  const { salesTaxTodayMinor, ...withoutSales } = populated.budget;
  assert.equal(salesTaxTodayMinor, 5);
  assert.deepEqual(await get('kindle-budget', 'alice'), { budget: withoutSales });
  // The reader passes the subtracted balance through unchanged, so a negative treasury is still an integer.
  await shield('r9-large', 10000, 'paid', 'paid');
  assert.equal((await get('kindle-budget', 'alice')).budget.treasuryMinor, populated.budget.treasuryMinor - 10000);

  await run("UPDATE citizens SET nation_id='korund' WHERE clerk_user_id='bob'");
  await fail('kindle-budget', null, 401, { error: 'Sign in required.' });
  await fail('kindle-budget', 'bob', 403, { error: 'The Kindle budget is shown to Kindle citizens.' });

  // Donations: named and unnamed donors, empty and populated parties.
  const emptyDonations = await get('party-donations', 'alice');
  assert.deepEqual(emptyDonations.donations.parties.map(p => [p.id, p.raisedMinor, p.recent]), [
    ['steady-hand', 0, []], ['open-ledger', 0, []], ['dockside-builders', 0, []]]);
  assert.deepEqual(emptyDonations.donations.givenThisWeek, {});
  assert.equal(emptyDonations.eligible, false);

  r.setFixtureEnv('NEXT_PUBLIC_HARIMU_DEVELOPMENT_PREVIEW', 'true');
  r.setFixtureEnv('HARIMU_ACCOUNT_ELECTION_POC_ENABLED', 'true');
  await run("UPDATE citizens SET nation_id='kindle' WHERE clerk_user_id='bob'");
  for (const user of ['alice', 'bob']) {
    await run("INSERT INTO citizen_economy_events (id,clerk_user_id,kind,item,quantity_delta,wallet_delta,occurred_at) VALUES (?,?,'sell','fixture-cash',-1,20000,1)", randomUUID(), user);
  }
  const give = async (user, partyId, amountMinor) => {
    const res = await r.call('party-donations', user, { partyId, amountMinor, requestId: randomUUID() });
    assert.equal(res.status, 200, JSON.stringify(res.data));
  };
  await give('alice', 'open-ledger', 1000);
  r.setNow((now + 60) * 1000);
  await give('bob', 'open-ledger', 250);
  r.setNow((now + 120) * 1000);
  await give('alice', 'steady-hand', 400);

  const alice = await get('party-donations', 'alice');
  assert.equal(alice.eligible, true);
  assert.equal(alice.donations.capMinor, 50000);
  assert.deepEqual(alice.donations.givenThisWeek, { 'open-ledger': 1000, 'steady-hand': 400 });
  const party = (data, id) => data.donations.parties.find(p => p.id === id);
  assert.equal(party(alice, 'open-ledger').raisedMinor, 1250);
  assert.deepEqual(party(alice, 'open-ledger').recent, [
    { donor: 'A citizen', amountMinor: 250, donatedAt: now + 60 },
    { donor: 'Private alice', amountMinor: 1000, donatedAt: now }]);
  assert.deepEqual(party(alice, 'steady-hand').recent, [{ donor: 'Private alice', amountMinor: 400, donatedAt: now + 120 }]);
  assert.deepEqual(party(alice, 'dockside-builders').recent, []);
  assert.deepEqual((await get('party-donations', 'bob')).donations.givenThisWeek, { 'open-ledger': 250 });

  const anon = await get('party-donations', null);
  assert.deepEqual(anon, { donations: { ...alice.donations, givenThisWeek: {} }, eligible: false });
  await run("UPDATE citizens SET nation_id='korund' WHERE clerk_user_id='bob'");
  assert.deepEqual(await get('party-donations', 'bob'), anon);

  await run('INSERT INTO party_donations (request_id,clerk_user_id,party_id,amount_minor,week,donated_at) VALUES (?,?,?,?,?,?)',
    'r9-limit-seed', 'alice', 'dockside-builders', 1, Math.floor(now / 604800), now - 1);
  for (let i = 0; i < 20; i++) await run('INSERT INTO party_donations (request_id,clerk_user_id,party_id,amount_minor,week,donated_at) VALUES (?,?,?,?,?,?)',
    'r9-limit-' + i, 'alice', 'dockside-builders', 2, Math.floor(now / 604800), now - 10);
  const capped = party(await get('party-donations', 'alice'), 'dockside-builders');
  assert.equal(capped.raisedMinor, 41);
  assert.equal(capped.recent.length, 20);

  r.setNow((Math.floor(now / 604800) + 1) * 604800 * 1000);
  const nextWeek = await get('party-donations', 'alice');
  assert.deepEqual(nextWeek.donations.givenThisWeek, {});
  assert.equal(party(nextWeek, 'open-ledger').raisedMinor, 1250);

  rejects('kindle-budget', populated, [
    ['missing budget', v => { delete v.budget; }],
    ['extra top-level key', v => { v.extra = true; }],
    ['fractional treasury', v => { v.budget.treasuryMinor = 1.5; }],
    ['negative tax', v => { v.budget.todayTaxMinor = -1; }],
    ['null sales tax', v => { v.budget.salesTaxTodayMinor = null; }],
    ['bad date', v => { v.budget.gameDayStartsAt = 1; }],
    ['unknown rate', v => { v.budget.ratePercent = 20; }],
    ['short categories', v => { v.budget.categories.pop(); }],
    ['unknown category', v => { v.budget.categories[0].name = 'Unknown'; }],
    ['zero welfare', v => { v.budget.categories[2].spentMinor = 0; }],
    ['string welfare', v => { v.budget.categories[2].spentMinor = '750'; }],
    ...others.map(name => [name + ' spending', v => { v.budget.categories.find(c => c.name === name).spentMinor = 1; }])
  ]);
  rejects('party-donations', alice, [
    ['missing eligible', v => { delete v.eligible; }],
    ['null eligible', v => { v.eligible = null; }],
    ['extra top-level key', v => { v.extra = true; }],
    ['null donor', v => { v.donations.parties[1].recent[0].donor = null; }],
    ['zero donation', v => { v.donations.parties[1].recent[0].amountMinor = 0; }],
    ['string donation time', v => { v.donations.parties[1].recent[0].donatedAt = 'now'; }],
    ['extra donor field', v => { v.donations.parties[1].recent[0].userId = 'alice'; }],
    ['too many recent', v => { const p = v.donations.parties[1]; p.recent = Array(21).fill(p.recent[0]); }],
    ['string weekly total', v => { v.donations.givenThisWeek['open-ledger'] = '1000'; }],
    ['null weekly totals', v => { v.donations.givenThisWeek = null; }]
  ]);
  for (const schema of Object.values(schemas)) {
    assert.equal(schema.$schema, 'https://json-schema.org/draft/2020-12/schema');
    assert.equal('$id' in schema, false);
  }
});
