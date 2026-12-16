/** #1727: GET /api/realtime world topic producer behind HARIMU_REALTIME_WORLD_ENABLED (GRAY 137, dense index 136 on dev
 *  67f9ef68). If #1758 merges first, this re-pins to GRAY 138 at index 137. Flag on: hello has no topic;
 *  subscribe to world yields seq 1 world.snapshot (the #1740 readWorldSnapshot shape, topic world) then world.headline
 *  with increasing seq; a bad or missing topic is an error with no topic; ping is a pong with no topic. Flag off: the
 *  route is the same 404 a missing path gets today, and the database is not opened. SQLite and PGlite. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { FLAG_PACKS, flagOn, grayPackOf } from '../lib/flag-pack.mjs';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';

const FLAG = 'HARIMU_REALTIME_WORLD_ENABLED';
const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const strip = text => JSON.parse(text.replace(/^\s*\/\/.*$/gm, ''));
const writePattern = /^\s*(INSERT|UPDATE|DELETE|REPLACE|CREATE|DROP|ALTER)\b/i;
const on = { [FLAG]: 'true' };

class Sock extends EventTarget {
  constructor() { super(); this.sent = []; }
  accept() {}
  send(data) { this.sent.push(String(data)); }
}
function usePair() {
  const prev = globalThis.WebSocketPair;
  globalThis.WebSocketPair = class { constructor() {
    const client = new Sock(), server = new Sock();
    server.send = data => { client.sent.push(String(data)); };
    client.send = data => { server.dispatchEvent(new MessageEvent('message', { data: String(data) })); };
    this[0] = client; this[1] = server;
  }; };
  return () => { if (prev === undefined) delete globalThis.WebSocketPair; else globalThis.WebSocketPair = prev; };
}

/** Loads worker/entry.ts with the real realtime, protocol and flag-pack modules. The snapshot import is stubbed here:
 *  hello and pong do not read. The database cases use localRuntime's compiled module. */
async function loadWorker() {
  const dir = await mkdtemp(join(tmpdir(), 'realtime-1727-'));
  const flagPackUrl = JSON.stringify(new URL('../lib/flag-pack.mjs', import.meta.url).href);
  const compile = file => ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
    .replace(/from ['"]\.\/flag-pack\.mjs['"]/, `from ${flagPackUrl}`);
  const protocolUrl = pathToFileURL(join(dir, 'protocol-header.mjs')).href;
  const httpUrl = pathToFileURL(join(dir, 'http-error-envelope.mjs')).href;
  const envelopeUrl = pathToFileURL(join(dir, 'protocol-envelope.mjs')).href;
  const realtimeUrl = pathToFileURL(join(dir, 'realtime-world.mjs')).href;
  await writeFile(new URL(protocolUrl), compile('lib/protocol-header.ts'));
  await writeFile(new URL(httpUrl), compile('lib/http-error-envelope.ts'));
  await writeFile(new URL(envelopeUrl), compile('lib/protocol-envelope.ts'));
  await writeFile(join(dir, 'presence-stub.mjs'), 'export const presenceHeartbeatMs = 20000, presenceStaleMs = 60000;\n');
  await writeFile(join(dir, 'snapshot-stub.mjs'), 'export async function readWorldSnapshot() { throw new Error("snapshot stub"); }\n');
  const realtime = compile('lib/realtime-world.ts')
    .replace(/from ['"]\.\/city-presence\.ts['"]/, `from ${JSON.stringify(pathToFileURL(join(dir, 'presence-stub.mjs')).href)}`)
    .replace(/from ['"]\.\/protocol-envelope\.ts['"]/, `from ${JSON.stringify(envelopeUrl)}`)
    .replace(/from ['"]\.\/protocol-header\.ts['"]/, `from ${JSON.stringify(protocolUrl)}`)
    .replace(/from ['"]\.\/world-snapshot\.ts['"]/, `from ${JSON.stringify(pathToFileURL(join(dir, 'snapshot-stub.mjs')).href)}`);
  // #1727 item (c): lib/realtime-world.ts imports lib/world-numeric.ts; compile it beside the realtime module.
  const numericUrl = pathToFileURL(join(dir, 'world-numeric.mjs')).href;
  await writeFile(new URL(numericUrl), compile('lib/world-numeric.ts'));
  await writeFile(new URL(realtimeUrl), realtime.replace(/from ['"]\.\/world-numeric\.ts['"]/, `from ${JSON.stringify(numericUrl)}`));
  globalThis.__rt1727 = { env: null, opens: 0, calls: [] };
  const stubs = {
    'vinext/server/app-router-entry': `export default { async fetch(request) { globalThis.__rt1727.calls.push(new URL(request.url).pathname);
      return Response.json({ error: 'Not found.', reason: 'not_found' }, { status: 404, headers: { 'Cache-Control': 'private, no-store' } }); } };`,
    'cloudflare:workers': `export const env = new Proxy({}, { get: (_, key) => globalThis.__rt1727.env?.[key], has: (_, key) => key in (globalThis.__rt1727.env ?? {}) });`,
    '../lib/db': `export async function getDatabase() { globalThis.__rt1727.opens++; throw new Error('opened'); }`,
    '../lib/city-presence': `export const presenceSocketPath = '/api/presence/ws'; export async function presenceUpgrade() { return new Response('off', { status: 404 }); }`,
    '../lib/better-auth': `export const isBetterAuthPath = p => p === '/api/auth' || p.startsWith('/api/auth/'); export function createAuth() { return null; }`,
    '../lib/account-suspension': `export async function accountSuspensionGate() { return null; }`,
  };
  let source = read('worker/entry.ts').replace(/export \{ CityPresence \} from '\.\/city-presence';\n/, '');
  source = source.replace(/from (['"])([^'"]+)\1/g, (_m, _q, spec) => {
    if (spec === '../lib/protocol-header.ts') return `from ${JSON.stringify(protocolUrl)}`;
    if (spec === '../lib/http-error-envelope.ts') return `from ${JSON.stringify(httpUrl)}`;
    if (spec === '../lib/realtime-world.ts') return `from ${JSON.stringify(realtimeUrl)}`;
    if (spec === '../lib/flag-pack.mjs') return `from ${flagPackUrl}`;
    if (stubs[spec]) return `from ${JSON.stringify(pathToFileURL(join(dir, `stub-${Object.keys(stubs).indexOf(spec)}.mjs`)).href)}`;
    const line = read('worker/entry.ts').split('\n').find(l => l.startsWith('import ') && l.includes(`'${spec}'`)) ?? '';
    const names = [...(line.match(/\{([^}]*)\}/)?.[1] ?? '').split(',')].map(n => n.trim().replace(/^type /, '')).filter(n => n && !line.match(/\{([^}]*)\}/)[1].split(',').map(x => x.trim()).includes(`type ${n}`));
    return `from ${JSON.stringify('data:text/javascript,' + encodeURIComponent('export default {};' + names.map(n => `export const ${n} = undefined;`).join('')))}`;
  });
  for (const [i, spec] of Object.keys(stubs).entries()) await writeFile(join(dir, `stub-${i}.mjs`), stubs[spec]);
  await writeFile(join(dir, 'entry.mjs'), ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText);
  const loaded = (await import(pathToFileURL(join(dir, 'entry.mjs')).href)).default;
  return {
    get opens() { return globalThis.__rt1727.opens; },
    get calls() { return globalThis.__rt1727.calls; },
    async fetch(path, { headers = {}, env = {} } = {}) {
      globalThis.__rt1727.env = env;
      const response = await loaded.fetch(new Request(`https://fixture.invalid${path}`, { headers }), {}, { waitUntil() {} });
      if (response.status === 101) return { status: 101, headers: [...response.headers.entries()].sort(), text: '', socket: response.webSocket };
      return { status: response.status, headers: [...response.headers.entries()].sort(), text: await response.text(), socket: null };
    },
  };
}

test('flags: GRAY 137 at dense index 136, preview true, production false, not its own binding', () => {
  const gray = FLAG_PACKS.HARIMU_GRAY_PACK;
  assert.equal(gray.indexOf(FLAG), 136);
  assert.equal(gray.indexOf(FLAG), gray.indexOf('HARIMU_HTTP_ERROR_ENVELOPE_ENABLED') + 1);
  assert.equal(gray.indexOf('HARIMU_KINDLE_BRIEF_ASSEMBLY_BALLOT_ENABLED'), 137, '#1683 is GRAY 138, after this flag');
  assert.equal(gray.length, 139); // #1727 item (c) appended GRAY 139 at dense index 138 after #1758
  const preview = strip(read('wrangler.jsonc')), prod = strip(read('wrangler.prod.jsonc'));
  assert.equal(grayPackOf(preview.vars)[FLAG], 'true');
  assert.equal(grayPackOf(prod.vars)[FLAG], 'false');
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf(FLAG), 136);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf(FLAG), 136);
  assert.equal(preview.vars[FLAG], undefined, 'packed, not its own binding');
  assert.equal(flagOn({ HARIMU_GRAY_PACK_2: preview.vars.HARIMU_GRAY_PACK_2 }, FLAG), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK_2: prod.vars.HARIMU_GRAY_PACK_2 }, FLAG), false);
  assert.equal(flagOn({ HARIMU_GRAY_PACK_2: preview.vars.HARIMU_GRAY_PACK_2, [FLAG]: 'false' }, FLAG), false, 'a direct string wins');
  assert.match(read('tests/helpers/local-runtime.mjs'), /'lib\/realtime-world\.ts'/);
  assert.doesNotMatch(read('lib/realtime-world.ts'), /DurableObject|migrations/);
  assert.doesNotMatch(read('worker/entry.ts'), /protocol-envelope/);
});

test('flag off: /api/realtime stays byte-identical', async () => {
  const w = await loadWorker();
  const missing = await w.fetch('/api/nope');
  assert.equal(missing.status, 404);
  for (const env of [{}, { [FLAG]: 'false' }, { HARIMU_GRAY_PACK_2: JSON.stringify({ [FLAG]: 'false' }) }, { HARIMU_GRAY_PACK_2: JSON.stringify({ [FLAG]: 'true' }), [FLAG]: 'false' }]) {
    for (const headers of [{}, { Upgrade: 'websocket' }, { 'Harimu-Protocol': '2' }]) {
      assert.deepEqual(await w.fetch('/api/realtime', { env, headers }), missing, `${JSON.stringify(env)} ${JSON.stringify(headers)}`);
    }
  }
  assert.ok(w.calls.includes('/api/realtime'), 'flag off reaches vinext');
  assert.equal(w.opens, 0, 'flag off does not open the database');
  const world = await w.fetch('/api/world', { env: on });
  assert.deepEqual(world, missing, 'another route is unchanged when the flag is on');
});

test('hello has no topic; ping gives pong with no topic; a non-upgrade is 426', async () => {
  const restore = usePair();
  try {
    const w = await loadWorker();
    const denied = await w.fetch('/api/realtime', { env: on });
    assert.equal(denied.status, 426);
    assert.deepEqual(JSON.parse(denied.text), { error: 'Expected WebSocket upgrade.', reason: 'upgrade_required' });
    assert.equal(denied.headers.find(([k]) => k.toLowerCase() === 'cache-control')?.[1], 'private, no-store');
    assert.equal(w.opens, 0);
    const up = await w.fetch('/api/realtime', { env: on, headers: { Upgrade: 'websocket', 'Sec-WebSocket-Protocol': 'harimu.v1, other' } });
    assert.equal(up.status, 101, up.text);
    assert.equal(up.headers.find(([k]) => k.toLowerCase() === 'sec-websocket-protocol')?.[1], 'harimu.v1');
    assert.equal(w.calls.includes('/api/realtime'), false, 'flag on does not reach vinext');
    const hello = JSON.parse(up.socket.sent[0]);
    assert.equal(hello.type, 'hello');
    assert.equal(hello.v, 1);
    assert.equal(hello.seq, 1);
    assert.equal('topic' in hello, false);
    assert.equal(up.socket.sent[0].includes('"topic"'), false);
    assert.equal(w.opens, 0, 'hello does not read');
    up.socket.send('ping');
    const pong = JSON.parse(up.socket.sent[1]);
    assert.equal(pong.type, 'pong');
    assert.equal(pong.seq, 2);
    assert.equal('topic' in pong, false);
    assert.equal(up.socket.sent[1].includes('"topic"'), false);
    assert.equal(w.opens, 0, 'pong does not read');
    const packed = await w.fetch('/api/realtime', { env: { HARIMU_GRAY_PACK_2: JSON.stringify(on) }, headers: { Upgrade: 'WebSocket' } });
    assert.equal(packed.status, 101, 'the flag works packed, and Upgrade is case-insensitive');
    assert.equal('topic' in JSON.parse(packed.socket.sent[0]), false);
  } finally { restore(); }
});

for (const backend of ['sqlite', 'postgres']) test(`${backend}: subscribe to world is seq 1 world.snapshot then world.headline; a bad or missing topic is an error with no topic`, async t => {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  const [mod, world] = await Promise.all([r.importModule('lib/realtime-world.ts'), r.importModule('lib/world-snapshot.ts')]);
  const presence = await r.importModule('lib/city-presence.ts');
  const now = Math.floor(r.now / 1000), env = {};
  const raw = [], sent = [];
  let prepares = 0; const writes = [];
  const prepare = r.db.prepare.bind(r.db);
  r.db.prepare = sql => { prepares++; if (writePattern.test(sql)) writes.push(sql); return prepare(sql); };
  const socket = { accept() {}, send(data) { raw.push(data); sent.push(JSON.parse(data)); } };
  const session = mod.attachRealtimeWorld(socket, { env, db: r.db, now });
  const hello = sent[0];
  assert.equal(hello.type, 'hello');
  assert.equal('topic' in hello, false);
  assert.deepEqual(hello.data.protocol, { min: 1, max: 1 });
  assert.equal(hello.data.cityKey, null);
  assert.deepEqual(hello.data.topics, ['world']);
  assert.equal(hello.data.heartbeatMs, presence.presenceHeartbeatMs);
  assert.equal(hello.data.staleMs, presence.presenceStaleMs);
  assert.equal(prepares, 0, 'hello does not read');
  await session.onMessage('ping');
  assert.equal(sent.at(-1).type, 'pong');
  assert.equal('topic' in sent.at(-1), false);
  await session.onMessage(JSON.stringify({ v: 1, type: 'ping' }));
  assert.equal(sent.at(-1).type, 'pong');
  assert.equal('topic' in sent.at(-1), false);
  for (const body of [{ v: 1, type: 'subscribe' }, { v: 1, type: 'subscribe', topics: [] }, { type: 'subscribe', topic: '' }]) {
    await session.onMessage(JSON.stringify(body));
    assert.equal(sent.at(-1).type, 'error', JSON.stringify(body));
    assert.equal('topic' in sent.at(-1), false, JSON.stringify(body));
    assert.equal(sent.at(-1).data.reason, 'bad_topic');
  }
  await session.onMessage(JSON.stringify({ v: 1, type: 'subscribe', topics: ['city:kindle:ringhall'] }));
  assert.equal(sent.at(-1).type, 'error');
  assert.equal('topic' in sent.at(-1), false);
  assert.equal(sent.at(-1).data.error, 'Unknown topic.');
  await session.onMessage('{');
  assert.equal(sent.at(-1).type, 'error');
  assert.equal('topic' in sent.at(-1), false);
  const skipped = sent.length;
  await session.onMessage(JSON.stringify({ v: 1, type: 'unsubscribe', topics: ['world'] }));
  assert.equal(sent.length, skipped, 'an unknown client type is skipped');
  assert.equal(prepares, 0, 'a bad or missing topic does not read');
  assert.deepEqual(writes, []);

  await session.onMessage(JSON.stringify({ v: 1, type: 'subscribe', topics: ['world'] }));
  assert.ok(prepares > 0, 'subscribe reads the snapshot');
  assert.deepEqual(writes, [], 'subscribe does not write');
  const expected = await world.readWorldSnapshot(r.db, env, now);
  const round = sent.filter(m => m.type === 'world.snapshot' || m.type === 'world.headline');
  assert.equal(round[0].type, 'world.snapshot');
  assert.equal(round[0].seq, 1);
  assert.equal(round[0].topic, 'world');
  assert.equal(round[0].v, 1);
  assert.deepEqual(Object.keys(round[0].data), ['asOf', 'gameDay', 'nations', 'map', 'wars', 'treaties', 'priceIndex', 'news']);
  assert.deepEqual(round[0].data, expected);
  assert.ok(expected.news.length >= 1, 'the dashboard seed has headlines');
  assert.deepEqual(round.slice(1).map(m => [m.type, m.topic, m.seq, m.data]), expected.news.map((item, i) => ['world.headline', 'world', i + 2, item]));
  assert.equal(raw.filter(text => text.includes('"type":"world.')).every(text => text.includes('"topic":"world"')), true);
  const korund = round[0].data.nations.find(n => n.id === 'korund');
  assert.equal(korund.fogged, true);

  const quiet = sent.length;
  await r.db.prepare("INSERT INTO world_events (kind, headline, detail, location, occurred_at, sort_order) VALUES ('wire','Fresh headline','Just in',NULL,'2026-12-16T00:00:00.000Z',100)").run();
  assert.equal(sent.length, quiet, 'a new headline is not pushed onto the open subscription');
  const from = sent.length;
  await session.onMessage(JSON.stringify({ v: 1, type: 'subscribe', topic: 'world' }));
  const again = sent.slice(from).filter(m => m.type === 'world.snapshot' || m.type === 'world.headline');
  assert.equal(again[0].type, 'world.snapshot');
  assert.equal(again[0].seq, 1);
  assert.equal(again[0].topic, 'world');
  assert.equal(again.at(-1).data.headline, 'Fresh headline');
  assert.equal(again.at(-1).seq, again.length);
  assert.deepEqual(again.slice(1).map(m => m.data), again[0].data.news);
  r.db.prepare = prepare;
});

test('mutants: removing the flag gate, or emitting topic on hello, is caught', () => {
  const tree = mutantTree();
  try {
    const restoreGate = tree.mutate('worker/entry.ts',
      'if (url.pathname === REALTIME_PATH && realtimeWorldEnabled(env)) return realtimeUpgrade(request, env, getDatabase);',
      'if (url.pathname === REALTIME_PATH) return realtimeUpgrade(request, env, getDatabase);');
    try {
      const gate = tree.run(['tests/realtime-world-1727.test.mjs'], 'flag off: /api/realtime stays byte-identical');
      assert.notEqual(gate.status, 0, `flag-gate mutant survived:\n${gate.stdout}\n${gate.stderr}`);
    } finally { restoreGate(); }
    const restoreHello = tree.mutate('lib/realtime-world.ts',
      'const helloOptions = { seq: connSeq(), at: stamp() };',
      'const helloOptions = { topic: WORLD_TOPIC, seq: connSeq(), at: stamp() };');
    try {
      const hello = tree.run(['tests/realtime-world-1727.test.mjs'], 'hello has no topic');
      assert.notEqual(hello.status, 0, `hello-topic mutant survived:\n${hello.stdout}\n${hello.stderr}`);
    } finally { restoreHello(); }
  } finally { tree.close(); }
});
