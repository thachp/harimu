/** #1727 M1: player.ready, dm.message and dm.deleted schemas, compared with the DM HTTP schema and live GET output. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { buildEnvelope } from '../lib/protocol-envelope.ts';
import { DRAFT_2020_12, problems, schemaProblems } from './helpers/json-schema.mjs';
import { localRuntime } from './helpers/local-runtime.mjs';

const json = file => JSON.parse(readFileSync(new URL('../protocol/schemas/v1/' + file, import.meta.url), 'utf8'));
const types = ['player.ready', 'dm.message', 'dm.deleted'];
const schemas = Object.fromEntries(types.map(type => [type, json(type + '.json')]));
const http = json('http/dm-chat.json');
const city = json('chat.message.json');
const frame = (type, data, seq = 2) => buildEnvelope(type, data, { seq, at: 1800000000, topic: 'player:me' });
const message = { id: 'm1', handle: 'Citizen-0123456789abcdef', body: 'Hello', postedAt: 1800000000, mine: true };
const frames = {
  'player.ready': frame('player.ready', { changed: true }, 1),
  'dm.message': frame('dm.message', { peerId: 'bob', message }),
  'dm.deleted': frame('dm.deleted', { peerId: 'bob', id: 'm1' }),
};
const ok = (type, value) => assert.deepEqual(problems(schemas[type], value), [], type + ' ' + JSON.stringify(value));

test('player schemas are Draft 2020-12 and use the realtime envelope on player:me', () => {
  for (const type of types) {
    const s = schemas[type];
    assert.equal(s.$schema, DRAFT_2020_12);
    assert.deepEqual(schemaProblems(s), []);
    assert.equal('$id' in s, false);
    assert.deepEqual(s.required, city.required);
    for (const key of ['v', 'seq', 'at']) assert.deepEqual(s.properties[key], city.properties[key], key);
    assert.deepEqual(s.properties.topic, { const: 'player:me' });
    ok(type, frames[type]);
  }
});

test('DM event fields match the DM HTTP schema', () => {
  for (const type of ['dm.message', 'dm.deleted'])
    assert.deepEqual(schemas[type].properties.data.properties.peerId, http.properties.peerId);
  assert.deepEqual(schemas['dm.message'].properties.data.properties.message, http.properties.messages.items);
  assert.deepEqual(schemas['dm.deleted'].properties.data.properties.id, http.properties.messages.items.properties.id);
});

test('player schemas reject missing, null and extra fields, other event types and other topics', () => {
  for (const type of types) {
    const paths = [[], ['data'], ...(type === 'dm.message' ? [['data', 'message']] : [])];
    for (const path of paths) {
      const at = x => path.reduce((node, key) => node[key], x);
      for (const key of Object.keys(at(frames[type]))) {
        const missing = structuredClone(frames[type]); delete at(missing)[key];
        assert.notDeepEqual(problems(schemas[type], missing), [], type + ' missing ' + [...path, key].join('.'));
        const bad = structuredClone(frames[type]); at(bad)[key] = null;
        assert.notDeepEqual(problems(schemas[type], bad), [], type + ' null ' + [...path, key].join('.'));
      }
      const extra = structuredClone(frames[type]); at(extra).userId = 'private';
      assert.notDeepEqual(problems(schemas[type], extra), [], type + ' extra ' + path.join('.'));
    }
    for (const other of [...types.filter(t => t !== type), 'chat.message'])
      assert.notDeepEqual(problems(schemas[type], { ...frames[type], type: other }), []);
    for (const [key, value] of [['v', 2], ['topic', 'player:bob'], ['topic', 'world'], ['topic', 'city:forgehaven'], ['seq', 0], ['at', -1]])
      assert.notDeepEqual(problems(schemas[type], { ...frames[type], [key]: value }), [], key + '=' + value);
  }
  assert.notDeepEqual(problems(schemas['player.ready'], frame('player.ready', { changed: false }, 1)), []);
  for (const [key, value] of [['mine', 'true'], ['postedAt', '2026-12-30'], ['postedAt', 1.5], ['body', 7]])
    assert.notDeepEqual(problems(schemas['dm.message'], frame('dm.message', { peerId: 'bob', message: { ...message, [key]: value } })), []);
});

for (const backend of ['sqlite', 'postgres']) {
  test(`${backend}: live GET /api/dm-chat output fits the DM event schemas for both participants`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    r.setFixtureEnv('HARIMU_DM_CHAT_ENABLED', 'true');
    const id = randomUUID();
    assert.equal((await r.call('dm-chat', 'alice', { action: 'post', peer: 'bob', id, text: 'Hello' })).status, 200);
    for (const [user, peer] of [['alice', 'bob'], ['bob', 'alice']]) {
      const res = await r.call('dm-chat', user, undefined, 'https://fixture.invalid', '?peer=' + peer);
      assert.equal(res.status, 200);
      assert.deepEqual(problems(http, res.data), []);
      assert.equal(res.data.messages.length, 1);
      const live = res.data.messages[0];
      assert.deepEqual([live.id, live.mine, res.data.peerId], [id, user === 'alice', peer]);
      ok('dm.message', frame('dm.message', { peerId: res.data.peerId, message: live }));
      ok('dm.deleted', frame('dm.deleted', { peerId: res.data.peerId, id: live.id }));
    }
    assert.equal((await r.call('dm-chat', 'alice', { action: 'delete', peer: 'bob', id })).status, 200);
    for (const [user, peer] of [['alice', 'bob'], ['bob', 'alice']]) {
      const res = await r.call('dm-chat', user, undefined, 'https://fixture.invalid', '?peer=' + peer);
      assert.equal(res.status, 200);
      assert.deepEqual(res.data.messages, []);
      ok('dm.deleted', frame('dm.deleted', { peerId: res.data.peerId, id }));
    }
  });
}
