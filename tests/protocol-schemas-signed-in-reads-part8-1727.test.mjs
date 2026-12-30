/** #1727: v1 HTTP JSON Schemas for signed-in player reads part 8. Live handlers only. No flag, no runtime change.
 *  Checker is the part 4 subset plus oneOf and object-valued additionalProperties. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';

const read = file => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));
const names = ['congregation-chat', 'embassy-chat', 'diplomatic-hall', 'aurelle-rising'];
const schemas = Object.fromEntries(names.map(name => [name, read(`protocol/schemas/v1/http/${name}.json`)]));
const errorOff = read('protocol/schemas/v1/http/error-envelope.json');
const origin = 'https://fixture.invalid';
const risingOn = schemas['aurelle-rising'].oneOf[1];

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
    if (schema.maximum !== undefined && value > schema.maximum) errors.push(`${path} maximum`);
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

test('the four signed-in read schemas pin required lists, types and closed objects', () => {
  for (const name of names) assert.equal(schemas[name].$schema, 'https://json-schema.org/draft/2020-12/schema');
  for (const name of ['congregation-chat', 'embassy-chat', 'diplomatic-hall']) assert.equal(schemas[name].additionalProperties, false);
  assert.equal(schemas['aurelle-rising'].oneOf.length, 2);
  assert.equal(schemas['aurelle-rising'].oneOf[0].additionalProperties, false);
  assert.equal(risingOn.additionalProperties, false);
  const required = {
    'congregation-chat': ['congregationId', 'messages'],
    'embassy-chat': ['peerNation', 'channelId', 'messages', 'reportsEnabled'],
    'diplomatic-hall': ['messages'],
  };
  for (const [name, keys] of Object.entries(required)) assert.deepEqual(schemas[name].required, keys, name);
  assert.deepEqual(schemas['aurelle-rising'].oneOf[0].required, ['enabled', 'crown']);
  assert.deepEqual(risingOn.required, ['enabled', 'asOf', 'crown', 'claimants', 'weeklyHumans', 'threshold', 'unrest', 'unrestSustainedSeconds', 'myPledge', 'pledge', 'rising', 'config']);
  assert.deepEqual(schemas['congregation-chat'].properties.messages.items.required, ['id', 'handle', 'body', 'postedAt', 'mine']);
  assert.equal(schemas['congregation-chat'].properties.messages.items.properties.postedAt.minimum, undefined, 'a stored instant stays unbounded');
  assert.deepEqual(schemas['embassy-chat'].properties.messages.items.required, ['id', 'handle', 'nationId', 'body', 'postedAt', 'mine']);
  assert.equal(schemas['embassy-chat'].properties.reportsEnabled.type, 'boolean');
  assert.equal(schemas['embassy-chat'].properties.messages.items.properties.postedAt.minimum, undefined);
  assert.deepEqual(schemas['diplomatic-hall'].properties.messages.items.required, ['id', 'handle', 'nationId', 'body', 'postedAt', 'mine']);
  assert.equal(schemas['diplomatic-hall'].properties.compose.const, false);
  assert.equal(schemas['diplomatic-hall'].properties.messages.items.properties.postedAt.type, 'integer');
  assert.equal(risingOn.properties.asOf.minimum, undefined);
  assert.equal(risingOn.properties.claimants.items.properties.pledges.type, 'integer');
  assert.deepEqual(risingOn.properties.myPledge.type, ['object', 'null']);
  assert.equal(risingOn.properties.rising.properties.openedAt.minimum, undefined);
  assert.equal(schemas['aurelle-rising'].oneOf[0].properties.crown.properties.crownedAt.minimum, undefined);
  assert.ok(problems(schemas['congregation-chat'], { messages: [] }).some(e => e.includes('congregationId')));
  assert.ok(problems(schemas['congregation-chat'], { congregationId: 'c', messages: [{ id: 'm', handle: 'h', body: 'b', postedAt: '1', mine: true }] }).some(e => e.includes('postedAt')));
  assert.ok(problems(schemas['embassy-chat'], { peerNation: 'aurelle', channelId: 'aurelle|kindle', messages: [] }).some(e => e.includes('reportsEnabled')));
  assert.ok(problems(schemas['embassy-chat'], { peerNation: 'aurelle', channelId: 'aurelle|kindle', reportsEnabled: false, messages: [{ id: 'm', handle: 'h', nationId: 'kindle', body: 'b', postedAt: 1, mine: 'yes' }] }).some(e => e.includes('mine')));
  assert.ok(problems(schemas['diplomatic-hall'], {}).some(e => e.includes('messages')));
  assert.ok(problems(schemas['diplomatic-hall'], { messages: [], compose: true }).some(e => e.includes('const')));
  assert.ok(problems(schemas['aurelle-rising'], { enabled: false }).some(e => e.includes('oneOf')));
  assert.ok(problems(schemas['aurelle-rising'], { enabled: true, asOf: 1, crown: null, claimants: [], weeklyHumans: 0, threshold: null, unrest: null, unrestSustainedSeconds: 0, myPledge: null, pledge: { allowed: false, reason: 'x' }, rising: null, config: {} }).some(e => e.includes('oneOf')));
  assert.ok(problems({ type: 'object', additionalProperties: { type: 'string' } }, { a: 1 }).some(e => e.includes('type')));
});

for (const backend of ['sqlite', 'postgres']) test(`${backend}: live signed-in reads match the v1 HTTP schemas`, async t => {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  const iso = new Date(r.now).toISOString(), nowS = () => Math.floor(r.now / 1000);
  const citizen = (user, nation) => r.db.prepare("INSERT INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at) VALUES (?,?,?,18,0,'Good standing',?,?)").bind(user, nation, user, iso, iso).run();
  for (const [route, query] of [['congregation-chat', ''], ['embassy-chat', '?peerNation=aurelle'], ['diplomatic-hall', '']]) {
    const off = await r.call(route, null, undefined, origin, query);
    assert.equal(off.status, 404); ok(errorOff, off.data);
  }
  const risingOut = await r.call('aurelle/rising');
  assert.equal(risingOut.status, 401); ok(errorOff, risingOut.data);
  const risingOff = await r.call('aurelle/rising', 'alice');
  assert.equal(risingOff.status, 200); ok(schemas['aurelle-rising'], risingOff.data);
  assert.deepEqual(risingOff.data, { enabled: false, crown: null });
  r.setFixtureEnv('HARIMU_AURELLE_COUP_ENABLED', 'true');
  const risingOffCoup = await r.call('aurelle/rising', 'alice');
  ok(schemas['aurelle-rising'], risingOffCoup.data); assert.deepEqual(Object.keys(risingOffCoup.data).sort(), ['coup', 'crown', 'enabled']); assert.equal(risingOffCoup.data.coup, null);

  r.setFixtureEnv('HARIMU_CONGREGATION_CHAT_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_EMBASSY_CHAT_ENABLED', 'true');
  r.setDiplomaticHall(true);
  r.setFixtureEnv('HARIMU_AURELLE_RISING_ENABLED', 'true');
  for (const [route, query] of [['congregation-chat', ''], ['embassy-chat', '?peerNation=aurelle'], ['diplomatic-hall', ''], ['aurelle/rising', '']]) {
    const signedOut = await r.call(route, null, undefined, origin, query);
    assert.equal(signedOut.status, 401); ok(errorOff, signedOut.data);
  }

  r.setFaith(true);
  assert.equal((await r.call('faith', 'alice', { action: 'choose-faith', faithId: 'kinward-rite', requestId: randomUUID() })).status, 200);
  assert.equal((await r.call('faith', 'bob', { action: 'choose-faith', faithId: 'kinward-rite', requestId: randomUUID() })).status, 200);
  const joined = await r.call('congregations', 'alice', { action: 'join-congregation', requestId: randomUUID() });
  assert.equal(joined.status, 200, JSON.stringify(joined.data));
  const cong = joined.data.state.you.congregationId;
  assert.equal((await r.call('congregations', 'bob', { action: 'join-congregation', requestId: randomUUID() })).status, 200);
  const emptyCong = await r.call('congregation-chat', 'alice');
  assert.equal(emptyCong.status, 200); ok(schemas['congregation-chat'], emptyCong.data); assert.equal(emptyCong.data.congregationId, cong); assert.deepEqual(emptyCong.data.messages, []);
  assert.equal((await r.call('congregation-chat', 'alice', { action: 'post', id: randomUUID(), congregationId: cong, text: 'Congregation schema ping.' })).status, 200);
  const congPosted = await r.call('congregation-chat', 'bob', undefined, origin, `?congregationId=${encodeURIComponent(cong)}`);
  ok(schemas['congregation-chat'], congPosted.data); assert.ok(congPosted.data.messages.length > 0); assert.equal(congPosted.data.messages[0].mine, false);
  const badCong = structuredClone(congPosted.data); delete badCong.congregationId;
  assert.ok(problems(schemas['congregation-chat'], badCong).some(e => e.includes('congregationId')));

  await citizen('aura', 'aurelle');
  const emptyEmbassy = await r.call('embassy-chat', 'alice', undefined, origin, '?peerNation=aurelle');
  assert.equal(emptyEmbassy.status, 200); ok(schemas['embassy-chat'], emptyEmbassy.data);
  assert.equal(emptyEmbassy.data.peerNation, 'aurelle'); assert.equal(emptyEmbassy.data.channelId, 'aurelle|kindle'); assert.deepEqual(emptyEmbassy.data.messages, []); assert.equal(emptyEmbassy.data.reportsEnabled, false);
  assert.equal((await r.call('embassy-chat', 'alice', { action: 'post', peerNation: 'aurelle', id: randomUUID(), text: 'Embassy schema ping.' })).status, 200);
  r.setFixtureEnv('HARIMU_REPORTS_ENABLED', 'true');
  const embassyPosted = await r.call('embassy-chat', 'aura', undefined, origin, '?peerNation=kindle');
  ok(schemas['embassy-chat'], embassyPosted.data); assert.ok(embassyPosted.data.messages.length > 0); assert.equal(embassyPosted.data.messages[0].mine, false); assert.equal(embassyPosted.data.messages[0].nationId, 'kindle'); assert.equal(embassyPosted.data.reportsEnabled, true);
  const badEmbassy = structuredClone(embassyPosted.data); badEmbassy.messages[0] = { ...badEmbassy.messages[0], postedAt: '1' };
  assert.ok(problems(schemas['embassy-chat'], badEmbassy).some(e => e.includes('postedAt')));

  const emptyHall = await r.call('diplomatic-hall', 'alice');
  assert.equal(emptyHall.status, 200); ok(schemas['diplomatic-hall'], emptyHall.data); assert.deepEqual(emptyHall.data.messages, []); assert.equal('compose' in emptyHall.data, false);
  assert.equal((await r.call('diplomatic-hall', 'alice', { action: 'post', id: randomUUID(), text: 'Hall schema ping.' })).status, 200);
  const hallPosted = await r.call('diplomatic-hall', 'bob');
  ok(schemas['diplomatic-hall'], hallPosted.data); assert.ok(hallPosted.data.messages.length > 0); assert.equal(hallPosted.data.messages[0].mine, false); assert.equal(hallPosted.data.messages[0].nationId, 'kindle');
  await r.db.prepare("UPDATE citizens SET nation_id='korund' WHERE clerk_user_id='bob'").run();
  r.setFixtureEnv('HARIMU_KORUND_HIDDEN_RADIO_ENABLED', 'true');
  assert.equal((await r.call('citizen', 'bob', { action: 'korund-tune-radio', requestId: randomUUID() })).status, 200);
  const radioHall = await r.call('diplomatic-hall', 'bob');
  ok(schemas['diplomatic-hall'], radioHall.data); assert.equal(radioHall.data.compose, false); assert.ok(radioHall.data.messages.length > 0);
  const badHall = structuredClone(hallPosted.data); delete badHall.messages[0].nationId;
  assert.ok(problems(schemas['diplomatic-hall'], badHall).some(e => e.includes('nationId')));

  await r.db.prepare("UPDATE citizens SET nation_id='aurelle' WHERE clerk_user_id='alice'").run();
  r.setVerification('alice', { userId: 'alice', emailVerified: true, phoneVerified: true, phoneUnique: true, revoked: false, checkedAt: r.now, expiresAt: r.now + 60000 });
  const emptyRising = await r.call('aurelle/rising', 'alice');
  assert.equal(emptyRising.status, 200); ok(schemas['aurelle-rising'], emptyRising.data);
  assert.equal(emptyRising.data.enabled, true); assert.ok(emptyRising.data.claimants.length > 0); assert.equal(emptyRising.data.myPledge, null); assert.equal(emptyRising.data.rising, null); assert.equal(emptyRising.data.crown, null); assert.equal(emptyRising.data.threshold, null); assert.equal(emptyRising.data.unrest, null);
  assert.equal((await r.call('aurelle/rising', 'alice', { action: 'aurelle-pledge', requestId: randomUUID(), claimantId: 'vaelcourt' })).status, 200);
  const pledged = await r.call('aurelle/rising', 'alice');
  ok(schemas['aurelle-rising'], pledged.data); assert.equal(pledged.data.myPledge.claimantId, 'vaelcourt'); assert.ok(pledged.data.claimants.find(c => c.id === 'vaelcourt').pledges > 0);
  const t0 = nowS();
  await r.db.prepare("INSERT INTO aurelle_risings (id,claimant_id,opened_at,closes_at,pledges_at_open,weekly_humans_at_open,unrest_at_open,resolved_at,outcome) VALUES ('rising:crown','larkspire',?,?,1,1,70,?, 'succeeded')").bind(t0 - 200, t0 - 100, t0 - 100).run();
  await r.db.prepare("INSERT INTO aurelle_risings (id,claimant_id,opened_at,closes_at,pledges_at_open,weekly_humans_at_open,unrest_at_open) VALUES ('rising:open','vaelcourt',?,?,1,1,70)").bind(t0, t0 + 3600).run();
  await r.db.prepare("INSERT INTO aurelle_coups (id,formed_at,ruler_id,ruler_name,house,window_opened_at,window_closes_at) VALUES ('coup:open',?,'ashgrove','Lord Ashgrove','House Ashgrove',?,?)").bind(t0, t0, t0 + 3600).run();
  const crowned = await r.call('aurelle/rising', 'alice');
  ok(schemas['aurelle-rising'], crowned.data);
  assert.equal(crowned.data.crown.how, 'rising'); assert.equal(crowned.data.rising.status, 'open'); assert.equal(crowned.data.coup.status, 'open'); assert.equal(crowned.data.coup.newLeader, null);
  const badRising = structuredClone(crowned.data); delete badRising.pledge.allowed;
  assert.ok(problems(schemas['aurelle-rising'], badRising).some(e => e.includes('oneOf')));
  badRising.pledge = structuredClone(crowned.data.pledge); badRising.asOf = '1';
  assert.ok(problems(schemas['aurelle-rising'], badRising).some(e => e.includes('oneOf')));
});
