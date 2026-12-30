/** #1744 (harimu-docs#42 §6, ARC A3): Harimu-Protocol handshake behind HARIMU_PROTOCOL_HEADER_ENABLED (GRAY 133, dense index 132).
 *  Flag on: every /api/* response carries `Harimu-Protocol: 1`; GET /api/version gains protocol {min, max} and features; a request whose
 *  Harimu-Protocol header is present but unsupported gets 426 protocol_unsupported; no request header means today's response.
 *  Flag off: every response is byte-identical to today, request header or not. The real worker/entry.ts fetch runs with stubbed
 *  vinext, presence, Better Auth and suspension, and the real route modules come from localRuntime. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { FLAG_PACKS, grayPackOf } from '../lib/flag-pack.mjs';
import { localRuntime } from './helpers/local-runtime.mjs';

const FLAG = 'HARIMU_PROTOCOL_HEADER_ENABLED';
const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const strip = text => JSON.parse(text.replace(/^\s*\/\/.*$/gm, ''));
/** The real app/api/version/route.ts (not in the local-runtime module list), as tests/qa-tooling.test.mjs loads it. */
const versionRoute = globals => {
  const exports = {}; new Function('exports', ...Object.keys(globals), ts.transpileModule(read('app/api/version/route.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(exports, ...Object.values(globals)); return exports;
};
const version = versionRoute({ __HARIMU_BUILD_SHA__: 'a'.repeat(40), __HARIMU_BUILT_AT__: '2026-12-16T00:00:00.000Z' });
const refusal = { error: 'Unsupported Harimu-Protocol version.', reason: 'protocol_unsupported', min: 1, max: 1 };

/** Loads worker/entry.ts with every import stubbed except the real lib/protocol-header.ts, lib/http-error-envelope.ts and lib/flag-pack.mjs. */
async function loadWorker(r, routes) {
  const dir = await mkdtemp(join(tmpdir(), 'protocol-1744-worker-'));
  const protocolUrl = pathToFileURL(join(dir, 'protocol-header.mjs')).href;
  const envelopeUrl = pathToFileURL(join(dir, 'http-error-envelope.mjs')).href;
  const flagPackUrl = JSON.stringify(new URL('../lib/flag-pack.mjs', import.meta.url).href);
  await writeFile(new URL(protocolUrl), ts.transpileModule(read('lib/protocol-header.ts'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
    .replace(/from ['"]\.\/flag-pack\.mjs['"]/, `from ${flagPackUrl}`));
  await writeFile(new URL(envelopeUrl), ts.transpileModule(read('lib/http-error-envelope.ts'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
    .replace(/from ['"]\.\/flag-pack\.mjs['"]/, `from ${flagPackUrl}`));
  const calls = [];
  globalThis.__protocol1744 = { calls, routes, env: null };
  const stubs = {
    'vinext/server/app-router-entry': `export default { async fetch(request) { const g = globalThis.__protocol1744; g.calls.push(['vinext', request.method, new URL(request.url).pathname]);
      const route = g.routes[new URL(request.url).pathname]; if (route) return route(request);
      return Response.json({ error: 'Not found.', reason: 'not_found', path: new URL(request.url).pathname }, { status: 404, headers: { 'Cache-Control': 'private, no-store' } }); } };`,
    'cloudflare:workers': `export const env = new Proxy({}, { get: (_, key) => globalThis.__protocol1744.env?.[key], has: (_, key) => key in (globalThis.__protocol1744.env ?? {}) });`,
    '../lib/city-presence': `export const presenceSocketPath = '/api/presence/ws'; export async function presenceUpgrade() { const g = globalThis.__protocol1744; g.calls.push(['presence']);
      // #1748: Node cannot build a 101 Response, so a successful upgrade is a stand-in with status 101 that records any header write.
      if (g.upgrade101) { const headers = new Headers({ 'Sec-WebSocket-Accept': 'stub' }); const upgrade = { status: 101, headers, body: null, webSocket: {}, writes: [] }; const set = headers.set.bind(headers); headers.set = (k, v) => { upgrade.writes.push(k); return set(k, v); }; g.lastUpgrade = upgrade; return upgrade; }
      return new Response('Upgrade Required', { status: 426 }); }`,
    '../lib/better-auth': `export const isBetterAuthPath = p => p === '/api/auth' || p.startsWith('/api/auth/'); export function createAuth() { globalThis.__protocol1744.calls.push(['better-auth']); return null; }`,
    '../lib/account-suspension': `export async function accountSuspensionGate(request) { globalThis.__protocol1744.calls.push(['suspension', request.method]); return globalThis.__protocol1744.suspend && request.method === 'POST' ? Response.json({ error: 'Account suspended.', reason: 'account_suspended' }, { status: 403 }) : null; }`,
  };
  let source = read('worker/entry.ts').replace(/export \{ (CityPresence|WorldRealtime) \} from '\.\/[a-z-]+';.*\n/g, '');
  source = source.replace(/from (['"])([^'"]+)\1/g, (match, _q, spec) => {
    if (spec === '../lib/protocol-header.ts') return `from ${JSON.stringify(protocolUrl)}`;
    if (spec === '../lib/http-error-envelope.ts') return `from ${JSON.stringify(envelopeUrl)}`;
    if (spec === '../lib/flag-pack.mjs') return `from ${JSON.stringify(new URL('../lib/flag-pack.mjs', import.meta.url).href)}`;
    if (stubs[spec]) { const file = join(dir, `stub-${Object.keys(stubs).indexOf(spec)}.mjs`); return `from ${JSON.stringify(pathToFileURL(file).href)}`; }
    const line = read('worker/entry.ts').split('\n').find(l => l.startsWith('import ') && l.includes(`'${spec}'`)) ?? '';
    const names = [...(line.match(/\{([^}]*)\}/)?.[1] ?? '').split(',')].map(n => n.trim().replace(/^type /, '')).filter(n => n && !line.match(/\{([^}]*)\}/)[1].split(',').map(x => x.trim()).includes(`type ${n}`));
    return `from ${JSON.stringify('data:text/javascript,' + encodeURIComponent('export default {};' + names.map(n => `export const ${n} = undefined;`).join('')))}`;
  });
  for (const [i, spec] of Object.keys(stubs).entries()) await writeFile(join(dir, `stub-${i}.mjs`), stubs[spec]);
  const file = join(dir, 'entry.mjs');
  await writeFile(file, ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText);
  const worker = (await import(pathToFileURL(file).href)).default;
  return {
    calls,
    async fetch(path, { method = 'GET', headers = {}, env = {}, body, suspend = false } = {}) {
      globalThis.__protocol1744.env = env; globalThis.__protocol1744.suspend = suspend; calls.length = 0;
      const request = new Request(`https://fixture.invalid${path}`, { method, headers, ...(body === undefined ? {} : { body }) });
      const response = await worker.fetch(request, {}, { waitUntil() {} });
      if (response.status === 101) return { response, status: 101, headers: [...response.headers.entries()].sort(), text: '', protocol: response.headers.get('Harimu-Protocol'), calls: [...calls] };
      return { response, status: response.status, headers: [...response.headers.entries()].sort(), text: await response.clone().text(), protocol: response.headers.get('Harimu-Protocol'), calls: [...calls] };
    },
  };
}

async function snapshot(x) { return { status: x.status, headers: x.headers, text: x.text }; }

test('flags: GRAY 133 at dense index 132, preview "true", production "false", registered in local-runtime', async () => {
  const gray = FLAG_PACKS.HARIMU_GRAY_PACK;
  assert.equal(gray.indexOf(FLAG), 132);
  assert.equal(gray.indexOf(FLAG), gray.indexOf('HARIMU_SCHEDULED_WORLD_TICK_ENABLED') + 1);
  const preview = strip(read('wrangler.jsonc')), prod = strip(read('wrangler.prod.jsonc'));
  assert.equal(grayPackOf(preview.vars)[FLAG], 'true');
  assert.equal(grayPackOf(prod.vars)[FLAG], 'false');
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf(FLAG), 132);
  assert.equal(preview.vars[FLAG], undefined, 'packed, not its own binding');
  assert.match(read('tests/helpers/local-runtime.mjs'), /'lib\/protocol-header\.ts'/);
  assert.equal(read('app/api/version/route.ts').includes(FLAG), false, 'the version route itself is unchanged');
});

test('flag off: every /api/* response is byte-identical to today, with or without a Harimu-Protocol request header', async () => {
  const r = await localRuntime();
  try {
    const versionRouteModule = version;
    const w = await loadWorker(r, { '/api/version': () => versionRouteModule.GET() });
    for (const env of [{}, { [FLAG]: 'false' }, { HARIMU_GRAY_PACK_2: JSON.stringify({ [FLAG]: 'false' }) }]) {
      for (const [path, method] of [['/api/version', 'GET'], ['/api/world', 'GET'], ['/api/citizen', 'POST'], ['/api/presence/ws', 'GET'], ['/api/auth/session', 'GET'], ['/api/nope', 'GET']]) {
        const plain = await snapshot(await w.fetch(path, { method, env, ...(method === 'POST' ? { body: '{}' } : {}) }));
        for (const asked of ['1', '2', 'garbage']) {
          const withHeader = await snapshot(await w.fetch(path, { method, env, headers: { 'Harimu-Protocol': asked }, ...(method === 'POST' ? { body: '{}' } : {}) }));
          assert.deepEqual(withHeader, plain, `${path} ${method} header ${asked} ${JSON.stringify(env)}`);
        }
        assert.equal(plain.headers.some(([k]) => k.toLowerCase() === 'harimu-protocol'), false, 'no protocol header when off');
      }
      const v = await w.fetch('/api/version', { env });
      assert.deepEqual(Object.keys(JSON.parse(v.text)), ['sha', 'builtAt'], 'version body unchanged when off');
    }
    const page = await w.fetch('/world', { env: {} });
    const pageOn = await w.fetch('/world', { env: { [FLAG]: 'true' } });
    assert.deepEqual(await snapshot(pageOn), await snapshot(page), 'non-/api paths are untouched when on');
  } finally { await r.close(); }
});

test('flag on: /api/* responses carry Harimu-Protocol: 1, a missing request header changes nothing else, 426 on an unsupported one', async () => {
  const r = await localRuntime();
  try {
    const w = await loadWorker(r, {});
    const on = { [FLAG]: 'true' };
    for (const [path, method] of [['/api/world', 'GET'], ['/api/citizen', 'POST'], ['/api/nope', 'GET'], ['/api/presence/ws', 'GET'], ['/api/auth/session', 'GET']]) {
      const off = await w.fetch(path, { method, ...(method === 'POST' ? { body: '{}' } : {}) });
      const missing = await w.fetch(path, { method, env: on, ...(method === 'POST' ? { body: '{}' } : {}) });
      assert.equal(missing.protocol, '1', `${path} carries the header`);
      assert.equal(missing.status, off.status);
      assert.equal(missing.text, off.text, `${path}: missing request header keeps today's body`);
      assert.deepEqual(missing.headers.filter(([k]) => k !== 'harimu-protocol'), off.headers, `${path}: other headers unchanged`);
      const supported = await w.fetch(path, { method, env: on, headers: { 'harimu-protocol': '1' }, ...(method === 'POST' ? { body: '{}' } : {}) });
      assert.deepEqual(await snapshot(supported), await snapshot(missing), `${path}: header 1 is the same as no header`);
      for (const asked of ['2', '0', 'v1', '']) {
        const bad = await w.fetch(path, { method, env: on, headers: { 'Harimu-Protocol': asked }, ...(method === 'POST' ? { body: '{}' } : {}) });
        assert.equal(bad.status, 426, `${path} ${JSON.stringify(asked)}`);
        assert.deepEqual(JSON.parse(bad.text), refusal);
        assert.equal(bad.protocol, '1');
        assert.deepEqual(bad.calls, [], 'refused before routing, auth or suspension');
      }
    }
    const packed = await w.fetch('/api/world', { env: { HARIMU_GRAY_PACK_2: JSON.stringify({ [FLAG]: 'true' }) } });
    assert.equal(packed.protocol, '1', 'the packed flag counts');
    const suspended = await w.fetch('/api/citizen', { method: 'POST', body: '{}', env: on, suspend: true });
    assert.equal(suspended.status, 403); assert.equal(suspended.protocol, '1', 'the suspension 403 carries the header too');
  } finally { await r.close(); }
});

test('flag on: GET /api/version gains protocol and features from env only, with no DB read', async () => {
  const r = await localRuntime();
  try {
    const versionRouteModule = version;
    const w = await loadWorker(r, { '/api/version': () => versionRouteModule.GET() });
    const base = await (versionRouteModule.GET()).json();
    const off = await w.fetch('/api/version');
    const on = await w.fetch('/api/version', { env: { [FLAG]: 'true', HARIMU_WORLD_SNAPSHOT_ENABLED: 'true', HARIMU_MAP_OVERLAYS_ENABLED: 'true', HARIMU_REALTIME_PRESENCE: 'true' } });
    assert.equal(on.status, 200); assert.equal(on.protocol, '1');
    assert.equal(on.response.headers.get('cache-control'), off.response.headers.get('cache-control'));
    const body = JSON.parse(on.text);
    assert.deepEqual({ sha: body.sha, builtAt: body.builtAt }, base);
    assert.deepEqual(body.protocol, { min: 1, max: 1 });
    assert.deepEqual(body.features, { worldSnapshot: true, mapOverlays: true, mvpJobTypes: false, worldAges: false, faithFestivalHud: false, worldAtlasReads: false, realtimePresence: true });
    assert.deepEqual(Object.keys(body), ['sha', 'builtAt', 'protocol', 'features']);
    const packedFeatures = JSON.parse((await w.fetch('/api/version', { env: { [FLAG]: 'true', HARIMU_GRAY_PACK_2: JSON.stringify({ HARIMU_WORLD_SNAPSHOT_ENABLED: 'true' }) } })).text).features;
    assert.equal(packedFeatures.worldSnapshot, true, 'packed feature flags count');
    const bad = await w.fetch('/api/version', { env: { [FLAG]: 'true' }, headers: { 'Harimu-Protocol': '7' } });
    assert.equal(bad.status, 426);
    const mod = await r.importModule('lib/protocol-header.ts');
    assert.deepEqual(Object.values(mod.PROTOCOL_FEATURES).sort(), ['HARIMU_FAITH_FESTIVAL_HUD_ENABLED', 'HARIMU_MAP_OVERLAYS_ENABLED', 'HARIMU_MVP_JOB_TYPES_ENABLED', 'HARIMU_REALTIME_PRESENCE', 'HARIMU_WORLD_AGES_ENABLED', 'HARIMU_WORLD_ATLAS_READS_ENABLED', 'HARIMU_WORLD_SNAPSHOT_ENABLED']);
    assert.deepEqual([...read('lib/protocol-header.ts').matchAll(/^import .* from '([^']+)'/gm)].map(m => m[1]), ['./flag-pack.mjs'], 'only the flag pack is imported: no DB, no advanceWorld');
  } finally { await r.close(); }
});

test('#1748 flag on: only the exact digit string 1 is supported; 01, +1 and 1.0 get 426', async () => {
  const r = await localRuntime();
  try {
    const w = await loadWorker(r, {});
    const on = { [FLAG]: 'true' };
    for (const path of ['/api/world', '/api/version', '/api/presence/ws']) {
      const plain = await w.fetch(path, { env: on });
      const ok = await w.fetch(path, { env: on, headers: { 'Harimu-Protocol': ' 1 ' } });
      assert.deepEqual(await snapshot(ok), await snapshot(plain), `${path}: "1" (Headers trims) is supported`);
      if (path === '/api/presence/ws') assert.deepEqual(plain.calls, [['presence']], 'supported version reaches presence');
      for (const asked of ['01', '001', '+1', '1.0', '1, 1']) {
        const bad = await w.fetch(path, { env: on, headers: { 'Harimu-Protocol': asked } });
        assert.equal(bad.status, 426, `${path} ${JSON.stringify(asked)}`);
        assert.deepEqual(JSON.parse(bad.text), refusal);
        assert.deepEqual(bad.calls, [], 'refused before routing');
      }
    }
    for (const env of [{}, { [FLAG]: 'false' }]) {
      const plain = await snapshot(await w.fetch('/api/world', { env }));
      assert.deepEqual(await snapshot(await w.fetch('/api/world', { env, headers: { 'Harimu-Protocol': '01' } })), plain, 'flag off: "01" is ignored');
    }
  } finally { await r.close(); }
});

test('#1748 flag on: HEAD /api/version has the same headers as GET, including Harimu-Protocol: 1, no body, and capabilities stay GET-only', async () => {
  const r = await localRuntime();
  try {
    const versionRouteModule = version;
    // vinext answers HEAD like GET without a body.
    const w = await loadWorker(r, { '/api/version': request => { const res = versionRouteModule.GET(); return request.method === 'HEAD' ? new Response(null, { status: res.status, headers: res.headers }) : res; } });
    const on = { [FLAG]: 'true', HARIMU_WORLD_SNAPSHOT_ENABLED: 'true' };
    const get = await w.fetch('/api/version', { env: on });
    const head = await w.fetch('/api/version', { method: 'HEAD', env: on });
    assert.equal(head.status, 200);
    assert.equal(head.protocol, '1');
    assert.deepEqual(head.headers, get.headers, 'HEAD headers equal GET headers');
    assert.equal(head.text, '', 'HEAD has no body');
    assert.deepEqual(Object.keys(JSON.parse(get.text)), ['sha', 'builtAt', 'protocol', 'features']);
    const badHead = await w.fetch('/api/version', { method: 'HEAD', env: on, headers: { 'Harimu-Protocol': '01' } });
    assert.equal(badHead.status, 426, 'HEAD with an unsupported version is refused like GET');
    for (const env of [{}, { [FLAG]: 'false' }]) {
      const offHead = await w.fetch('/api/version', { method: 'HEAD', env });
      assert.equal(offHead.protocol, null);
      assert.equal(offHead.text, '');
    }
  } finally { await r.close(); }
});

test('#1748 flag on: a 101 WebSocket upgrade passes through untouched', async () => {
  const r = await localRuntime();
  try {
    const w = await loadWorker(r, {});
    for (const env of [{ [FLAG]: 'true' }, {}, { [FLAG]: 'false' }]) {
      globalThis.__protocol1744.upgrade101 = true;
      try {
        const up = await w.fetch('/api/presence/ws', { env, headers: { Upgrade: 'websocket' } });
        const upgrade = globalThis.__protocol1744.lastUpgrade;
        assert.equal(up.response, upgrade, 'the same 101 object is returned');
        assert.equal(up.status, 101);
        assert.deepEqual(upgrade.writes, [], 'no header written on the 101');
        assert.equal(upgrade.headers.get('Harimu-Protocol'), null);
        assert.deepEqual([...upgrade.headers.entries()], [['sec-websocket-accept', 'stub']]);
      } finally { globalThis.__protocol1744.upgrade101 = false; }
    }
    const refused = await w.fetch('/api/presence/ws', { env: { [FLAG]: 'true' }, headers: { 'Harimu-Protocol': '2', Upgrade: 'websocket' } });
    assert.equal(refused.status, 426); assert.deepEqual(JSON.parse(refused.text), refusal);
  } finally { await r.close(); }
});

test('ARC world-read-pure: listed in features only when GRAY 133 and GRAY 132 are both on; 133 on and 132 off keeps the map unchanged; 133 off has no features', async () => {
  const r = await localRuntime();
  const TICK = 'HARIMU_SCHEDULED_WORLD_TICK_ENABLED';
  const today = { worldSnapshot: false, mapOverlays: false, mvpJobTypes: false, worldAges: false, faithFestivalHud: false, worldAtlasReads: false, realtimePresence: false };
  try {
    const w = await loadWorker(r, { '/api/version': () => version.GET() });
    const featuresOf = async env => {
      const v = await w.fetch('/api/version', { env });
      assert.equal(v.status, 200);
      return { body: JSON.parse(v.text), text: v.text, protocol: v.protocol };
    };
    // both flags on: the key is present and true, after the existing keys; works packed in HARIMU_GRAY_PACK_2 too
    for (const [label, env] of [
      ['flat', { [FLAG]: 'true', [TICK]: 'true' }],
      ['packed', { HARIMU_GRAY_PACK_2: JSON.stringify({ [FLAG]: 'true', [TICK]: 'true' }) }],
    ]) {
      const both = await featuresOf(env);
      assert.equal(both.protocol, '1', label);
      assert.deepEqual(both.body.features, { ...today, 'world-read-pure': true }, label);
      assert.equal(Object.keys(both.body.features).at(-1), 'world-read-pure', label);
    }
    // 133 on, 132 off: the key is absent, and the map is byte-identical to the map before this change
    for (const env of [{ [FLAG]: 'true' }, { [FLAG]: 'true', [TICK]: 'false' }, { [FLAG]: 'true', HARIMU_GRAY_PACK_2: JSON.stringify({ [TICK]: 'false' }) }]) {
      const on = await featuresOf(env);
      assert.equal(on.protocol, '1');
      assert.equal(Object.hasOwn(on.body.features, 'world-read-pure'), false, JSON.stringify(env));
      assert.deepEqual(on.body.features, today, JSON.stringify(env));
      assert.deepEqual(on.text, JSON.stringify({ ...JSON.parse(on.text), features: today }), 'no extra key');
    }
    const withoutTick = await featuresOf({ [FLAG]: 'true' });
    const tickFalse = await featuresOf({ [FLAG]: 'true', [TICK]: 'false' });
    assert.equal(tickFalse.text, withoutTick.text, '132 off gives the same body whether unset or "false"');
    // 133 off (132 on or off): no features, no protocol, byte-identical to the plain version body
    const plain = await (version.GET()).text();
    for (const env of [{ [TICK]: 'true' }, { [FLAG]: 'false', [TICK]: 'true' }, { HARIMU_GRAY_PACK_2: JSON.stringify({ [FLAG]: 'false', [TICK]: 'true' }) }, { [TICK]: 'true', [FLAG]: 'false' }]) {
      const off = await featuresOf(env);
      assert.deepEqual(Object.keys(off.body), ['sha', 'builtAt'], JSON.stringify(env));
      assert.equal(off.body.features, undefined);
      assert.equal(off.protocol, null, 'no Harimu-Protocol header when 133 is off');
      assert.equal(off.text, plain, 'flag-off body is the plain version body');
    }
  } finally { await r.close(); }
});

test('#1727 capabilities: realtimeWorld, citySummary, worldNumericFields and httpErrorEnvelope are each listed only when its own GRAY flag is on, behind GRAY 133', async () => {
  const r = await localRuntime();
  const TICK = 'HARIMU_SCHEDULED_WORLD_TICK_ENABLED';
  const caps = { realtimeWorld: 'HARIMU_REALTIME_WORLD_ENABLED', citySummary: 'HARIMU_CITY_ID_SUMMARY_ENABLED', worldNumericFields: 'HARIMU_WORLD_NUMERIC_FIELDS_ENABLED', httpErrorEnvelope: 'HARIMU_HTTP_ERROR_ENVELOPE_ENABLED', realtimeCity: 'HARIMU_REALTIME_CITY_ENABLED', bearerOriginBypass: 'HARIMU_BEARER_ORIGIN_BYPASS_ENABLED', realtimeNation: 'HARIMU_REALTIME_NATION_ENABLED', realtimeErrorTopic: 'HARIMU_REALTIME_ERROR_TOPIC_ENABLED', realtimeCityChat: 'HARIMU_REALTIME_CITY_CHAT_ENABLED' };
  const keys = Object.keys(caps);
  const today = { worldSnapshot: false, mapOverlays: false, mvpJobTypes: false, worldAges: false, faithFestivalHud: false, worldAtlasReads: false, realtimePresence: false };
  const allOn = Object.fromEntries(Object.values(caps).map(f => [f, 'true']));
  try {
    const w = await loadWorker(r, { '/api/version': request => { const res = version.GET(); return request.method === 'HEAD' ? new Response(null, { status: res.status, headers: res.headers }) : res; } });
    const featuresOf = async env => {
      const v = await w.fetch('/api/version', { env });
      assert.equal(v.status, 200);
      return { body: JSON.parse(v.text), text: v.text, protocol: v.protocol, headers: v.headers };
    };
    const mod = await r.importModule('lib/protocol-header.ts');
    assert.deepEqual(mod.PROTOCOL_CAPABILITIES, caps);
    const gray = FLAG_PACKS.HARIMU_GRAY_PACK;
    assert.deepEqual(Object.values(caps).map(f => gray.indexOf(f) + 1), [137, 135, 139, 136, 140, 141, 142, 143, 144], 'GRAY numbers');

    // each flag on alone, flat and packed in HARIMU_GRAY_PACK_2: only its key is added, true, and the other three are absent
    for (const key of keys) {
      for (const [label, env] of [
        ['flat', { [FLAG]: 'true', [caps[key]]: 'true' }],
        ['packed', { HARIMU_GRAY_PACK_2: JSON.stringify({ [FLAG]: 'true', [caps[key]]: 'true' }) }],
      ]) {
        const got = await featuresOf(env);
        assert.equal(got.protocol, '1', `${key} ${label}`);
        assert.deepEqual(got.body.features, { ...today, [key]: true }, `${key} ${label}`);
        for (const other of keys.filter(k => k !== key)) assert.equal(Object.hasOwn(got.body.features, other), false, `${key} ${label}: ${other} absent`);
      }
      // the same flag set to "false" or "TRUE" does not add the key
      for (const value of ['false', 'TRUE', '1']) {
        const got = await featuresOf({ [FLAG]: 'true', [caps[key]]: value });
        assert.deepEqual(got.body.features, today, `${key}=${value}`);
      }
    }

    // all 4 plus GRAY 132 on: world-read-pure, then the four keys in order, all true
    for (const [label, env] of [
      ['flat', { [FLAG]: 'true', [TICK]: 'true', ...allOn }],
      ['packed', { HARIMU_GRAY_PACK_2: JSON.stringify({ [FLAG]: 'true', [TICK]: 'true', ...allOn }) }],
    ]) {
      const got = await featuresOf(env);
      assert.deepEqual(got.body.features, { ...today, 'world-read-pure': true, realtimeWorld: true, citySummary: true, worldNumericFields: true, httpErrorEnvelope: true, realtimeCity: true, bearerOriginBypass: true, realtimeNation: true, realtimeErrorTopic: true, realtimeCityChat: true }, label);
      assert.deepEqual(Object.keys(got.body.features).slice(-10), ['world-read-pure', ...keys], label);
      assert.deepEqual(Object.keys(got.body), ['sha', 'builtAt', 'protocol', 'features'], label);
    }

    // GRAY 133 on, all 4 off: none of the keys, map unchanged (whether unset or "false", flat or packed)
    const allFalse = Object.fromEntries(Object.values(caps).map(f => [f, 'false']));
    const base = await featuresOf({ [FLAG]: 'true' });
    for (const env of [{ [FLAG]: 'true', ...allFalse }, { HARIMU_GRAY_PACK_2: JSON.stringify({ [FLAG]: 'true', ...allFalse }) }]) {
      const got = await featuresOf(env);
      assert.deepEqual(got.body.features, today, JSON.stringify(env));
      for (const key of keys) assert.equal(Object.hasOwn(got.body.features, key), false, key);
      assert.equal(got.text, base.text, 'all 4 off gives the body from before this change');
    }

    // HEAD /api/version: same headers as GET, no body, with the 4 on
    const headEnv = { [FLAG]: 'true', ...allOn };
    const head = await w.fetch('/api/version', { method: 'HEAD', env: headEnv });
    const get = await featuresOf(headEnv);
    assert.equal(head.status, 200); assert.equal(head.text, '', 'HEAD has no body');
    const noId = hs => hs.filter(([k]) => k !== 'x-request-id');
    assert.deepEqual(noId(head.headers), noId(get.headers), 'HEAD headers equal GET headers (X-Request-Id is per request)');

    // GRAY 133 off with all 4 on: no features, no protocol, byte-identical to the plain version body
    const plain = await (version.GET()).text();
    for (const env of [allOn, { [FLAG]: 'false', ...allOn }, { HARIMU_GRAY_PACK_2: JSON.stringify({ [FLAG]: 'false', ...allOn }) }, { ...allOn, [TICK]: 'true' }]) {
      const off = await featuresOf(env);
      assert.deepEqual(Object.keys(off.body), ['sha', 'builtAt'], JSON.stringify(env));
      assert.equal(off.body.features, undefined);
      assert.equal(off.protocol, null);
      assert.equal(off.text, plain, 'GRAY 133 off: plain version body');
      const offHead = await w.fetch('/api/version', { method: 'HEAD', env });
      assert.equal(offHead.text, ''); assert.equal(offHead.protocol, null);
    }
  } finally { await r.close(); }
});

test('#1727/#1729 realtimeCity: listed only when GRAY 133 and GRAY 140 are both on; does not follow legacy realtimePresence; HEAD has headers and no body', async () => {
  const r = await localRuntime();
  const CITY = 'HARIMU_REALTIME_CITY_ENABLED', WORLD = 'HARIMU_REALTIME_WORLD_ENABLED';
  const today = { worldSnapshot: false, mapOverlays: false, mvpJobTypes: false, worldAges: false, faithFestivalHud: false, worldAtlasReads: false, realtimePresence: false };
  try {
    const w = await loadWorker(r, { '/api/version': request => { const res = version.GET(); return request.method === 'HEAD' ? new Response(null, { status: res.status, headers: res.headers }) : res; } });
    const get = async env => { const v = await w.fetch('/api/version', { env }); assert.equal(v.status, 200); return v; };
    const gray = FLAG_PACKS.HARIMU_GRAY_PACK;
    assert.equal(gray.indexOf(CITY) + 1, 140, 'HARIMU_REALTIME_CITY_ENABLED is GRAY 140');

    // GRAY 133 + 140 on, flat and packed: realtimeCity true, last key; realtimePresence unchanged
    for (const [label, env] of [
      ['flat', { [FLAG]: 'true', [CITY]: 'true' }],
      ['packed', { HARIMU_GRAY_PACK_2: JSON.stringify({ [FLAG]: 'true', [CITY]: 'true' }) }],
    ]) {
      const v = await get(env);
      assert.equal(v.protocol, '1', label);
      const features = JSON.parse(v.text).features;
      assert.deepEqual(features, { ...today, realtimeCity: true }, label);
      assert.equal(Object.keys(features).at(-1), 'realtimeCity', label);
    }
    // GRAY 140 on together with realtimeWorld: both keys, in capability order
    const bothRt = JSON.parse((await get({ [FLAG]: 'true', [CITY]: 'true', [WORLD]: 'true' })).text).features;
    assert.deepEqual(bothRt, { ...today, realtimeWorld: true, realtimeCity: true });
    // realtimeWorld on alone does not add realtimeCity; legacy realtimePresence on does not either
    assert.equal(Object.hasOwn(JSON.parse((await get({ [FLAG]: 'true', [WORLD]: 'true' })).text).features, 'realtimeCity'), false);
    const legacy = JSON.parse((await get({ [FLAG]: 'true', HARIMU_REALTIME_PRESENCE: 'true' })).text).features;
    assert.deepEqual(legacy, { ...today, realtimePresence: true }, 'legacy realtimePresence does not add realtimeCity');

    // GRAY 133 on, GRAY 140 off / "false" / "TRUE" / "1": key omitted, map unchanged
    const base = await get({ [FLAG]: 'true' });
    for (const env of [{ [FLAG]: 'true', [CITY]: 'false' }, { [FLAG]: 'true', [CITY]: 'TRUE' }, { [FLAG]: 'true', [CITY]: '1' },
      { HARIMU_GRAY_PACK_2: JSON.stringify({ [FLAG]: 'true', [CITY]: 'false' }) }]) {
      const v = await get(env);
      const features = JSON.parse(v.text).features;
      assert.equal(Object.hasOwn(features, 'realtimeCity'), false, JSON.stringify(env));
      assert.deepEqual(features, today, JSON.stringify(env));
      assert.equal(v.text, base.text, 'GRAY 140 off gives the body from before this change');
    }

    // HEAD /api/version with GRAY 140 on: same headers as GET, no body
    const headEnv = { [FLAG]: 'true', [CITY]: 'true' };
    const head = await w.fetch('/api/version', { method: 'HEAD', env: headEnv });
    const g = await get(headEnv);
    assert.equal(head.status, 200); assert.equal(head.text, '', 'HEAD has no body'); assert.equal(head.protocol, '1');
    const noId = hs => hs.filter(([k]) => k !== 'x-request-id');
    assert.deepEqual(noId(head.headers), noId(g.headers), 'HEAD headers equal GET headers (X-Request-Id is per request)');

    // GRAY 133 off with GRAY 140 on: no features, no protocol, byte-identical to the plain version body
    const plain = await (version.GET()).text();
    for (const env of [{ [CITY]: 'true' }, { [FLAG]: 'false', [CITY]: 'true' }, { HARIMU_GRAY_PACK_2: JSON.stringify({ [FLAG]: 'false', [CITY]: 'true' }) }]) {
      const v = await get(env);
      assert.equal(v.text, plain, JSON.stringify(env));
      assert.equal(v.protocol, null);
      const offHead = await w.fetch('/api/version', { method: 'HEAD', env });
      assert.equal(offHead.text, ''); assert.equal(offHead.protocol, null);
    }
  } finally { await r.close(); }
});
