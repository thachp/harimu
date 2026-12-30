/** #1727: v1 HTTP JSON Schemas for gameplay POST writes part 5: global chat, party chat and direct messages. Live handlers on SQLite and Postgres. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';

const read = name => JSON.parse(readFileSync(new URL(`../protocol/schemas/v1/http/${name}.json`, import.meta.url), 'utf8'));
const routes = ['global-chat', 'party-chat', 'dm-chat'];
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

for (const backend of ['sqlite', 'postgres']) test(`${backend}: live global, party and direct message writes match the schemas`, async t => {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  const post = async (route, user, body, key) => {
    ok(schemas[route].request, body, `${route} request`);
    const res = await r.call(route, user, body, 'https://fixture.invalid', '', key ? { 'Idempotency-Key': key } : {});
    assert.equal(res.status, 200, `${route} ${body.action}: ${JSON.stringify(res.data)}`);
    ok(schemas[route].response, res.data, `${route} response`);
    return res.data;
  };
  for (const route of routes) {
    const off = await r.call(route, 'alice', { action: 'delete', id: randomUUID(), peer: 'bob' });
    assert.equal(off.status, 404);
    ok(errorEnvelope, off.data, `${route} flag off`);
  }
  for (const f of ['HARIMU_GLOBAL_CHAT_ENABLED', 'HARIMU_PARTY_CHAT_ENABLED', 'HARIMU_DM_CHAT_ENABLED', 'HARIMU_PROTOCOL_HEADER_ENABLED']) r.setFixtureEnv(f, 'true');
  await r.db.prepare("INSERT INTO party_members (clerk_user_id,party_id,joined_at) VALUES ('alice','steady-hand',?)").bind(Math.floor(r.now / 1000)).run();

  const scope = { 'global-chat': {}, 'party-chat': { partyId: 'steady-hand' }, 'dm-chat': { peer: 'bob' } };
  for (const route of routes) {
    const message = { action: 'post', ...scope[route], id: randomUUID(), text: 'Hello everyone' };
    const posted = await post(route, 'alice', message);
    assert.equal(posted.messages.at(-1).id, message.id);
    assert.equal((await post(route, 'alice', message)).messages.length, 1, `${route} replay`);

    r.setNow(r.now + 11000);
    const headerId = randomUUID();
    const viaHeader = await post(route, 'alice', { action: 'post', ...scope[route], text: 'From the header' }, headerId);
    assert.equal(viaHeader.messages.at(-1).id, headerId);

    const del = { action: 'delete', ...(route === 'dm-chat' ? { peer: 'bob' } : {}), id: message.id };
    const deleted = await post(route, 'alice', del);
    assert.equal(deleted.messages.some(m => m.id === message.id), false);

    if (route === 'party-chat') { // an author who left the party can still delete, and gets an empty view
      await r.db.prepare("DELETE FROM party_members WHERE clerk_user_id='alice'").run();
      assert.deepEqual(await post(route, 'alice', { action: 'delete', id: headerId }), { partyId: null, messages: [] });
    }
  }

  assert.equal((await post('dm-chat', 'bob', { action: 'block', peer: 'alice' })).blockedByMe, true);
  assert.equal((await post('dm-chat', 'bob', { action: 'unblock', peer: 'alice' })).blockedByMe, false);

  const bad = (route, kind, v, label) => assert.ok(problems(schemas[route][kind], v).length > 0, `${route} ${label} passed validation`);
  for (const route of routes) {
    bad(route, 'request', { action: 'delete', ...scope[route] }, 'delete without id');
    bad(route, 'request', { action: 'post', ...scope[route], text: 'x'.repeat(281) }, 'text over 280');
    bad(route, 'response', { error: 'Invalid request.' }, 'error body');
  }
  bad('party-chat', 'request', { action: 'post', text: 'hello' }, 'post without partyId');
  bad('dm-chat', 'request', { action: 'block' }, 'block without peer');
  bad('dm-chat', 'request', { action: 'block', peer: 'x'.repeat(129) }, 'peer over 128');
  bad('global-chat', 'response', { messages: [{ id: 'a', handle: 'h', nationId: 'kindle', body: 'b', postedAt: 1, mine: true, userId: 'alice' }], reportsEnabled: false }, 'leaked userId');
  bad('party-chat', 'response', { partyId: null, messages: [{ id: 'a', handle: 'h', body: 'b', postedAt: 1, mine: true }] }, 'messages without a party');
  bad('dm-chat', 'response', { peerId: 'bob', messages: [], reportsEnabled: false }, 'missing blockedByMe');
});
