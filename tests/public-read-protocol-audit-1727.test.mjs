/** #1727 (ARC ruling 7790508737, SDE4): protocol and §8.1 error-envelope contract for the four public reads a native client uses:
 *  /api/version, /api/world/snapshot, /api/cities/summary and /api/world/squares. The real worker/entry.ts fetch runs with the real
 *  lib/protocol-header.ts (GRAY 133, HARIMU_PROTOCOL_HEADER_ENABLED), lib/http-error-envelope.ts (GRAY 136, HARIMU_HTTP_ERROR_ENVELOPE_ENABLED)
 *  and flag pack; vinext is stubbed and routes each path to the real route module from localRuntime. vinext answers an unsupported method
 *  with an empty 405 and a thrown route handler with an empty 500, so the stub does the same.
 *  GRAY 133 on: every response carries `Harimu-Protocol: 1`; an unsupported request `Harimu-Protocol` is a 426.
 *  GRAY 136 on: every /api/* response carries X-Request-Id, and a JSON error body gains code and requestId (the same id). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { localRuntime } from './helpers/local-runtime.mjs';

const H = 'HARIMU_PROTOCOL_HEADER_ENABLED', E = 'HARIMU_HTTP_ERROR_ENVELOPE_ENABLED';
const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function loadWorker(r) {
  const dir = await mkdtemp(join(tmpdir(), 'public-read-audit-1727-'));
  const protocolUrl = pathToFileURL(join(dir, 'protocol-header.mjs')).href;
  const envelopeUrl = pathToFileURL(join(dir, 'http-error-envelope.mjs')).href;
  const flagPackUrl = JSON.stringify(new URL('../lib/flag-pack.mjs', import.meta.url).href);
  const compile = file => ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
    .replace(/from ['"]\.\/flag-pack\.mjs['"]/, `from ${flagPackUrl}`);
  await writeFile(new URL(protocolUrl), compile('lib/protocol-header.ts'));
  await writeFile(new URL(envelopeUrl), compile('lib/http-error-envelope.ts'));
  const mods = {};
  for (const [p, f] of [['/api/world/snapshot', 'app/api/world/snapshot/route.ts'], ['/api/cities/summary', 'app/api/cities/summary/route.ts'], ['/api/world/squares', 'app/api/world/squares/route.ts']]) mods[p] = await r.importModule(f);
  const versionExports = {};
  new Function('exports', '__HARIMU_BUILD_SHA__', '__HARIMU_BUILT_AT__', ts.transpileModule(read('app/api/version/route.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(versionExports, 'a'.repeat(40), '2026-12-16T00:00:00.000Z');
  mods['/api/version'] = versionExports;
  globalThis.__audit1727 = { mods, env: null, throwSquares: false };
  const stubs = {
    'vinext/server/app-router-entry': `export default { async fetch(request) { const g = globalThis.__audit1727; const p = new URL(request.url).pathname; const m = g.mods[p];
      if (!m) return Response.json({ error: 'Not found.', reason: 'not_found' }, { status: 404, headers: { 'Cache-Control': 'private, no-store' } });
      if (p === '/api/world/squares' && g.throwSquares) return new Response(null, { status: 500 });
      const h = m[request.method] ?? (request.method === 'HEAD' ? m.GET : undefined);
      if (!h) return new Response(null, { status: 405 });
      const res = await h(request);
      return request.method === 'HEAD' ? new Response(null, { status: res.status, headers: res.headers }) : res; } };`,
    'cloudflare:workers': `export const env = new Proxy({}, { get: (_, key) => globalThis.__audit1727.env?.[key], has: (_, key) => key in (globalThis.__audit1727.env ?? {}) });`,
    '../lib/city-presence': `export const presenceSocketPath = '/api/presence/ws'; export async function presenceUpgrade() { return new Response('Upgrade Required', { status: 426 }); }`,
    '../lib/better-auth': `export const isBetterAuthPath = p => p === '/api/auth' || p.startsWith('/api/auth/'); export function createAuth() { return null; }`,
    '../lib/account-suspension': `export async function accountSuspensionGate() { return null; }`,
  };
  const entrySrc = read('worker/entry.ts');
  let source = entrySrc.replace(/export \{ (CityPresence|WorldRealtime) \} from '\.\/[a-z-]+';.*\n/g, '');
  source = source.replace(/from (['"])([^'"]+)\1/g, (_m, _q, spec) => {
    if (spec === '../lib/protocol-header.ts') return `from ${JSON.stringify(protocolUrl)}`;
    if (spec === '../lib/http-error-envelope.ts') return `from ${JSON.stringify(envelopeUrl)}`;
    if (spec === '../lib/flag-pack.mjs') return `from ${flagPackUrl}`;
    if (stubs[spec]) return `from ${JSON.stringify(pathToFileURL(join(dir, `stub-${Object.keys(stubs).indexOf(spec)}.mjs`)).href)}`;
    const line = entrySrc.split('\n').find(l => l.startsWith('import ') && l.includes(`'${spec}'`)) ?? '';
    const names = [...(line.match(/\{([^}]*)\}/)?.[1] ?? '').split(',')].map(n => n.trim().replace(/^type /, '')).filter(n => n && !line.match(/\{([^}]*)\}/)[1].split(',').map(x => x.trim()).includes(`type ${n}`));
    return `from ${JSON.stringify('data:text/javascript,' + encodeURIComponent('export default {};' + names.map(n => `export const ${n} = undefined;`).join('')))}`;
  });
  for (const [i, spec] of Object.keys(stubs).entries()) await writeFile(join(dir, `stub-${i}.mjs`), stubs[spec]);
  await writeFile(join(dir, 'entry.mjs'), ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText);
  const worker = (await import(pathToFileURL(join(dir, 'entry.mjs')).href)).default;
  return async (method, path, { headers = {}, env = {}, throws = false } = {}) => {
    globalThis.__audit1727.env = env; globalThis.__audit1727.throwSquares = throws;
    for (const k of ['HARIMU_WORLD_SNAPSHOT_ENABLED', 'HARIMU_CITY_ID_SUMMARY_ENABLED']) r.setFixtureEnv(k, env[k]);
    const res = await worker.fetch(new Request(`https://fixture.invalid${path}`, { method, headers }), {}, { waitUntil() {} });
    return { status: res.status, headers: Object.fromEntries(res.headers), text: await res.text() };
  };
}

const SNAP = { HARIMU_WORLD_SNAPSHOT_ENABLED: 'true' }, CITY = { HARIMU_CITY_ID_SUMMARY_ENABLED: 'true' };
const P7 = { 'Harimu-Protocol': '7' };
/** [label, method, path, headers, route flags, throws, expected status, expected error code (null: not a JSON error), expected Cache-Control] */
const cases = [
  ['version GET', 'GET', '/api/version', {}, {}, false, 200, null, 'no-store'],
  ['version HEAD', 'HEAD', '/api/version', {}, {}, false, 200, null, 'no-store'],
  ['version proto 7', 'GET', '/api/version', P7, {}, false, 426, 'version.protocol_unsupported', 'private, no-store'],
  ['version POST', 'POST', '/api/version', {}, {}, false, 405, null, null],
  ['snapshot on', 'GET', '/api/world/snapshot', {}, SNAP, false, 200, null, 'public, s-maxage=60'],
  ['snapshot off', 'GET', '/api/world/snapshot', {}, {}, false, 404, 'world.not_found', 'private, no-store'],
  ['snapshot proto 7', 'GET', '/api/world/snapshot', P7, SNAP, false, 426, 'world.protocol_unsupported', 'private, no-store'],
  ['summary valid', 'GET', '/api/cities/summary?cityId=forgehaven', {}, CITY, false, 200, null, 'public, s-maxage=60'],
  // A missing or malformed cityId is a 404 in the code and in the spec (§3.4: unknown cityId is 404); there is no 400 on this route.
  ['summary missing cityId', 'GET', '/api/cities/summary', {}, CITY, false, 404, 'cities.not_found', 'private, no-store'],
  ['summary malformed cityId', 'GET', '/api/cities/summary?cityId=Bad_Id!', {}, CITY, false, 404, 'cities.not_found', 'private, no-store'],
  ['summary unknown cityId', 'GET', '/api/cities/summary?cityId=nowhere', {}, CITY, false, 404, 'cities.not_found', 'private, no-store'],
  ['summary off', 'GET', '/api/cities/summary?cityId=forgehaven', {}, {}, false, 404, 'cities.not_found', 'private, no-store'],
  ['summary proto 7', 'GET', '/api/cities/summary?cityId=forgehaven', P7, CITY, false, 426, 'cities.protocol_unsupported', 'private, no-store'],
  ['squares GET', 'GET', '/api/world/squares', {}, {}, false, 200, null, 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400'],
  ['squares proto 7', 'GET', '/api/world/squares', P7, {}, false, 426, 'world.protocol_unsupported', 'private, no-store'],
  ['squares handler throws', 'GET', '/api/world/squares', {}, {}, true, 500, null, null],
  ['squares POST', 'POST', '/api/world/squares', {}, {}, false, 405, null, null],
];
const flagsets = { 'both off': {}, 'GRAY 133 on': { [H]: 'true' }, 'GRAY 136 on': { [E]: 'true' }, 'GRAY 133 + 136 on': { [H]: 'true', [E]: 'true' } };

for (const backend of ['sqlite', 'postgres']) test(`${backend}: public reads carry Harimu-Protocol: 1 (GRAY 133) and the §8.1 envelope with X-Request-Id (GRAY 136) on success and error paths`, async t => {
  const r = await localRuntime({ backend }); t.after(() => r.close());
  const call = await loadWorker(r);
  for (const [fname, flags] of Object.entries(flagsets)) {
    const h133 = flags[H] === 'true', g136 = flags[E] === 'true';
    for (const [label, method, path, headers, routeFlags, throws, status, code, cache] of cases) {
      const tag = `${backend} ${fname}: ${label}`;
      const unsupported = headers === P7;
      const res = await call(method, path, { headers, env: { ...flags, ...routeFlags }, throws });
      assert.equal(res.status, unsupported && !h133 ? (cases.find(c => c[0] === label.replace(' proto 7', '').replace('version proto 7', 'version GET'))?.[6] ?? 200) : status, `${tag}: status`);
      if (h133) assert.equal(res.headers['harimu-protocol'], '1', `${tag}: Harimu-Protocol: 1`);
      else assert.equal(res.headers['harimu-protocol'], undefined, `${tag}: no Harimu-Protocol when GRAY 133 is off`);
      if (unsupported && !h133) { assert.notEqual(res.status, 426, `${tag}: GRAY 133 off ignores the request header`); continue; }
      if (g136) {
        assert.match(res.headers['x-request-id'] ?? '', UUID, `${tag}: X-Request-Id`);
        if (code) {
          const body = JSON.parse(res.text);
          assert.equal(body.code, code, `${tag}: code`);
          assert.equal(body.requestId, res.headers['x-request-id'], `${tag}: body requestId equals X-Request-Id`);
          assert.equal(typeof body.error, 'string', `${tag}: error text kept`);
        } else if (res.text && res.status >= 400) {
          // #1727 public-read error contracts: vinext's empty 405/500 on these routes now get the §8.1 JSON envelope while GRAY 136 is on.
          const body = JSON.parse(res.text);
          assert.equal(typeof body.code, 'string', `${tag}: framework error gets code`);
          assert.equal(body.requestId, res.headers['x-request-id'], `${tag}: body requestId equals X-Request-Id`);
        } else if (res.text) {
          const body = JSON.parse(res.text);
          assert.equal('code' in body || 'requestId' in body, false, `${tag}: success body gets no envelope fields`);
        }
      } else {
        assert.equal(res.headers['x-request-id'], undefined, `${tag}: no X-Request-Id when GRAY 136 is off`);
        if (res.text.startsWith('{')) { const body = JSON.parse(res.text); assert.equal('code' in body || 'requestId' in body, false, `${tag}: no envelope fields`); }
      }
      assert.equal(res.headers['cache-control'] ?? null, cache, `${tag}: Cache-Control preserved`);
      if (method === 'HEAD') assert.equal(res.text, '', `${tag}: HEAD has no body`);
      if (res.status === 426) { const body = JSON.parse(res.text); assert.equal(body.reason, 'protocol_unsupported'); assert.deepEqual([body.min, body.max], [1, 1]); }
    }
  }
});

test('flag-off: with GRAY 133 and GRAY 136 off, responses match across flag values "false", and an unsupported request header is ignored', async t => {
  const r = await localRuntime(); t.after(() => r.close());
  const call = await loadWorker(r);
  for (const [, method, path, headers, routeFlags, throws] of cases) {
    const unset = await call(method, path, { headers, env: { ...routeFlags }, throws });
    const off = await call(method, path, { headers, env: { ...routeFlags, [H]: 'false', [E]: 'false' }, throws });
    assert.deepEqual(off, unset, `${method} ${path}`);
    assert.equal(unset.headers['harimu-protocol'], undefined); assert.equal(unset.headers['x-request-id'], undefined);
  }
});
