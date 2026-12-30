/** #1727: v1 HTTP JSON Schemas for gameplay POST writes part 6: congregation chat, embassy chat and the Diplomatic Hall. Live handlers on SQLite and Postgres. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';

const read = name => JSON.parse(readFileSync(new URL(`../protocol/schemas/v1/http/${name}.json`, import.meta.url), 'utf8'));
const routes = ['congregation-chat', 'embassy-chat', 'diplomatic-hall'];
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
    }
  }
  if (Array.isArray(v)) {
    if (s.maxItems !== undefined && v.length > s.maxItems) fail('maxItems');
    if (s.items) v.forEach((item, i) => errors.push(...problems(s.items, item, `${path}[${i}]`)));
  }
  return errors;
}
const ok = (s, v, label) => assert.deepEqual(problems(s, v), [], `${label}: ${JSON.stringify(v).slice(0, 300)}`);

for (const backend of ['sqlite', 'postgres']) test(`${backend}: live congregation, embassy and Diplomatic Hall writes match the schemas`, async t => {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  const flags = ['HARIMU_CONGREGATION_CHAT_ENABLED', 'HARIMU_EMBASSY_CHAT_ENABLED', 'HARIMU_DIPLOMATIC_HALL_ENABLED'];
  const post = async (route, user, body, key) => {
    ok(schemas[route].request, body, `${route} request`);
    const res = await r.call(route, user, body, 'https://fixture.invalid', '', key ? { 'Idempotency-Key': key } : {});
    assert.equal(res.status, 200, `${route} ${body.action}: ${JSON.stringify(res.data)}`);
    ok(schemas[route].response, res.data, `${route} response`);
    return res.data;
  };
  for (const f of flags) r.setFixtureEnv(f, 'false');
  for (const route of routes) {
    const off = await r.call(route, 'alice', { action: 'delete', id: randomUUID(), peerNation: 'aurelle' });
    assert.equal(off.status, 404);
    ok(errorEnvelope, off.data, `${route} flag off`);
  }
  for (const f of [...flags, 'HARIMU_PROTOCOL_HEADER_ENABLED']) r.setFixtureEnv(f, 'true');
  r.setFaith(true);
  const faith = await r.call('faith', 'alice', { action: 'choose-faith', faithId: 'kinward-rite', requestId: randomUUID() });
  assert.equal(faith.status, 200, JSON.stringify(faith.data));
  const joined = await r.call('congregations', 'alice', { action: 'join-congregation', requestId: randomUUID() });
  assert.equal(joined.status, 200, JSON.stringify(joined.data));
  const congregationId = joined.data.state.you.congregationId;

  const scope = { 'congregation-chat': { congregationId }, 'embassy-chat': { peerNation: 'aurelle' }, 'diplomatic-hall': {} };
  for (const route of routes) {
    const message = { action: 'post', ...scope[route], id: randomUUID(), text: 'Hello everyone' };
    const posted = await post(route, 'alice', message);
    assert.equal(posted.messages.at(-1).id, message.id);
    assert.equal((await post(route, 'alice', message)).messages.length, 1, `${route} replay`);

    r.setNow(r.now + 11000);
    const headerId = randomUUID();
    const viaHeader = await post(route, 'alice', { action: 'post', ...scope[route], text: 'From the header' }, headerId);
    assert.equal(viaHeader.messages.at(-1).id, headerId);

    const context = route === 'embassy-chat' ? { peerNation: 'aurelle' } : {};
    const deleted = await post(route, 'alice', { action: 'delete', ...context, id: message.id });
    assert.equal(deleted.messages.some(m => m.id === message.id), false);

    if (route === 'congregation-chat') { // an author who left the congregation can still delete, and gets an empty view
      await r.db.prepare("DELETE FROM congregation_members WHERE user_id='alice'").run();
      assert.deepEqual(await post(route, 'alice', { action: 'delete', id: headerId }), { congregationId: null, messages: [] });
    } else {
      await post(route, 'alice', { action: 'delete', ...context, id: headerId });
    }
  }

  r.setFixtureEnv('HARIMU_REPORTS_ENABLED', 'true');
  await r.db.prepare("UPDATE citizens SET nation_id='aurelle' WHERE clerk_user_id='bob'").run();
  const reply = await post('embassy-chat', 'bob', { action: 'post', peerNation: 'kindle', id: randomUUID(), text: 'Greetings from Aurelle' });
  assert.equal(reply.channelId, 'aurelle|kindle');
  assert.equal(reply.reportsEnabled, true);
  await post('diplomatic-hall', 'bob', { action: 'post', id: randomUUID(), text: 'Greetings to the hall' });

  const bad = (route, kind, v, label) => assert.ok(problems(schemas[route][kind], v).length > 0, `${route} ${label} passed validation`);
  for (const route of routes) {
    bad(route, 'request', { action: 'delete', ...scope[route] }, 'delete without id');
    bad(route, 'request', { action: 'post', ...scope[route], text: 'x'.repeat(281) }, 'text over 280');
    bad(route, 'response', { error: 'Invalid request.' }, 'error body');
  }
  bad('congregation-chat', 'request', { action: 'post', text: 'hello' }, 'post without congregationId');
  bad('congregation-chat', 'request', { action: 'post', congregationId: 'kinward-rite:stonehearth', text: 'hello' }, 'closed Korund congregation');
  bad('embassy-chat', 'request', { action: 'post', text: 'hello' }, 'post without peerNation');
  bad('embassy-chat', 'request', { action: 'delete', peerNation: 'unknown', id: randomUUID() }, 'unknown peer nation');
  bad('congregation-chat', 'response', { congregationId: null, messages: [{ id: 'a', handle: 'h', body: 'b', postedAt: 1, mine: true }] }, 'messages without a congregation');
  bad('embassy-chat', 'response', { peerNation: 'aurelle', channelId: 'aurelle|kindle', messages: [] }, 'missing reportsEnabled');
  bad('diplomatic-hall', 'response', { messages: [{ id: 'a', handle: 'h', nationId: 'kindle', body: 'b', postedAt: 1, mine: true, userId: 'alice' }] }, 'leaked userId');
});
