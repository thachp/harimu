/** #1727 E1: live GRAY 136 envelope for disabled-feature 404 { enabled: false } on five routes, on SQLite and Postgres. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { localRuntime } from './helpers/local-runtime.mjs';

const E = 'HARIMU_HTTP_ERROR_ENVELOPE_ENABLED';
const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const errorSchema = JSON.parse(read('protocol/schemas/v1/http/error.json'));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const typeOk = (type, value) => {
  if (type === 'object') return value !== null && typeof value === 'object' && !Array.isArray(value);
  if (type === 'array') return Array.isArray(value);
  if (type === 'integer') return typeof value === 'number' && Number.isInteger(value);
  if (type === 'number') return typeof value === 'number' && Number.isFinite(value);
  if (type === 'null') return value === null;
  return typeof value === type;
};
function problems(schema, value, path = '$') {
  const errors = [];
  if ('const' in schema && value !== schema.const) errors.push(path + ' const');
  const types = schema.type === undefined ? null : (Array.isArray(schema.type) ? schema.type : [schema.type]);
  if (types && !types.some(type => typeOk(type, value))) errors.push(path + ' type');
  if (typeof value === 'number' && schema.minimum !== undefined && value < schema.minimum) errors.push(path + ' minimum');
  if (typeof value === 'string' && schema.pattern && !new RegExp(schema.pattern).test(value)) errors.push(path + ' pattern');
  if (value !== null && typeof value === 'object' && !Array.isArray(value) && (schema.properties || schema.required || schema.additionalProperties === false)) {
    for (const key of schema.required ?? []) if (!(key in value)) errors.push(path + '.' + key + ' required');
    if (schema.additionalProperties === false) for (const key of Object.keys(value)) if (!schema.properties?.[key]) errors.push(path + '.' + key + ' unexpected');
    for (const [key, sub] of Object.entries(schema.properties ?? {})) if (key in value) errors.push(...problems(sub, value[key], path + '.' + key));
  }
  return errors;
}
const ok = (value, label) => { const found = problems(errorSchema, value); assert.deepEqual(found, [], label + ': ' + found.join('; ') + ' ' + JSON.stringify(value).slice(0, 280)); };

const FEATURES = {
  '/api/assembly': 'HARIMU_KINDLE_ASSEMBLY_ENABLED',
  '/api/canvassing': 'HARIMU_CANVASSING_ENABLED',
  '/api/debate': 'HARIMU_DEBATE_ENABLED',
  '/api/primaries': 'HARIMU_PRIMARIES_ENABLED',
  '/api/town-hall': 'HARIMU_TOWN_HALLS_ENABLED',
};
const ROUTES = Object.keys(FEATURES);

async function loadWorker(r) {
  const dir = await mkdtemp(join(tmpdir(), 'disabled-404-envelope-1727-'));
  const protocolUrl = pathToFileURL(join(dir, 'protocol-header.mjs')).href;
  const envelopeUrl = pathToFileURL(join(dir, 'http-error-envelope.mjs')).href;
  const flagPackUrl = JSON.stringify(new URL('../lib/flag-pack.mjs', import.meta.url).href);
  const compile = file => ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
    .replace(/from ['"]\.\/flag-pack\.mjs['"]/, 'from ' + flagPackUrl);
  await writeFile(new URL(protocolUrl), compile('lib/protocol-header.ts'));
  await writeFile(new URL(envelopeUrl), compile('lib/http-error-envelope.ts'));
  const mods = {};
  for (const p of ROUTES) mods[p] = await r.importModule('app' + p + '/route.ts');
  const { identify } = await r.importModule('lib/auth.ts');
  globalThis.__pre1727 = { mods, identify, env: null, throwPath: null, user: null };
  const stubs = {
    'vinext/server/app-router-entry': 'export default { async fetch(request) { const g = globalThis.__pre1727; const p = new URL(request.url).pathname; const m = g.mods[p];' +
      ' if (g.fixture) return Response.json(g.fixture.body, { status: g.fixture.status });' +
      ' if (!m) return new Response("This page could not be found", { status: 404 });' +
      ' if (g.throwPath === p) return new Response(null, { status: 500 });' +
      ' const h = m[request.method] ?? (request.method === "HEAD" ? m.GET : undefined);' +
      ' if (!h) return new Response(null, { status: 405 });' +
      ' if (g.user) g.identify(request, g.user);' +
      ' let res; try { res = await h(request); } catch { return new Response(null, { status: 500 }); }' +
      ' return request.method === "HEAD" ? new Response(null, { status: res.status, headers: res.headers }) : res; } };',
    'cloudflare:workers': 'export const env = new Proxy({}, { get: (_, key) => globalThis.__pre1727.env?.[key], has: (_, key) => key in (globalThis.__pre1727.env ?? {}) });',
    '../lib/city-presence': 'export const presenceSocketPath = "/api/presence/ws"; export async function presenceUpgrade() { return new Response("Upgrade Required", { status: 426 }); }',
    '../lib/realtime-world.ts': 'export const REALTIME_PATH = "/api/realtime"; export const realtimeWorldEnabled = env => env?.HARIMU_REALTIME_WORLD_ENABLED === "true"; export function realtimeUpgrade() { return Response.json({ error: "Expected WebSocket upgrade.", reason: "upgrade_required" }, { status: 426 }); }',
    '../lib/better-auth': 'export const isBetterAuthPath = p => p === "/api/auth" || p.startsWith("/api/auth/"); export function createAuth() { return null; }',
    '../lib/account-suspension': 'export async function accountSuspensionGate() { return null; }',
  };
  const entrySrc = read('worker/entry.ts');
  let source = entrySrc.replace(/export \{ (CityPresence|WorldRealtime) \} from '\.\/[a-z-]+';.*\n/g, '');
  source = source.replace(/from (['"])([^'"]+)\1/g, (_m, _q, spec) => {
    if (spec === '../lib/protocol-header.ts') return 'from ' + JSON.stringify(protocolUrl);
    if (spec === '../lib/http-error-envelope.ts') return 'from ' + JSON.stringify(envelopeUrl);
    if (spec === '../lib/flag-pack.mjs') return 'from ' + flagPackUrl;
    if (stubs[spec]) return 'from ' + JSON.stringify(pathToFileURL(join(dir, 'stub-' + Object.keys(stubs).indexOf(spec) + '.mjs')).href);
    const line = entrySrc.split('\n').find(l => l.startsWith('import ') && l.includes("'" + spec + "'")) ?? '';
    const inner = (line.match(/\{([^}]*)\}/)?.[1] ?? '').split(',').map(n => n.trim());
    const names = inner.map(n => n.replace(/^type /, '')).filter(n => n && !inner.includes('type ' + n));
    return 'from ' + JSON.stringify('data:text/javascript,' + encodeURIComponent('export default {};' + names.map(n => 'export const ' + n + ' = undefined;').join('')));
  });
  for (const [i, spec] of Object.keys(stubs).entries()) await writeFile(join(dir, 'stub-' + i + '.mjs'), stubs[spec]);
  await writeFile(join(dir, 'entry.mjs'), ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText);
  const worker = (await import(pathToFileURL(join(dir, 'entry.mjs')).href)).default;
  const { applyHttpErrorEnvelope } = await import(envelopeUrl);
  const call = async (method, path, opts = {}) => {
    const { headers = {}, env = {}, throws = false, user = null, body, fixture = null } = opts;
    globalThis.__pre1727.fixture = fixture;
    globalThis.__pre1727.env = env; globalThis.__pre1727.throwPath = throws ? path.split('?')[0] : null; globalThis.__pre1727.user = user;
    for (const key of Object.values(FEATURES)) r.setFixtureEnv(key, env[key]);
    const request = () => new Request('https://fixture.invalid' + path, { method, headers: { Origin: 'https://fixture.invalid', 'Content-Type': 'application/json', ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const res = await worker.fetch(request(), {}, { waitUntil() {} });
    return { status: res.status, headers: Object.fromEntries(res.headers), text: await res.text() };
  };
  return Object.assign(call, { direct: applyHttpErrorEnvelope });
}


const OFF = [['unset', {}], ['false', { [E]: 'false' }], ['packed false', { HARIMU_GRAY_PACK_2: JSON.stringify({ [E]: 'false' }) }]];
const ON = [['flat', { [E]: 'true' }], ['packed', { HARIMU_GRAY_PACK_2: JSON.stringify({ [E]: 'true' }) }]];
const stripId = headers => Object.fromEntries(Object.entries(headers).filter(([k]) => k !== 'x-request-id'));
const legacy = b => Object.fromEntries(Object.entries(b).filter(([k]) => k !== 'code' && k !== 'requestId'));

for (const backend of ['sqlite', 'postgres']) {
  test(backend + ': GRAY 136 adds error fields only to a 404 body that is exactly { enabled: false }', async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    const call = await loadWorker(r);
    const checkOff = async (method, path, opts, base, tag) => {
      assert.equal(base.headers['x-request-id'], undefined, tag);
      for (const [name, env] of OFF) {
        assert.deepEqual(await call(method, path, { ...opts, env: { ...(opts.env ?? {}), ...env } }), base, tag + ' off ' + name);
      }
    };

    for (const path of ROUTES) {
      for (const method of ['GET', 'POST']) {
        const tag = backend + ' ' + method + ' ' + path;
        const opts = { user: 'alice', ...(method === 'POST' ? { body: {} } : {}) };
        const base = await call(method, path, opts);
        assert.equal(base.status, 404, tag);
        assert.equal(base.text, '{"enabled":false}', tag);
        await checkOff(method, path, opts, base, tag);
        for (const [name, env] of ON) {
          const got = await call(method, path, { ...opts, env });
          assert.equal(got.status, 404, tag + ' ' + name);
          assert.deepEqual(stripId(got.headers), base.headers, tag + ': headers preserved');
          const body = JSON.parse(got.text); ok(body, tag);
          assert.match(got.headers['x-request-id'] ?? '', UUID, tag);
          assert.deepEqual(body, { enabled: false, error: 'Not found.', reason: 'not_found',
            code: path.slice(5).replaceAll('-', '_') + '.not_found', requestId: got.headers['x-request-id'] }, tag);
        }

        // With the feature enabled, the route no longer returns the disabled 404.
        const featured = { ...opts, user: null, env: { [FEATURES[path]]: 'true' } };
        const enabled = await call(method, path, featured);
        assert.ok([401, 403].includes(enabled.status), tag + ': enabled feature ' + enabled.status + ' ' + enabled.text);
        await checkOff(method, path, featured, enabled, tag + ' feature on');
        const enabledOn = await call(method, path, { ...featured, env: { ...featured.env, [E]: 'true' } });
        assert.equal(enabledOn.status, enabled.status, tag);
        const enabledBody = JSON.parse(enabledOn.text); ok(enabledBody, tag);
        assert.deepEqual(legacy(enabledBody), JSON.parse(enabled.text), tag);
      }
    }

    // Negative pairs, sent through the worker: another status, enabled not exactly false, or an extra key.
    const negatives = [
      [200, { enabled: false }], [400, { enabled: false }], [403, { enabled: false }], [409, { enabled: false }], [503, { enabled: false }],
      [404, { enabled: true }], [404, { enabled: false, extra: 1 }],
      [404, { enabled: 'false' }], [404, { enabled: 0 }], [404, { enabled: null }], [404, {}],
    ];
    for (const [status, fixtureBody] of negatives) {
      for (const method of ['GET', 'POST']) {
        const tag = backend + ' ' + method + ' ' + status + ' ' + JSON.stringify(fixtureBody);
        const opts = { fixture: { status, body: fixtureBody } };
        const base = await call(method, '/api/assembly', opts);
        assert.equal(base.status, status, tag);
        assert.deepEqual(JSON.parse(base.text), fixtureBody, tag);
        await checkOff(method, '/api/assembly', opts, base, tag);
        for (const [, env] of ON) {
          const got = await call(method, '/api/assembly', { ...opts, env });
          assert.equal(got.status, status, tag);
          const id = got.headers['x-request-id'];
          assert.match(id ?? '', UUID, tag);
          if (status === 200) assert.equal(got.text, base.text, tag);
          else {
            const reason = { 400: 'bad_request', 403: 'forbidden', 404: 'not_found', 409: 'conflict', 503: 'unavailable' }[status];
            assert.deepEqual(JSON.parse(got.text), { ...fixtureBody, code: 'assembly.' + reason, ...(status === 503 ? { retryAfter: 10 } : {}), requestId: id }, tag);
          }
        }
      }
    }
    // Shape-based: the same body on another API path is enriched too.
    const other = await call('GET', '/api/other-feature', { fixture: { status: 404, body: { enabled: false } }, env: { [E]: 'true' } });
    assert.deepEqual(legacy(JSON.parse(other.text)), { enabled: false, error: 'Not found.', reason: 'not_found' });
    ok(JSON.parse(other.text), backend + ' other path');
  });
}
