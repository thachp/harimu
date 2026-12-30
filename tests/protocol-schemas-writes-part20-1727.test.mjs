/** #1727: v1 HTTP JSON Schemas for gameplay POST writes part 20: market orders, congregation donations and party donations. Live handlers on SQLite and Postgres. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';

const read = name => JSON.parse(readFileSync(new URL(`../protocol/schemas/v1/http/${name}.json`, import.meta.url), 'utf8'));
const routes = ['market-orders', 'congregations-donations', 'party-donations'];
const schemas = Object.fromEntries(routes.map(r => [r, { request: read(`${r}-post-request`), response: read(`${r}-post-response`) }]));
const errorEnvelope = read('error-envelope');

function problems(s, v, path = '$') {
  const errors = [], fail = why => errors.push(`${path} ${why}`);
  const isObject = v !== null && typeof v === 'object' && !Array.isArray(v);
  const typeOk = t => t === 'object' ? isObject : t === 'array' ? Array.isArray(v) : t === 'null' ? v === null
    : t === 'integer' ? Number.isInteger(v) : t === 'number' ? Number.isFinite(v) : typeof v === t;
  if (s.anyOf && !s.anyOf.some(sub => !problems(sub, v, path).length)) fail('anyOf');
  if (s.oneOf && s.oneOf.filter(sub => !problems(sub, v, path).length).length !== 1) fail('oneOf');
  if ('const' in s && v !== s.const) fail('const');
  if (s.enum && !s.enum.includes(v)) fail('enum');
  if (s.type !== undefined && ![].concat(s.type).some(typeOk)) fail('type');
  if (typeof v === 'number' && ((s.minimum !== undefined && v < s.minimum) || (s.maximum !== undefined && v > s.maximum))) fail('range');
  if (typeof v === 'string') {
    if (s.pattern && !new RegExp(s.pattern).test(v)) fail('pattern');
    if ((s.minLength !== undefined && v.length < s.minLength) || (s.maxLength !== undefined && v.length > s.maxLength)) fail('length');
  }
  if (isObject) {
    for (const k of s.required ?? []) if (!(k in v)) errors.push(`${path}.${k} required`);
    for (const k of Object.keys(v)) {
      if (s.properties && Object.hasOwn(s.properties, k)) errors.push(...problems(s.properties[k], v[k], `${path}.${k}`));
      else if (s.additionalProperties === false) errors.push(`${path}.${k} unexpected`);
      else if (s.additionalProperties && typeof s.additionalProperties === 'object') errors.push(...problems(s.additionalProperties, v[k], `${path}.${k}`));
    }
  }
  if (Array.isArray(v)) {
    if ((s.minItems !== undefined && v.length < s.minItems) || (s.maxItems !== undefined && v.length > s.maxItems)) fail('item count');
    if (s.items) v.forEach((item, i) => errors.push(...problems(s.items, item, `${path}[${i}]`)));
  }
  return errors;
}
const ok = (s, v, label) => assert.deepEqual(problems(s, v), [], `${label}: ${JSON.stringify(v).slice(0, 300)}`);

for (const backend of ['sqlite', 'postgres']) test(`${backend}: live market-order and donation writes match the schemas`, async t => {
  const r = await localRuntime({ backend, accountElection: true }); t.after(() => r.close());
  const endpoint = route => route === 'market-orders' ? 'market/orders' : route === 'congregations-donations' ? 'congregations/donations' : route;
  const post = async (route, user, body, key) => {
    ok(schemas[route].request, body, `${route} request`);
    const res = await r.call(endpoint(route), user, body, 'https://fixture.invalid', '', key ? { 'Idempotency-Key': key } : {});
    assert.equal(res.status, 200, `${route}: ${JSON.stringify(res.data).slice(0, 400)}`);
    ok(schemas[route].response, res.data, `${route} response`);
    return res.data;
  };
  const fund = (u, cash, fruit) => r.db.batch([
    r.db.prepare("INSERT INTO citizen_economy_events (id,clerk_user_id,kind,item,quantity_delta,wallet_delta,occurred_at) VALUES (?,?,'sell','fixture-cash',-1,?,1)").bind(randomUUID(), u, cash),
    ...(fruit ? [r.db.prepare("INSERT INTO citizen_economy_events (id,clerk_user_id,kind,item,quantity_delta,wallet_delta,occurred_at) VALUES (?,?,'buy','fruit',?,-1,1)").bind(randomUUID(), u, fruit)] : []),
  ]);
  const join = async u => {
    await r.call('faith', u, { action: 'choose-faith', faithId: 'kinward-rite', requestId: randomUUID() });
    const joined = await r.call('congregations', u, { action: 'join-congregation', requestId: randomUUID() });
    assert.equal(joined.status, 200, JSON.stringify(joined.data));
  };

  const marketOut = await r.call('market/orders', null, { action: 'market-order-place', requestId: randomUUID(), side: 'buy', good: 'fruit', qty: 1, limitUnitMinor: 10 });
  assert.equal(marketOut.status, 401); ok(errorEnvelope, marketOut.data, 'market signed out');
  const marketOff = await r.call('market/orders', 'alice', { action: 'market-order-place', requestId: randomUUID(), side: 'buy', good: 'fruit', qty: 1, limitUnitMinor: 10 });
  assert.equal(marketOff.status, 403); ok(errorEnvelope, marketOff.data, 'market flag off');
  const congOff = await r.call('congregations/donations', 'alice', { amountMinor: 100, requestId: randomUUID() });
  assert.equal(congOff.status, 404); ok(errorEnvelope, congOff.data, 'congregation donations flag off');
  const partyOff = await r.call('party-donations', 'alice', { partyId: 'open-ledger', amountMinor: 100, requestId: randomUUID() });
  assert.equal(partyOff.status, 404); ok(errorEnvelope, partyOff.data, 'party donations flag off');

  r.setOrderBook(true);
  r.setFaith(true);
  r.setFixtureEnv('HARIMU_CONGREGATION_DONATIONS_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_PARTY_DONATIONS_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_PROTOCOL_HEADER_ENABLED', 'true');
  const congOut = await r.call('congregations/donations', null, { amountMinor: 100, requestId: randomUUID() });
  assert.equal(congOut.status, 401); ok(errorEnvelope, congOut.data, 'congregation donations signed out');
  const partyOut = await r.call('party-donations', null, { partyId: 'open-ledger', amountMinor: 100, requestId: randomUUID() });
  assert.equal(partyOut.status, 401); ok(errorEnvelope, partyOut.data, 'party donations signed out');

  await fund('alice', 5000, 0); await fund('bob', 5000, 10);
  await r.db.prepare("UPDATE citizens SET display_name=NULL WHERE clerk_user_id='bob'").run();
  assert.equal((await r.db.prepare("SELECT display_name FROM citizens WHERE clerk_user_id='bob'").first()).display_name, null);

  const buy = { action: 'market-order-place', requestId: randomUUID(), side: 'buy', good: 'fruit', qty: 2, limitUnitMinor: 20, extra: true };
  const placed = await post('market-orders', 'alice', buy);
  assert.equal(placed.replayed, undefined); assert.equal(placed.book.myOrders[0].id, buy.requestId);
  assert.equal((await post('market-orders', 'alice', buy)).replayed, true);
  const sellId = randomUUID();
  const sold = await post('market-orders', 'bob', { action: 'market-order-place', side: 'sell', good: 'fruit', qty: 1, limitUnitMinor: 15 }, sellId);
  assert.equal(sold.book.goods.find(g => g.good === 'fruit').lastTradeMinor, 20);
  const rest = { action: 'market-order-place', requestId: randomUUID(), side: 'buy', good: 'wood', qty: 1, limitUnitMinor: 10 };
  await post('market-orders', 'alice', rest);
  const cancel = { action: 'market-order-cancel', requestId: randomUUID(), orderId: rest.requestId };
  assert.equal((await post('market-orders', 'alice', cancel)).replayed, undefined);
  assert.equal((await post('market-orders', 'alice', cancel)).replayed, true);
  const refused = await r.call('market/orders', 'alice', { action: 'market-order-place', requestId: randomUUID(), side: 'buy', good: 'fruit', qty: 100, limitUnitMinor: 10000 });
  assert.equal(refused.status, 409); assert.equal(typeof refused.data.error, 'string'); assert.ok(refused.data.book);
  assert.ok(problems(errorEnvelope, refused.data).length > 0, 'order refusal is not the closed error envelope');
  assert.ok(problems(schemas['market-orders'].response, refused.data).length > 0, '409 passed as a success response');
  const badCmd = await r.call('market/orders', 'alice', { action: 'market-order-place', requestId: randomUUID(), side: 'buy', good: 'fruit', qty: 0, limitUnitMinor: 10 });
  assert.equal(badCmd.status, 400); ok(errorEnvelope, badCmd.data, 'market bad request');

  await join('alice'); await join('bob');
  const gift = { amountMinor: 400, requestId: randomUUID() };
  const given = await post('congregations-donations', 'alice', gift);
  assert.equal(given.donations.fundMinor, 400); assert.deepEqual(given.donations.yours.map(d => d.amountMinor), [400]);
  assert.equal((await post('congregations-donations', 'alice', gift)).donations.fundMinor, 400);
  const headerGift = randomUUID();
  assert.equal((await post('congregations-donations', 'bob', { amountMinor: 100 }, headerGift)).donations.yours[0].amountMinor, 100);
  const poor = await r.call('congregations/donations', 'alice', { amountMinor: 100000, requestId: randomUUID() });
  assert.equal(poor.status, 409); ok(errorEnvelope, poor.data, 'congregation insufficient');
  const notMember = await r.call('congregations/donations', 'alice', { amountMinor: 0, requestId: randomUUID() });
  assert.equal(notMember.status, 400); ok(errorEnvelope, notMember.data, 'congregation bad amount');

  const partyGift = { partyId: 'open-ledger', amountMinor: 300, requestId: randomUUID() };
  const donated = await post('party-donations', 'alice', partyGift);
  assert.equal(donated.donations.parties.find(p => p.id === 'open-ledger').raisedMinor, 300);
  assert.equal(donated.donations.givenThisWeek['open-ledger'], 300);
  assert.equal((await post('party-donations', 'alice', partyGift)).donations.givenThisWeek['open-ledger'], 300);
  const unnamed = await post('party-donations', 'bob', { partyId: 'steady-hand', amountMinor: 200 }, randomUUID());
  assert.equal(unnamed.donations.parties.find(p => p.id === 'steady-hand').recent[0].donor, 'A citizen');
  const unknown = await r.call('party-donations', 'alice', { partyId: 'nope', amountMinor: 100, requestId: randomUUID() });
  assert.equal(unknown.status, 400); ok(errorEnvelope, unknown.data, 'unknown party');
  const cap = await r.call('party-donations', 'alice', { partyId: 'open-ledger', amountMinor: 50001, requestId: randomUUID() });
  assert.equal(cap.status, 409); ok(errorEnvelope, cap.data, 'party cap');

  const bad = (route, kind, v, label) => assert.ok(problems(schemas[route][kind], v).length > 0, `${route} ${label} passed validation`);
  bad('market-orders', 'request', { action: 'market-order-place', requestId: randomUUID(), side: 'buy', good: 'fruit', qty: 1 }, 'place without price');
  bad('market-orders', 'request', { action: 'market-order-place', requestId: randomUUID(), side: 'hold', good: 'fruit', qty: 1, limitUnitMinor: 10 }, 'unknown side');
  bad('market-orders', 'request', { action: 'market-order-cancel', requestId: randomUUID() }, 'cancel without orderId');
  bad('market-orders', 'request', { action: 'market-order-cancel', requestId: randomUUID(), orderId: 'nope' }, 'orderId not uuid');
  bad('market-orders', 'response', { error: 'Sign in required.' }, 'error body');
  bad('market-orders', 'response', { status: 200 }, 'missing book');
  bad('congregations-donations', 'request', { requestId: randomUUID() }, 'missing amount');
  bad('congregations-donations', 'request', { amountMinor: 0, requestId: randomUUID() }, 'zero amount');
  bad('congregations-donations', 'request', { amountMinor: 1.5, requestId: randomUUID() }, 'fractional amount');
  bad('congregations-donations', 'response', { error: 'Not found.' }, 'error body');
  bad('party-donations', 'request', { amountMinor: 100, requestId: randomUUID() }, 'missing partyId');
  bad('party-donations', 'request', { partyId: 'nope', amountMinor: 100, requestId: randomUUID() }, 'unknown party');
  bad('party-donations', 'request', { partyId: 'open-ledger', amountMinor: 100, requestId: 'short' }, 'short requestId');
  bad('party-donations', 'response', { donations: donated.donations, eligible: true }, 'GET-only eligible');
  bad('party-donations', 'response', { error: 'Not found.' }, 'error body');
  ok(schemas['market-orders'].request, { action: 'market-order-place', requestId: randomUUID(), side: 'buy', good: 'fruit', qty: 1, limitUnitMinor: 10, orderId: randomUUID() }, 'place ignores cancel field');
  ok(schemas['party-donations'].response, { donations: { ...unnamed.donations, parties: unnamed.donations.parties.map(p => ({ ...p, recent: p.recent.map(d => ({ ...d, donor: 'A citizen' })) })) } }, 'unnamed donor stays a string');
});
