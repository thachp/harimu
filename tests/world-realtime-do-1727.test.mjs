/** #1727 (ARC ruling 7787289264): the WorldRealtime hibernating DO behind GET /api/realtime topic world (GRAY 137, no new
 *  flag). Both sides of each pair, with fakes for the DO state and a SQL spy on SQLite: flag off unchanged vs flag on
 *  forwards; hello then world.snapshot (seq 1) then world.headline; idle closed vs active kept; a ping auto-response
 *  refreshes activity. The entry-level byte-identical flag-off check is in tests/realtime-world-1727.test.mjs. */
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';

const FLAG = 'HARIMU_REALTIME_WORLD_ENABLED', MIN = 60 * 1000;
const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const writePattern = /^\s*(INSERT|UPDATE|DELETE|REPLACE|CREATE|DROP|ALTER)\b/i;
const r = await localRuntime({ backend: 'sqlite' });
after(() => r.close());
const [rt, mod, world] = await Promise.all(['lib/realtime-world.ts', 'lib/world-realtime-do.ts', 'lib/world-snapshot.ts'].map(f => r.importModule(f)));
const basePrepare = r.db.prepare.bind(r.db);
let spy = null; // the running test's SQL spy
r.db.prepare = sql => { if (spy) { spy.reads++; if (writePattern.test(sql)) spy.writes.push(sql); } return basePrepare(sql); };

class FakeWs {
  sent = []; closed = null; att = null;
  send(data) { this.sent.push(String(data)); }
  close(code, reason) { this.closed = [code, reason]; }
  serializeAttachment(value) { this.att = structuredClone(value); }
  deserializeAttachment() { return structuredClone(this.att); }
  get frames() { return this.sent.map(text => JSON.parse(text)); }
}
globalThis.WebSocketPair = class { constructor() { this[0] = {}; this[1] = new FakeWs(); } };
globalThis.WebSocketRequestResponsePair = class { constructor(request, response) { Object.assign(this, { request, response }); } };

/** One DO's durable state. A new core over the same state is the object waking from hibernation. */
function rig() {
  const clock = { t: 1_800_000_000_000 }, env = {};
  spy = { opens: 0, reads: 0, writes: [] };
  const state = {
    sockets: [], auto: new Map(), alarm: null, alarmSets: 0, autoPair: null,
    acceptWebSocket: ws => state.sockets.push(ws), getWebSockets: () => state.sockets.filter(ws => !ws.closed),
    setWebSocketAutoResponse: pair => { state.autoPair = pair; }, getWebSocketAutoResponseTimestamp: ws => state.auto.get(ws) ?? null,
    storage: { getAlarm: async () => state.alarm, setAlarm: async at => { state.alarm = at; state.alarmSets++; } },
  };
  const wake = () => new mod.WorldRealtimeCore(state, env, { getDatabase: async () => { spy.opens++; return r.db; }, nowMs: () => clock.t });
  const connect = async (headers = { Upgrade: 'websocket' }, core = wake()) =>
    ({ response: await core.fetch(new Request('https://fixture.invalid/api/realtime', { headers })), ws: state.sockets.at(-1) });
  return { clock, state, env, wake, connect, t0: clock.t };
}

test('flag off: the entry gate skips the path vs flag on: the upgrade is forwarded to WORLD_REALTIME idFromName(world)', async () => {
  assert.match(read('worker/entry.ts'), /if \(url\.pathname === REALTIME_PATH && realtimeWorldEnabled\(env\)\) return realtimeUpgrade\(request, env\);/);
  const seen = [];
  const ns = { idFromName: name => { seen.push(name); return 'id:' + name; }, get: id => ({ fetch: async () => { seen.push(id); return new Response('do', { status: 299 }); } }) };
  for (const env of [{}, { [FLAG]: 'false' }, { HARIMU_GRAY_PACK_2: JSON.stringify({ [FLAG]: 'false' }) }]) assert.equal(rt.realtimeWorldEnabled({ ...env, WORLD_REALTIME: ns }), false);
  assert.equal(rt.realtimeWorldEnabled({ [FLAG]: 'true' }), true);
  const plain = await rt.realtimeUpgrade(new Request('https://fixture.invalid/api/realtime'), { WORLD_REALTIME: ns });
  assert.deepEqual([plain.status, await plain.json(), seen], [426, { error: 'Expected WebSocket upgrade.', reason: 'upgrade_required' }, []]);
  const upgrade = new Request('https://fixture.invalid/api/realtime', { headers: { Upgrade: 'websocket' } });
  assert.equal((await rt.realtimeUpgrade(upgrade, { WORLD_REALTIME: ns })).status, 299);
  assert.deepEqual(seen, ['world', 'id:world']);
  assert.equal((await rt.realtimeUpgrade(upgrade, {})).status, 426, 'no binding: unavailable');
});

test('hello has no topic; connect accepts, arms one alarm, registers the ping auto-response, and does not read', async () => {
  const { state, clock, connect, wake, t0 } = rig();
  const core = wake();
  assert.deepEqual([state.autoPair.request, state.autoPair.response], ['ping', 'pong']);
  assert.equal((await core.fetch(new Request('https://fixture.invalid/api/realtime'))).status, 426);
  assert.equal(state.sockets.length, 0, 'a non-upgrade accepts nothing');
  const { response, ws } = await connect({ Upgrade: 'websocket', 'Sec-WebSocket-Protocol': 'harimu.v1, other' }, core);
  assert.deepEqual([response.status, response.headers.get('Sec-WebSocket-Protocol')], [101, 'harimu.v1']);
  const hello = ws.frames[0];
  assert.deepEqual([ws.sent.length, hello.type, hello.seq, 'topic' in hello, hello.data.topics], [1, 'hello', 1, false, ['world']]);
  assert.deepEqual([ws.att, state.alarm, mod.WORLD_IDLE_MS], [{ conn: 1, topic: 0, lastActive: t0 }, t0 + 5 * MIN, 5 * MIN]);
  clock.t += MIN;
  assert.equal((await connect(undefined, core)).response.headers.get('Sec-WebSocket-Protocol'), null);
  assert.equal(state.alarmSets, 1, 'a second socket keeps the armed alarm');
  assert.deepEqual([spy.opens, spy.reads], [0, 0], 'connect does not read');
});

test('subscribe after hibernation: world.snapshot seq 1 then world.headline seq 2..n; ping and a bad topic do not read', async () => {
  const { clock, connect, wake, env } = rig();
  const { ws } = await connect();
  clock.t += 1000;
  await wake().webSocketMessage(ws, JSON.stringify({ v: 1, type: 'ping' }));
  const pong = ws.frames.at(-1);
  assert.deepEqual([pong.type, pong.seq, 'topic' in pong, ws.att], ['pong', 2, false, { conn: 2, topic: 0, lastActive: clock.t }], 'counters survive hibernation');
  await wake().webSocketMessage(ws, JSON.stringify({ v: 1, type: 'subscribe', topics: ['nope'] }));
  assert.deepEqual([ws.frames.at(-1).type, spy.opens, spy.reads], ['error', 0, 0]);
  const from = ws.sent.length;
  await wake().webSocketMessage(ws, JSON.stringify({ v: 1, type: 'subscribe', topics: ['world'] }));
  const reads = spy.reads;
  assert.deepEqual([spy.opens, spy.writes], [1, []], 'subscribe opens once and does not write');
  spy.reads = 0;
  const expected = await world.readWorldSnapshot(r.db, env, Math.floor(clock.t / 1000));
  assert.equal(reads, spy.reads, 'subscribe reads exactly one snapshot');
  const round = ws.frames.slice(from);
  assert.deepEqual([round[0].type, round[0].seq, round[0].topic, round[0].data], ['world.snapshot', 1, 'world', expected]);
  assert.deepEqual(round.slice(1).map(m => [m.type, m.topic, m.seq, m.data]), expected.news.map((item, i) => ['world.headline', 'world', i + 2, item]));
  assert.deepEqual(ws.att, { conn: 3, topic: round.length, lastActive: clock.t });
});

test('idle: a socket idle for 5 minutes is closed vs an active socket is kept; the alarm re-arms and does not read', async () => {
  const { state, clock, connect, wake, t0 } = rig();
  const idle = (await connect()).ws, active = (await connect()).ws;
  clock.t = t0 + 4 * MIN;
  await wake().webSocketMessage(active, JSON.stringify({ type: 'ping' }));
  clock.t = t0 + 5 * MIN - 1;
  await wake().alarm();
  assert.deepEqual([idle.closed, active.closed], [null, null], 'one ms short of idle: kept');
  clock.t = t0 + 5 * MIN;
  await wake().alarm();
  assert.deepEqual([idle.closed, active.closed, state.alarm], [[mod.IDLE_CLOSE_CODE, 'idle'], null, t0 + 9 * MIN]);
  clock.t = t0 + 9 * MIN;
  const sets = state.alarmSets;
  await wake().alarm();
  assert.deepEqual([active.closed, state.alarmSets], [[mod.IDLE_CLOSE_CODE, 'idle'], sets], 'no socket left: no re-arm');
  assert.deepEqual([spy.opens, spy.reads], [0, 0]);
  await wake().webSocketClose(idle, 1005);
  await wake().webSocketClose(active, 1001);
  assert.deepEqual([idle.closed, active.closed], [[1000, 'bye'], [1001, 'bye']], 'a client close is echoed; 1005 becomes 1000');
});

test('ping: an auto-response timestamp refreshes activity vs no auto-response closes', async () => {
  const { state, clock, connect, wake, t0 } = rig();
  const pinged = (await connect()).ws, silent = (await connect()).ws;
  state.auto.set(pinged, new Date(t0 + 4 * MIN));
  clock.t = t0 + 5 * MIN;
  const core = wake();
  assert.deepEqual([core.lastActive(pinged), core.lastActive(silent)], [t0 + 4 * MIN, t0]);
  await core.alarm();
  assert.deepEqual([pinged.closed, silent.closed, state.alarm], [null, [mod.IDLE_CLOSE_CODE, 'idle'], t0 + 9 * MIN]);
  assert.equal(pinged.sent.length, 1, 'the runtime pong does not wake the object');
});

test('mutants: hello with a topic, ignoring the auto-response, or never closing idle sockets is caught', () => {
  const tree = mutantTree();
  try {
    for (const [file, from, to, name] of [
      ['lib/realtime-world.ts', 'const helloOptions = { seq: connSeq(), at: stamp() };', 'const helloOptions = { topic: WORLD_TOPIC, seq: connSeq(), at: stamp() };', 'hello has no topic'],
      ['lib/world-realtime-do.ts', 'const auto = this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0;', 'const auto = 0;', 'ping: an auto-response'],
      ['lib/world-realtime-do.ts', 'if (now - last >= WORLD_IDLE_MS) {', 'if (false) {', 'idle: a socket idle'],
    ]) {
      const restore = tree.mutate(file, from, to);
      try {
        const run = tree.run(['tests/world-realtime-do-1727.test.mjs'], name);
        assert.notEqual(run.status, 0, `mutant survived (${to}):\n${run.stdout}\n${run.stderr}`);
      } finally { restore(); }
    }
  } finally { tree.close(); }
});
