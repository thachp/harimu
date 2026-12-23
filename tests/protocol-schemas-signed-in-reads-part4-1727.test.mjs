/** #1727: v1 HTTP JSON Schemas for signed-in player reads part 4. Live handlers only. No flag, no runtime change.
 *  Checker is the same JSON Schema subset as tests/protocol-schemas-signed-in-reads-part2-1727.test.mjs. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';

const read = file => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));
const names = ['market-orders', 'global-chat', 'dm-chat', 'party-chat'];
const schemas = Object.fromEntries(names.map(name => [name, read(`protocol/schemas/v1/http/${name}.json`)]));
const errorOff = read('protocol/schemas/v1/http/error-envelope.json');
const origin = 'https://fixture.invalid';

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

test('the four signed-in read schemas pin required lists, types and closed objects', () => {
  for (const name of names) {
    assert.equal(schemas[name].$schema, 'https://json-schema.org/draft/2020-12/schema');
    assert.equal(schemas[name].additionalProperties, false);
  }
  const required = {
    'market-orders': ['open'],
    'global-chat': ['messages', 'reportsEnabled'],
    'dm-chat': ['peerId', 'messages', 'reportsEnabled', 'blockedByMe'],
    'party-chat': ['partyId', 'messages'],
  };
  for (const [name, keys] of Object.entries(required)) assert.deepEqual(schemas[name].required, keys, name);
  assert.equal(schemas['market-orders'].properties.open.type, 'boolean');
  assert.deepEqual(schemas['market-orders'].properties.book.required, ['available', 'goods', 'myOrders']);
  assert.deepEqual(schemas['market-orders'].properties.book.properties.goods.items.properties.bestBidMinor.type, ['integer', 'null']);
  assert.equal(schemas['market-orders'].properties.book.properties.myOrders.items.properties.createdAt.type, 'string');
  assert.deepEqual(schemas['global-chat'].properties.messages.items.required, ['id', 'handle', 'nationId', 'body', 'postedAt', 'mine']);
  assert.equal(schemas['global-chat'].properties.messages.items.properties.postedAt.minimum, undefined, 'a stored instant stays unbounded');
  assert.deepEqual(schemas['dm-chat'].properties.messages.items.required, ['id', 'handle', 'body', 'postedAt', 'mine']);
  assert.equal(schemas['dm-chat'].properties.blockedByMe.type, 'boolean');
  assert.equal(schemas['dm-chat'].properties.messages.items.properties.postedAt.minimum, undefined);
  assert.deepEqual(schemas['party-chat'].properties.messages.items.required, ['id', 'handle', 'body', 'postedAt', 'mine']);
  assert.equal(schemas['party-chat'].properties.messages.items.properties.postedAt.type, 'integer');
  assert.ok(problems(schemas['market-orders'], {}).some(e => e.includes('open')));
  assert.ok(problems(schemas['market-orders'], { open: 'yes' }).some(e => e.includes('open')));
  assert.ok(problems(schemas['global-chat'], { messages: [] }).some(e => e.includes('reportsEnabled')));
  assert.ok(problems(schemas['global-chat'], { reportsEnabled: false, messages: [{ id: 'm', handle: 'h', nationId: 'kindle', body: 'b', postedAt: '1', mine: true }] }).some(e => e.includes('postedAt')));
  assert.ok(problems(schemas['dm-chat'], { peerId: 'bob', messages: [], reportsEnabled: false }).some(e => e.includes('blockedByMe')));
  assert.ok(problems(schemas['dm-chat'], { peerId: 'bob', messages: [{ id: 'm', handle: 'h', body: 'b', postedAt: 1, mine: 'yes' }], reportsEnabled: false, blockedByMe: false }).some(e => e.includes('mine')));
  assert.ok(problems(schemas['party-chat'], { messages: [] }).some(e => e.includes('partyId')));
  assert.ok(problems(schemas['party-chat'], { partyId: 'open-ledger', messages: [{ id: 'm', handle: 'h', body: 'b', postedAt: '1', mine: true }] }).some(e => e.includes('postedAt')));
});

for (const backend of ['sqlite', 'postgres']) test(`${backend}: live signed-in reads match the v1 HTTP schemas`, async t => {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  const signedOutMarket = await r.call('market/orders');
  assert.equal(signedOutMarket.status, 401); ok(errorOff, signedOutMarket.data);
  for (const route of ['global-chat', 'dm-chat', 'party-chat']) {
    const off = await r.call(route, null, undefined, origin, route === 'dm-chat' ? '?peer=bob' : '');
    assert.equal(off.status, 404); ok(errorOff, off.data);
  }
  r.setFixtureEnv('HARIMU_GLOBAL_CHAT_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_DM_CHAT_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_PARTY_CHAT_ENABLED', 'true');
  for (const [route, query] of [['global-chat', ''], ['dm-chat', '?peer=bob'], ['party-chat', '']]) {
    const signedOut = await r.call(route, null, undefined, origin, query);
    assert.equal(signedOut.status, 401); ok(errorOff, signedOut.data);
  }

  const closed = await r.call('market/orders', 'alice');
  assert.equal(closed.status, 200); ok(schemas['market-orders'], closed.data); assert.deepEqual(closed.data, { open: false });
  r.setOrderBook(true);
  const emptyBook = await r.call('market/orders', 'alice');
  assert.equal(emptyBook.status, 200); ok(schemas['market-orders'], emptyBook.data);
  assert.equal(emptyBook.data.open, true); assert.equal('ticker' in emptyBook.data, false); assert.equal('myFees' in emptyBook.data.book, false);
  assert.equal(emptyBook.data.book.goods[0].bestBidMinor, null); assert.deepEqual(emptyBook.data.book.myOrders, []);
  await r.db.prepare("INSERT INTO citizen_economy_events (id,clerk_user_id,kind,item,quantity_delta,wallet_delta,occurred_at) VALUES (?,?,'sell','fixture-cash',-1,?,1)").bind(randomUUID(), 'alice', 5000).run();
  const placed = await r.call('market/orders', 'alice', { action: 'market-order-place', requestId: randomUUID(), side: 'buy', good: 'fruit', qty: 2, limitUnitMinor: 50 });
  assert.equal(placed.status, 200, JSON.stringify(placed.data));
  const listed = await r.call('market/orders', 'alice');
  ok(schemas['market-orders'], listed.data); assert.equal(listed.data.book.myOrders[0].side, 'buy'); assert.equal(listed.data.book.goods[0].bestBidMinor, 50);
  r.setFixtureEnv('HARIMU_MARKET_TICKER_ENABLED', 'true');
  const ticked = await r.call('market/orders', 'alice');
  ok(schemas['market-orders'], ticked.data); assert.equal(ticked.data.ticker, true);
  await r.db.batch([
    r.db.prepare("INSERT INTO citizen_economy_events (id,clerk_user_id,kind,item,quantity_delta,wallet_delta,occurred_at) VALUES (?,?,'sell','fixture-cash',-1,?,1)").bind(randomUUID(), 'bob', 1000),
    r.db.prepare("INSERT INTO citizen_economy_events (id,clerk_user_id,kind,item,quantity_delta,wallet_delta,occurred_at) VALUES (?,?,'buy','fruit',?,-1,1)").bind(randomUUID(), 'bob', 10),
  ]);
  r.setFixtureEnv('HARIMU_MARKET_FEE_ENABLED', 'true');
  assert.equal((await r.call('market/orders', 'bob', { action: 'market-order-place', requestId: randomUUID(), side: 'sell', good: 'fruit', qty: 4, limitUnitMinor: 1000 })).status, 200);
  assert.equal((await r.call('market/orders', 'alice', { action: 'market-order-place', requestId: randomUUID(), side: 'buy', good: 'fruit', qty: 4, limitUnitMinor: 1000 })).status, 200);
  const filled = await r.call('market/orders', 'bob');
  ok(schemas['market-orders'], filled.data); assert.equal(typeof filled.data.book.goods[0].lastTradeMinor, 'number'); assert.equal(filled.data.book.myFees.length, 1);
  const badBook = structuredClone(filled.data); delete badBook.open;
  assert.ok(problems(schemas['market-orders'], badBook).some(e => e.includes('open')));
  badBook.open = true; badBook.book = { ...badBook.book, available: 'yes' };
  assert.ok(problems(schemas['market-orders'], badBook).some(e => e.includes('available')));

  const emptyGlobal = await r.call('global-chat', 'alice');
  assert.equal(emptyGlobal.status, 200); ok(schemas['global-chat'], emptyGlobal.data); assert.deepEqual(emptyGlobal.data.messages, []); assert.equal(emptyGlobal.data.reportsEnabled, false);
  assert.equal((await r.call('global-chat', 'alice', { action: 'post', id: randomUUID(), text: 'Global schema ping.' })).status, 200);
  r.setFixtureEnv('HARIMU_REPORTS_ENABLED', 'true');
  const globalPosted = await r.call('global-chat', 'bob');
  ok(schemas['global-chat'], globalPosted.data); assert.equal(globalPosted.data.messages[0].mine, false); assert.equal(globalPosted.data.messages[0].nationId, 'kindle'); assert.equal(globalPosted.data.reportsEnabled, true);
  const badGlobal = structuredClone(globalPosted.data); delete badGlobal.messages[0].nationId;
  assert.ok(problems(schemas['global-chat'], badGlobal).some(e => e.includes('nationId')));

  const emptyDm = await r.call('dm-chat', 'alice', undefined, origin, '?peer=bob');
  assert.equal(emptyDm.status, 200); ok(schemas['dm-chat'], emptyDm.data); assert.equal(emptyDm.data.peerId, 'bob'); assert.deepEqual(emptyDm.data.messages, []); assert.equal(emptyDm.data.blockedByMe, false);
  assert.equal((await r.call('dm-chat', 'alice', { action: 'post', peer: 'bob', id: randomUUID(), text: 'DM schema ping.' })).status, 200);
  const dmPosted = await r.call('dm-chat', 'bob', undefined, origin, '?peer=alice');
  ok(schemas['dm-chat'], dmPosted.data); assert.equal(dmPosted.data.messages[0].mine, false); assert.equal(dmPosted.data.reportsEnabled, true);
  assert.equal((await r.call('dm-chat', 'alice', { action: 'block', peer: 'bob' })).status, 200);
  const blocked = await r.call('dm-chat', 'alice', undefined, origin, '?peer=bob');
  ok(schemas['dm-chat'], blocked.data); assert.equal(blocked.data.blockedByMe, true);
  const badDm = structuredClone(blocked.data); badDm.messages[0] = { ...badDm.messages[0], postedAt: '1' };
  assert.ok(problems(schemas['dm-chat'], badDm).some(e => e.includes('postedAt')));

  await r.db.prepare('INSERT INTO party_members (clerk_user_id,party_id,joined_at) VALUES (?,?,?) ON CONFLICT(clerk_user_id) DO UPDATE SET party_id=excluded.party_id').bind('alice', 'open-ledger', Math.floor(r.now / 1000)).run();
  await r.db.prepare('INSERT INTO party_members (clerk_user_id,party_id,joined_at) VALUES (?,?,?) ON CONFLICT(clerk_user_id) DO UPDATE SET party_id=excluded.party_id').bind('bob', 'open-ledger', Math.floor(r.now / 1000)).run();
  const emptyParty = await r.call('party-chat', 'alice');
  assert.equal(emptyParty.status, 200); ok(schemas['party-chat'], emptyParty.data); assert.equal(emptyParty.data.partyId, 'open-ledger'); assert.deepEqual(emptyParty.data.messages, []);
  assert.equal((await r.call('party-chat', 'alice', { action: 'post', id: randomUUID(), partyId: 'open-ledger', text: 'Party schema ping.' })).status, 200);
  const partyPosted = await r.call('party-chat', 'bob', undefined, origin, '?partyId=open-ledger');
  ok(schemas['party-chat'], partyPosted.data); assert.equal(partyPosted.data.messages[0].mine, false); assert.equal(partyPosted.data.partyId, 'open-ledger');
  const badParty = structuredClone(partyPosted.data); delete badParty.partyId;
  assert.ok(problems(schemas['party-chat'], badParty).some(e => e.includes('partyId')));
});
