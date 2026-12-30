/** #1727 C3: live city chat deletions and civic-rank posts, on SQLite and Postgres. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';

const FLAG = 'HARIMU_REALTIME_CITY_CHAT_ENABLED';
const DEPENDENCIES = ['HARIMU_REALTIME_WORLD_ENABLED', 'HARIMU_REALTIME_CITY_ENABLED', 'HARIMU_CITY_CHAT_ENABLED'];
const schemas = Object.fromEntries(['chat.message', 'chat.deleted'].map(name =>
  [name, JSON.parse(readFileSync(new URL('../protocol/schemas/v1/' + name + '.json', import.meta.url), 'utf8'))]));

function check(s, value, path = '$') {
  if ('const' in s) return assert.equal(value, s.const, path);
  if (s.type === 'object') {
    assert.ok(value && typeof value === 'object' && !Array.isArray(value), path);
    assert.deepEqual(Object.keys(value).sort(), [...s.required].sort(), path);
    for (const key of s.required) check(s.properties[key], value[key], path + '.' + key);
    return;
  }
  assert.ok(s.type === 'integer' ? Number.isInteger(value) && value >= (s.minimum ?? -Infinity) : typeof value === s.type, path);
  if (s.pattern) assert.match(value, new RegExp(s.pattern), path);
}

class FakeWs {
  sent = [];
  att = null;
  send(data) { this.sent.push(String(data)); }
  close() {}
  serializeAttachment(value) { this.att = structuredClone(value); }
  deserializeAttachment() { return structuredClone(this.att); }
}

for (const backend of ['sqlite', 'postgres']) {
  test(`${backend}: live city chat publishes deletions and shared civic ranks`, async t => {
    const r = await localRuntime({ backend });
    t.after(() => r.close());
    const env = { HARIMU_CHAT_SHADOW_MUTE: '' };
    const set = (name, value) => {
      r.setFixtureEnv(name, value);
      env[name] = value ?? '';
    };
    for (const name of DEPENDENCIES) set(name, 'true');
    set(FLAG, undefined);
    const [doModule, location] = await Promise.all(['lib/world-realtime-do.ts', 'lib/city-location.ts'].map(file => r.importModule(file)));
    const sockets = [];
    const core = new doModule.WorldRealtimeCore(
      {
        acceptWebSocket: ws => sockets.push(ws), getWebSockets: () => sockets,
        setWebSocketAutoResponse() {}, getWebSocketAutoResponseTimestamp: () => null,
        storage: { getAlarm: async () => 1, setAlarm: async () => {} },
      },
      env,
      {
        getDatabase: async () => r.db, nowMs: () => r.now,
        authenticatedUserId: async request => request.headers.get('X-Test-User'),
        readCityLocation: location.readCityLocation,
      },
    );
    let mode = 'ok';
    const calls = [];
    r.setFixtureEnv('WORLD_REALTIME', {
      idFromName: name => name,
      get: id => ({
        fetch: async request => {
          assert.equal(id, 'world');
          calls.push(await request.clone().json());
          if (mode === 'throw') throw new Error('unavailable');
          return core.fetch(request);
        },
      }),
    });

    const iso = new Date(r.now).toISOString();
    const read = async user => (await r.call('city-chat', user)).data;
    const move = (user, city) => r.db.prepare('UPDATE citizen_city_locations SET current_city_id=? WHERE user_id=?').bind(city, user).run();
    const people = {};
    globalThis.WebSocketPair = class { constructor() { this[0] = {}; this[1] = new FakeWs(); } };
    for (const user of ['alice', 'bob', 'carol', 'dave']) {
      if (user === 'carol' || user === 'dave') {
        await r.db.prepare("INSERT INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at) VALUES (?, ?, ?, 18,0,'Good standing',?,?)")
          .bind(user, 'kindle', user, iso, iso).run();
      }
      let city = (await read(user)).cityId;
      if (user === 'carol') {
        city = 'tarrek-foundry';
        await move(user, city);
      }
      await core.fetch(new Request('https://fixture.invalid/api/realtime', { headers: { Upgrade: 'websocket', Origin: 'https://fixture.invalid', 'X-Test-User': user } }));
      const ws = sockets.at(-1);
      await core.webSocketMessage(ws, JSON.stringify({ v: 1, type: 'subscribe', topics: ['city:' + city] }));
      assert.equal(JSON.parse(ws.sent.at(-1)).type, 'city.presence');
      people[user] = { ws, key: 'kindle:' + city };
    }
    const chats = user => people[user].ws.sent.map(text => JSON.parse(text)).filter(frame => frame.type === 'chat.message' || frame.type === 'chat.deleted');
    const seq = user => people[user].ws.att.cities[people[user].key].seq;
    const post = async (text, id = randomUUID()) => {
      r.setNow(r.now + 11000);
      return { ...await r.call('city-chat', 'alice', { action: 'post', id, text, expectedCityId: 'forgehaven' }), id };
    };
    for (const flag of ['HARIMU_RANK_BRAG_ENABLED', 'HARIMU_CIVIC_RANK_ENABLED']) set(flag, 'true');
    const isoTime = ms => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
    for (let i = 0; i < 3; i++) {
      await r.db.prepare("INSERT INTO work_shifts (id,clerk_user_id,work_order_id,order_name,output,capacity_spent,started_at,completes_at,claimed_at) VALUES (?, 'alice','harvest','Harvest','food',1,?,?,?)")
        .bind('c3-shift-' + i, isoTime(r.now - 7200000), isoTime(r.now - 3600000), isoTime(r.now - 1000)).run();
    }
    const prepare = r.db.prepare.bind(r.db);
    let sql = [];
    let fail = '';
    r.db.prepare = query => {
      sql.push(query);
      if (fail === 'lookup' && query === 'SELECT nation_id,city_id FROM city_chat_messages WHERE id=? AND nation_id=? AND deleted=1') {
        throw new Error('lookup failed');
      }
      if (fail === 'recipients' && query.includes('SELECT c.clerk_user_id AS user_id FROM citizens c JOIN citizen_city_locations')) {
        throw new Error('recipient read failed');
      }
      return prepare(query);
    };
    const warnings = [];
    t.mock.method(console, 'warn', (...args) => warnings.push(args));
    t.mock.method(console, 'info', () => {});
    const clear = () => {
      calls.length = 0;
      sql = [];
      for (const user of Object.keys(people)) people[user].ws.sent.length = 0;
    };
    const deletions = user => chats(user).filter(frame => frame.type === 'chat.deleted').map(frame => frame.data.id);
    const removed = () => ['alice', 'bob', 'carol', 'dave'].map(user => deletions(user));
    const del = (user, id) => r.call('city-chat', user, { action: 'delete', id });
    const share = id => {
      r.setNow(r.now + 11000);
      return r.call('citizen/civic-rank', 'alice', { action: 'share-rank', id });
    };
    const sequences = () => ['alice', 'bob', 'carol', 'dave'].map(seq);
    const extra = () => sql.filter(query =>
      query.startsWith('SELECT nation_id,city_id FROM city_chat_messages') || query.includes('AND m.id=?')
      || query.includes('SELECT c.clerk_user_id AS user_id FROM citizens c JOIN citizen_city_locations'));

    set(FLAG, 'true');

    // Delete from another city: the event goes to the original city, not the author's current city.
    const first = await post('delete elsewhere');
    assert.equal(first.status, 200);
    await move('alice', 'tarrek-foundry');
    clear();
    const beforeFailed = sequences();
    assert.equal((await del('bob', first.id)).status, 404);
    assert.equal((await del('alice', randomUUID())).status, 404);
    assert.equal((await del(null, first.id)).status, 401);
    assert.equal(calls.length, 0);
    assert.deepEqual(extra(), []);
    assert.deepEqual(sequences(), beforeFailed);

    await move('dave', 'tarrek-foundry'); // Dave's socket is still subscribed to Forgehaven.
    const deleted = await del('alice', first.id);
    assert.equal(deleted.status, 200);
    assert.deepEqual(calls, [{ kind: 'deleted', id: first.id, nationId: 'kindle', cityId: 'forgehaven' }]);
    assert.deepEqual(removed(), [[], [first.id], [], []]);
    assert.deepEqual(sequences(), [beforeFailed[0], beforeFailed[1] + 1, beforeFailed[2], beforeFailed[3]]);

    clear();
    assert.equal((await del('alice', first.id)).status, 404);
    assert.equal(calls.length, 0);
    assert.deepEqual(extra(), []);
    await move('alice', 'forgehaven');

    // A shadow-muted deletion reaches only its author.
    await move('dave', 'forgehaven');
    set('HARIMU_CHAT_SHADOW_MUTE', 'alice@' + isoTime(r.now));
    const hidden = await post('hidden words');
    assert.equal(hidden.status, 200);
    clear();
    const beforeHidden = sequences();
    assert.equal((await del('alice', hidden.id)).status, 200);
    assert.deepEqual(removed(), [[hidden.id], [], [], []]);
    assert.deepEqual(sequences(), [beforeHidden[0] + 1, ...beforeHidden.slice(1)]);
    set('HARIMU_CHAT_SHADOW_MUTE', '');

    // An unmuted message reaches every current resident.
    clear();
    const second = await post('delete here');
    clear();
    const beforeSecond = sequences();
    assert.equal((await del('alice', second.id)).status, 200);
    assert.deepEqual(removed(), [[second.id], [second.id], [], [second.id]]);
    assert.deepEqual(sequences(), [beforeSecond[0] + 1, beforeSecond[1] + 1, beforeSecond[2], beforeSecond[3] + 1]);
    assert.deepEqual(chats('bob')[0].data, { nationId: 'kindle', cityId: 'forgehaven', id: second.id });
    const savedFrames = chats('bob');

    // Lookup, recipient, and Durable Object failures do not undo a deletion.
    for (const failure of ['lookup', 'recipients', 'throw']) {
      mode = 'ok';
      fail = '';
      const message = await post('failure ' + failure);
      assert.equal(message.status, 200);
      clear();
      fail = failure;
      if (failure === 'throw') mode = 'throw';
      const before = sequences();
      assert.equal((await del('alice', message.id)).status, 200, failure);
      assert.deepEqual(removed(), [[], [], [], []], failure);
      assert.deepEqual(sequences(), before, failure);
      const row = await prepare('SELECT deleted FROM city_chat_messages WHERE id=?').bind(message.id).first();
      assert.equal(Number(row.deleted), 1);
    }
    assert.equal(warnings.length, 3);
    fail = '';
    mode = 'ok';

    // Civic-rank sharing publishes once; replays and rate-limited requests publish nothing.
    clear();
    const rankId = randomUUID();
    assert.equal((await share(rankId)).status, 200);
    assert.deepEqual(calls, [{ kind: 'message', id: rankId, nationId: 'kindle', cityId: 'forgehaven' }]);
    for (const user of ['alice', 'bob', 'dave']) {
      const frames = chats(user);
      assert.equal(frames.length, 1, user);
      assert.equal(frames[0].type, 'chat.message');
      assert.equal(frames[0].data.message.id, rankId);
      assert.equal(frames[0].data.message.mine, user === 'alice');
      assert.match(frames[0].data.message.body, /^I hold the civic rank of /);
    }
    assert.equal(chats('carol').length, 0);
    savedFrames.push(...chats('alice'));
    const limited = await r.call('citizen/civic-rank', 'alice', { action: 'share-rank', id: randomUUID() });
    assert.equal(limited.status, 429);
    assert.equal((await share(rankId)).status, 200);
    assert.equal(calls.length, 1);
    assert.equal((await r.call('citizen/civic-rank', 'bob', { action: 'share-rank', id: rankId })).status, 409);
    assert.equal(calls.length, 1);

    // Flag off, unset or false: writes succeed without extra lookups or Durable Object calls.
    for (const value of [undefined, 'false']) {
      set(FLAG, 'true');
      const message = await post('off ' + value);
      set(FLAG, value);
      clear();
      assert.equal((await del('alice', message.id)).status, 200);
      assert.deepEqual(extra(), []);
      assert.equal((await share(randomUUID())).status, 200);
      assert.deepEqual(extra(), []);
      assert.equal(calls.length, 0);
      assert.deepEqual(['alice', 'bob', 'carol', 'dave'].map(user => chats(user).length), [0, 0, 0, 0]);
    }

    for (const frame of savedFrames) check(schemas[frame.type], frame);
  });
}
