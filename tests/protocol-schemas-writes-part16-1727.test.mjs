/** #1727: v1 HTTP JSON Schemas for gameplay POST writes part 16: POST /api/citizen market group. Live handlers on SQLite and Postgres. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';

const read = name => JSON.parse(readFileSync(new URL(`../protocol/schemas/v1/http/${name}.json`, import.meta.url), 'utf8'));
const request = read('citizen-post-market-request');
const response = read('citizen-post-market-response');
const errorEnvelope = read('error-envelope');
const citizenGet = read('citizen');

function problems(s, v, path = '$', root = s) {
  const errors = [], fail = why => errors.push(`${path} ${why}`);
  if (s.$ref) return problems(root.$defs[s.$ref.replace('#/$defs/', '')], v, path, root);
  const isObject = v !== null && typeof v === 'object' && !Array.isArray(v);
  const typeOk = t => t === 'object' ? isObject : t === 'array' ? Array.isArray(v) : t === 'null' ? v === null
    : t === 'integer' ? Number.isInteger(v) : t === 'number' ? Number.isFinite(v) : typeof v === t;
  if (s.anyOf && !s.anyOf.some(sub => !problems(sub, v, path, root).length)) fail('anyOf');
  if (s.oneOf && s.oneOf.filter(sub => !problems(sub, v, path, root).length).length !== 1) fail('oneOf');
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
      if (s.properties && Object.hasOwn(s.properties, k)) errors.push(...problems(s.properties[k], v[k], `${path}.${k}`, root));
      else if (s.additionalProperties === false) errors.push(`${path}.${k} unexpected`);
    }
  }
  if (Array.isArray(v)) {
    if ((s.minItems !== undefined && v.length < s.minItems) || (s.maxItems !== undefined && v.length > s.maxItems)) fail('item count');
    if (s.items) v.forEach((item, i) => errors.push(...problems(s.items, item, `${path}[${i}]`, root)));
  }
  return errors;
}
const ok = (s, v, label) => assert.deepEqual(problems(s, v), [], `${label}: ${JSON.stringify(v).slice(0, 300)}`);

test('the part 16 market write schemas pin required lists and core field types', () => {
  assert.equal(request.$schema, 'https://json-schema.org/draft/2020-12/schema');
  assert.equal(response.$schema, 'https://json-schema.org/draft/2020-12/schema');
  assert.match(request.description, /market-trade, create-listing, buy-listing and cancel-listing/);
  assert.match(response.description, /market-trade, create-listing, buy-listing and cancel-listing/);
  assert.match(request.description, /Only these four actions are covered/);
  assert.match(response.description, /Only these four actions are covered/);
  assert.equal(request.oneOf.length, 4);
  assert.deepEqual(request.oneOf[0].required, ['action', 'side', 'item', 'quantity']);
  assert.deepEqual(request.oneOf[1].required, ['action', 'item', 'quantity', 'unitMinor']);
  assert.deepEqual(request.oneOf[2].required, ['action', 'listingId']);
  assert.deepEqual(request.oneOf[3].required, ['action', 'listingId']);
  assert.equal(request.oneOf[0].additionalProperties, true);
  assert.deepEqual(request.oneOf[0].properties.side.enum, ['buy', 'sell']);
  assert.deepEqual(response.oneOf[0].required, ['status', 'aurellePlan', 'economy', 'market', 'playerMarket', 'capacity']);
  assert.deepEqual(response.$defs.listing.required, ['status', 'aurellePlan', 'economy', 'playerMarket']);
  assert.equal(response.oneOf[0].properties.aurellePlan.type, 'object');
  assert.equal(response.oneOf[0].properties.economy.type, 'object');
  assert.equal(response.oneOf[0].properties.market.type, 'object');
  assert.equal(response.oneOf[0].properties.playerMarket.type, 'object');
  assert.equal(response.oneOf[0].properties.capacity.type, 'integer');
  assert.equal(citizenGet.properties.aurellePlan.type, 'object');
  assert.equal(citizenGet.properties.economy.type, 'object');
  assert.equal(citizenGet.properties.market.type, 'object');
  assert.equal(citizenGet.properties.playerMarket.type, 'object');
  assert.deepEqual(citizenGet.properties.profile.properties.displayName.type, ['string', 'null']);
  assert.equal(response.oneOf[0].properties.capacity.minimum, undefined);
});

for (const backend of ['sqlite', 'postgres']) test(`${backend}: live market citizen writes match the schemas`, async t => {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  const call = (user, body, key) => r.call('citizen', user, body, 'https://fixture.invalid', '', key ? { 'Idempotency-Key': key } : {});
  const post = async (user, body, key) => {
    ok(request, body, `${body.action} request`);
    const res = await call(user, body, key);
    assert.equal(res.status, 200, `${body.action}: ${JSON.stringify(res.data).slice(0, 500)}`);
    ok(response, res.data, `${body.action} response`);
    return res.data;
  };
  const fail = async (user, body, status, key) => {
    const res = await call(user, body, key);
    assert.equal(res.status, status, `${JSON.stringify(body)}: ${JSON.stringify(res.data).slice(0, 500)}`);
    assert.equal(typeof res.data.error, 'string');
    assert.ok(problems(response, res.data).length > 0, 'error passed as a success response');
    return res.data;
  };
  r.setFixtureEnv('HARIMU_PROTOCOL_HEADER_ENABLED', 'true');
  r.setOrderBook(false);
  for (const body of [
    { action: 'market-trade', side: 'buy', item: 'food', quantity: 1, requestId: randomUUID() },
    { action: 'create-listing', item: 'food', quantity: 1, unitMinor: 100, requestId: randomUUID() },
    { action: 'buy-listing', listingId: randomUUID(), requestId: randomUUID() },
    { action: 'cancel-listing', listingId: randomUUID(), requestId: randomUUID() },
  ]) {
    const signedOut = await call(null, body);
    assert.equal(signedOut.status, 401);
    ok(errorEnvelope, signedOut.data, `${body.action} signed out`);
  }

  const enrolled = await r.call('citizen', 'unnamed', { action: 'enroll', nationId: 'kindle', expectedNationId: null });
  assert.equal(enrolled.status, 200, JSON.stringify(enrolled.data).slice(0, 500));
  assert.equal((await r.db.prepare("SELECT display_name FROM citizens WHERE clerk_user_id='unnamed'").first()).display_name, null);
  const unnamedGet = await r.call('citizen', 'unnamed');
  assert.equal(unnamedGet.data.profile.displayName, null);
  ok(citizenGet, unnamedGet.data, 'unnamed GET');
  await r.call('citizen', 'alice'); await r.call('citizen', 'bob');

  const sold = await post('unnamed', { action: 'market-trade', side: 'sell', item: 'food', quantity: 1, requestId: randomUUID().toUpperCase(), extra: true });
  assert.equal(sold.replayed, undefined);
  assert.equal(sold.market.available, true);
  assert.equal(typeof sold.capacity, 'number');
  const harvest = await r.call('citizen', 'alice', { action: 'commit-work', workOrderId: 'harvest' });
  assert.equal(harvest.status, 200, JSON.stringify(harvest.data).slice(0, 500));
  r.setNow(Date.parse(harvest.data.shifts[0].completesAt));
  assert.equal((await r.call('citizen', 'alice', { action: 'claim-work', shiftId: harvest.data.shifts[0].id })).status, 200);
  await post('alice', { action: 'market-trade', side: 'sell', item: 'food', quantity: 2, requestId: randomUUID() });
  const buyBody = { action: 'market-trade', side: 'buy', item: 'food', quantity: 1, requestId: randomUUID() };
  const bought = await post('alice', buyBody);
  assert.equal(bought.replayed, undefined);
  assert.deepEqual(await post('alice', { action: 'market-trade', side: 'buy', item: 'food', quantity: 1 }, buyBody.requestId), { ...bought, replayed: true });
  await post('alice', { action: 'market-trade', side: 'buy', item: 'knowledge', quantity: 1, requestId: randomUUID() });

  const started = await r.call('citizen', 'alice', { action: 'commit-work', workOrderId: 'freight' });
  assert.equal(started.status, 200, JSON.stringify(started.data).slice(0, 500));
  r.setNow(Date.parse(started.data.shifts[0].completesAt));
  assert.equal((await r.call('citizen', 'alice', { action: 'claim-work', shiftId: started.data.shifts[0].id })).status, 200);
  await post('alice', { action: 'market-trade', side: 'sell', item: 'materials', quantity: 1, requestId: randomUUID() });

  const listingId = randomUUID();
  const listed = await post('alice', { action: 'create-listing', item: 'food', quantity: 1, unitMinor: 100, requestId: listingId.toUpperCase() });
  assert.equal(listed.market, undefined);
  assert.equal(listed.capacity, undefined);
  assert.equal(listed.playerMarket.listings.some(lot => lot.id === listingId && lot.mine && lot.status === 'open'), true);
  assert.deepEqual(await post('alice', { action: 'create-listing', item: 'food', quantity: 1, unitMinor: 100 }, listingId), { ...listed, replayed: true });

  await post('bob', { action: 'market-trade', side: 'sell', item: 'food', quantity: 1, requestId: randomUUID() });
  r.setFixtureEnv('HARIMU_CITY_LOCAL_BOOKS_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_KINDLE_SALES_TAX_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_NEWCOMER_TRANSFER_CAP_ENABLED', 'true');
  const fillId = randomUUID();
  const filled = await post('bob', { action: 'buy-listing', listingId: listingId.toUpperCase(), requestId: fillId });
  assert.equal(filled.playerMarket.newcomerCap.remainingMinor < 20000, true);
  assert.deepEqual(await post('bob', { action: 'buy-listing', listingId }, fillId), { ...filled, replayed: true });

  const cancelId = randomUUID(), cancelReq = randomUUID();
  await post('alice', { action: 'create-listing', item: 'food', quantity: 1, unitMinor: 50, requestId: cancelId });
  await r.db.prepare("UPDATE citizens SET nation_id='korund' WHERE clerk_user_id='alice'").run();
  const cancelled = await post('alice', { action: 'cancel-listing', listingId: cancelId, requestId: cancelReq });
  assert.equal(cancelled.playerMarket.available, false);
  assert.deepEqual(await post('alice', { action: 'cancel-listing', listingId: cancelId }, cancelReq), { ...cancelled, replayed: true });

  for (const nation of ['korund', 'aurelle', 'hoarvale']) {
    await r.db.prepare("UPDATE citizens SET nation_id=? WHERE clerk_user_id='bob'").bind(nation).run();
    await fail('bob', { action: 'market-trade', side: 'buy', item: 'food', quantity: 1, requestId: randomUUID() }, 409);
    await fail('bob', { action: 'create-listing', item: 'food', quantity: 1, unitMinor: 100, requestId: randomUUID() }, 409);
  }

  r.setFixtureEnv('HARIMU_PROTOCOL_HEADER_ENABLED', 'false');
  for (const body of [
    { action: 'market-trade', side: 'sell', item: 'food', quantity: 1 },
    { action: 'create-listing', item: 'food', quantity: 1, unitMinor: 100 },
    { action: 'buy-listing', listingId: randomUUID() },
    { action: 'cancel-listing', listingId: randomUUID() },
  ]) {
    const off = await call('unnamed', body, randomUUID());
    assert.equal(off.status, 400, body.action);
    ok(errorEnvelope, off.data, `${body.action} header flag off`);
  }
  const invalid = await fail('unnamed', { action: 'market-trade', side: 'buy', item: 'food', quantity: 1, requestId: 'not-a-uuid' }, 400);
  ok(errorEnvelope, invalid, 'invalid request');

  const badRequest = [
    {}, { action: 'household-meal', requestId: randomUUID() },
    { action: 'market-trade', item: 'food', quantity: 1, requestId: randomUUID() },
    { action: 'market-trade', side: 'buy', item: 'weapon', quantity: 1, requestId: randomUUID() },
    { action: 'market-trade', side: 'sell', item: 'food', quantity: 11, requestId: randomUUID() },
    { action: 'create-listing', item: 'food', quantity: 1, requestId: randomUUID() },
    { action: 'create-listing', item: 'food', quantity: 1, unitMinor: 1001, requestId: randomUUID() },
    { action: 'buy-listing', requestId: randomUUID() },
    { action: 'cancel-listing', listingId: 'bad', requestId: randomUUID() },
  ];
  for (const body of badRequest) assert.ok(problems(request, body).length > 0, `request passed validation: ${JSON.stringify(body)}`);
  const badResponse = [
    { error: 'Invalid request.' }, { ...bought, extra: true }, { ...bought, capacity: '18' },
    { ...listed, market: {} }, { ...filled, replayed: false }, { ...cancelled, playerMarket: [] },
  ];
  for (const body of badResponse) assert.ok(problems(response, body).length > 0, 'invalid response passed validation');
  ok(response, { ...bought, market: { ...bought.market, futureFlagField: true } }, 'open market accepts future fields');
});
