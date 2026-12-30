/** #1727 C2: POST /api/city-chat fan-out through WorldRealtime, on SQLite and Postgres. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';

const FLAG = 'HARIMU_REALTIME_CITY_CHAT_ENABLED';
const DEPENDENCIES = ['HARIMU_REALTIME_WORLD_ENABLED', 'HARIMU_REALTIME_CITY_ENABLED', 'HARIMU_CITY_CHAT_ENABLED'];
const schema = JSON.parse(readFileSync(new URL('../protocol/schemas/v1/chat.message.json', import.meta.url), 'utf8'));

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
  test(`${backend}: live city chat delivers only to current, permitted recipients`, async t => {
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
          if (mode === '500') return new Response(null, { status: 500 });
          if (mode === 'timeout') return new Promise(() => {});
          return core.fetch(request);
        },
      }),
    });

    const iso = new Date(r.now).toISOString();
    const read = async user => (await r.call('city-chat', user)).data;
    const move = (user, city) => r.db.prepare('UPDATE citizen_city_locations SET current_city_id=? WHERE user_id=?').bind(city, user).run();
    const people = {};
    globalThis.WebSocketPair = class { constructor() { this[0] = {}; this[1] = new FakeWs(); } };
    for (const user of ['alice', 'bob', 'carol', 'kora']) {
      if (user === 'carol' || user === 'kora') {
        await r.db.prepare("INSERT INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at) VALUES (?, ?, ?, 18,0,'Good standing',?,?)")
          .bind(user, user === 'kora' ? 'korund' : 'kindle', user, iso, iso).run();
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
      people[user] = { ws, key: (user === 'kora' ? 'korund:' : 'kindle:') + city };
    }
    const chats = user => people[user].ws.sent.map(text => JSON.parse(text)).filter(frame => frame.type === 'chat.message');
    const seq = user => people[user].ws.att.cities[people[user].key].seq;
    const counts = () => ['alice', 'bob', 'carol', 'kora'].map(user => chats(user).length);
    const post = async (text, id = randomUUID()) => {
      r.setNow(r.now + 11000);
      return { ...await r.call('city-chat', 'alice', { action: 'post', id, text, expectedCityId: 'forgehaven' }), id };
    };
    const prepare = r.db.prepare.bind(r.db);
    let sql = [];
    let failRecipients = false;
    r.db.prepare = query => {
      sql.push(query);
      if (failRecipients && query.includes('SELECT c.clerk_user_id AS user_id FROM citizens c JOIN citizen_city_locations')) {
        throw new Error('recipient read failed');
      }
      return prepare(query);
    };
    const traces = [];
    const isDeliveryRead = query => query.includes('AND m.id=?') || query.includes('SELECT c.clerk_user_id AS user_id FROM citizens c JOIN citizen_city_locations');
    const spy = r.db.prepare;
    const warnings = [];
    t.mock.method(console, 'warn', (...args) => warnings.push(args));
    // Flag off, unset and false, and each dependent flag off: no delivery reads or Durable Object calls.
    for (const [name, value] of [[FLAG, undefined], [FLAG, 'false'], ...DEPENDENCIES.map(name => [name, 'false'])]) {
      set(FLAG, name === FLAG ? value : 'true');
      set(name, value);
      sql = [];
      const res = await post('disabled ' + name);
      assert.equal(res.status, name === 'HARIMU_CITY_CHAT_ENABLED' ? 404 : 200);
      if (res.status === 200) {
        traces.push([...sql]);
        assert.deepEqual(res.data, { ...await read('alice'), reportsEnabled: false });
      }
      assert.equal(sql.some(isDeliveryRead), false);
      assert.equal(calls.length, 0);
      set(name, 'true');
    }
    assert.deepEqual(counts(), [0, 0, 0, 0]);
    set(FLAG, 'true');

    sql = [];
    const first = await post('hello city');
    assert.equal(first.status, 200);
    assert.deepEqual(sql.filter(query => !isDeliveryRead(query)), traces[0], 'flag off has no extra reads');
    assert.equal(sql.filter(isDeliveryRead).length, 2, 'one message read and one batched recipient read');
    assert.deepEqual(calls, [{ kind: 'message', id: first.id, nationId: 'kindle', cityId: 'forgehaven' }]);
    assert.deepEqual(counts(), [1, 1, 0, 0]);
    for (const user of ['alice', 'bob']) {
      const frame = chats(user)[0];
      check(schema, frame);
      assert.equal(frame.topic, 'city:forgehaven');
      assert.equal(frame.seq, 2);
      const visible = (await read(user)).messages.find(message => message.id === first.id);
      assert.deepEqual(frame.data, { nationId: 'kindle', cityId: 'forgehaven', message: visible });
      assert.equal(frame.data.message.mine, user === 'alice');
      assert.doesNotMatch(JSON.stringify(frame), /"(alice|bob|carol|kora)"|user_?[iI]d/);
    }

    assert.equal((await post('hello city', first.id)).status, 200);
    assert.equal(calls.length, 1);
    let intercepted = false;
    r.db.prepare = query => {
      if (query.startsWith('SELECT user_id,body,city_id,deleted FROM city_chat_messages WHERE id=?') && !intercepted) {
        intercepted = true;
        return { bind: () => ({ first: async () => null }) };
      }
      return spy(query);
    };
    assert.equal((await post('hello city', first.id)).status, 200);
    assert.equal(intercepted, true);
    r.db.prepare = spy;
    assert.equal(calls.length, 1);
    assert.deepEqual(counts(), [1, 1, 0, 0]);
    // Shadow mute: only the author receives it; other sockets keep their sequence.
    const mutedAt = new Date(r.now + 11000).toISOString().replace(/\.\d{3}Z$/, 'Z');
    set('HARIMU_CHAT_SHADOW_MUTE', 'alice@' + mutedAt);
    t.mock.method(console, 'info', () => {});
    const bobSeq = seq('bob');
    const hidden = await post('muted words');
    assert.equal(hidden.status, 200);
    assert.deepEqual(counts(), [2, 1, 0, 0]);
    assert.equal(chats('alice').at(-1).data.message.id, hidden.id);
    assert.equal(seq('bob'), bobSeq);
    set('HARIMU_CHAT_SHADOW_MUTE', '');
    // A recipient who moved, changed nation, or subscribed elsewhere gets nothing.
    await move('bob', 'tarrek-foundry');
    assert.equal((await post('bob moved')).status, 200);
    assert.deepEqual(counts(), [3, 1, 0, 0]);
    assert.equal(seq('bob'), bobSeq);
    await move('bob', 'forgehaven');
    await r.db.prepare("UPDATE citizens SET nation_id='korund' WHERE clerk_user_id='bob'").run();
    assert.equal((await post('bob left')).status, 200);
    assert.deepEqual(counts(), [4, 1, 0, 0]);
    await r.db.prepare("UPDATE citizens SET nation_id='kindle' WHERE clerk_user_id='bob'").run();
    // A recipient query failure drops the event without failing the write.
    const beforeFailure = [seq('alice'), seq('bob')];
    failRecipients = true;
    const dropped = await post('recipient failure');
    failRecipients = false;
    assert.equal(dropped.status, 200);
    assert.deepEqual([seq('alice'), seq('bob')], beforeFailure);
    assert.deepEqual(counts(), [4, 1, 0, 0]);

    const live = await r.importModule('lib/realtime-city-chat.ts');
    await r.db.prepare("UPDATE city_chat_messages SET deleted=1,body='[removed]' WHERE id=?").bind(dropped.id).run();
    const deliver = () => core.fetch(new Request('https://world-realtime' + live.CITY_CHAT_FANOUT_PATH, {
      method: 'POST', body: JSON.stringify({ ...calls.at(-1) }),
    }));
    assert.equal((await deliver()).status, 204);
    assert.deepEqual(counts(), [4, 1, 0, 0]);

    set(FLAG, 'false');
    sql = [];
    assert.equal((await deliver()).status, 426);
    assert.deepEqual(sql, []);
    set(FLAG, 'true');

    for (const failure of ['throw', '500', 'timeout']) {
      mode = failure;
      const res = await post('failure ' + failure);
      assert.equal(res.status, 200, failure);
      assert.equal(res.data.messages.at(-1).id, res.id);
    }
    assert.equal(warnings.length, 4);
    assert.equal(warnings.at(-1)[1], 'TimeoutError');

    mode = 'ok';
    assert.equal((await post('recovered')).status, 200);
    assert.deepEqual(counts(), [5, 2, 0, 0]);
    assert.equal(seq('bob'), bobSeq + 1);
    for (const frame of [...chats('alice'), ...chats('bob')]) check(schema, frame);
    const version = JSON.parse(readFileSync(new URL('../protocol/schemas/v1/http/version.json', import.meta.url), 'utf8'));
    assert.equal(version.properties.features.properties.realtimeCityChat.type, 'boolean');
  });
}
