/** #1727 C1: chat.message and chat.deleted schemas, and HARIMU_REALTIME_CITY_CHAT_ENABLED defaults. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { buildEnvelope } from '../lib/protocol-envelope.ts';
import { FLAG_PACKS, flagOn, flagPackProblems, grayPackOf } from '../lib/flag-pack.mjs';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const json = file => JSON.parse(read(file));
const message = json('protocol/schemas/v1/chat.message.json');
const deleted = json('protocol/schemas/v1/chat.deleted.json');
const http = json('protocol/schemas/v1/http/city-chat.json');
const presence = json('protocol/schemas/v1/city.presence.json');
const FLAG = 'HARIMU_REALTIME_CITY_CHAT_ENABLED';

function valid(schema, value) {
  if ('const' in schema && value !== schema.const) return false;
  if (schema.type === 'object') {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
    if (schema.required.some(key => !Object.hasOwn(value, key))) return false;
    return Object.entries(value).every(([key, v]) => Object.hasOwn(schema.properties, key) ? valid(schema.properties[key], v) : schema.additionalProperties !== false);
  }
  if (schema.type === 'integer') return Number.isInteger(value) && (schema.minimum === undefined || value >= schema.minimum);
  if (schema.type && typeof value !== schema.type) return false;
  return !(schema.pattern && !new RegExp(schema.pattern).test(value));
}
const options = { seq: 3, at: 1800000000, topic: 'city:forgehaven' };
const posted = mine => buildEnvelope('chat.message', { nationId: 'kindle', cityId: 'forgehaven',
  message: { id: 'm1', handle: 'Ada', body: 'Hello city', postedAt: 1800000000, mine } }, options);
const removed = buildEnvelope('chat.deleted', { nationId: 'kindle', cityId: 'forgehaven', id: 'm1' }, options);

test('chat event schemas follow the realtime envelope and the HTTP city-chat message', () => {
  for (const s of [message, deleted]) {
    assert.equal(s.$schema, 'https://json-schema.org/draft/2020-12/schema');
    assert.equal('$id' in s, false);
    assert.equal(s.additionalProperties, false);
    assert.deepEqual(s.required, presence.required);
    for (const key of ['v', 'topic', 'seq', 'at']) assert.deepEqual(s.properties[key], presence.properties[key], key);
  }
  assert.deepEqual(message.properties.data.properties.message, http.properties.messages.items);
  assert.deepEqual(message.properties.data.properties.nationId, http.properties.nationId);
  assert.deepEqual(message.properties.data.properties.cityId, http.properties.cityId);
  for (const key of ['nationId', 'cityId']) assert.deepEqual(deleted.properties.data.properties[key], http.properties[key]);
  assert.deepEqual(deleted.properties.data.properties.id, http.properties.messages.items.properties.id);
});

test('chat event schemas accept both authors and viewers, and a deletion', () => {
  for (const mine of [true, false]) assert.ok(valid(message, posted(mine)));
  assert.ok(valid(deleted, removed));
});

test('chat event schemas reject missing, mistyped and extra fields, wrong types and other topics', () => {
  for (const [schema, frame, other] of [[message, posted(true), deleted], [deleted, removed, message]]) {
    assert.equal(valid(other, frame), false);
    const paths = [[] , ['data'], ...(schema === message ? [['data', 'message']] : [])];
    for (const path of paths) {
      const at = x => path.reduce((node, key) => node[key], x);
      for (const key of Object.keys(at(frame))) {
        const missing = structuredClone(frame); delete at(missing)[key];
        assert.equal(valid(schema, missing), false, 'missing ' + [...path, key].join('.'));
        const bad = structuredClone(frame); at(bad)[key] = null;
        assert.equal(valid(schema, bad), false, 'null ' + [...path, key].join('.'));
      }
      const extra = structuredClone(frame); at(extra).userId = 'private';
      assert.equal(valid(schema, extra), false, 'extra field at ' + path.join('.'));
    }
    for (const [key, value] of [['v', 2], ['type', 'city.presence'], ['topic', 'chat:city'], ['topic', 'world'], ['topic', 'city:'], ['seq', 0], ['at', -1]])
      assert.equal(valid(schema, { ...frame, [key]: value }), false, key + '=' + value);
  }
  for (const [key, value] of [['mine', 'true'], ['postedAt', '2026-12-30'], ['postedAt', 1.5], ['body', 7]]) {
    const bad = structuredClone(posted(false)); bad.data.message[key] = value;
    assert.equal(valid(message, bad), false, key);
  }
});

test('HARIMU_REALTIME_CITY_CHAT_ENABLED is GRAY 144, on in preview and flag off in production', () => {
  const gray = FLAG_PACKS.HARIMU_GRAY_PACK;
  assert.deepEqual([gray.indexOf(FLAG), gray.indexOf('HARIMU_REALTIME_ERROR_TOPIC_ENABLED') + 1], [143, 143]);
  assert.equal(flagOn({}, FLAG), false);
  for (const file of ['wrangler.jsonc', 'wrangler.prod.jsonc']) {
    const config = JSON.parse(read(file).replace(/^\s*\/\/.*$/gm, ''));
    const pack = grayPackOf(config.vars);
    const on = file === 'wrangler.jsonc';
    assert.equal(pack[FLAG], String(on), file);
    assert.equal(config.vars.HARIMU_GRAY_PACK_2[FLAG], String(on), file);
    assert.equal(flagOn(config.vars, FLAG), on, file);
    assert.equal(flagPackProblems('HARIMU_GRAY_PACK_2', config.vars.HARIMU_GRAY_PACK_2), null, file);
  }
  assert.equal(flagOn({ HARIMU_GRAY_PACK_2: { [FLAG]: 'true' } }, FLAG), true);
});
