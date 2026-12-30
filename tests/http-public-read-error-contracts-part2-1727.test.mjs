/** #1727: live §8.1 error contracts part 2 for the six remaining public player read GET routes (/api/version, /api/world,
 *  /api/world/ownership, /api/army/positions, /api/army/battles, /api/congregations), building on #1800 on SQLite and Postgres. The real worker/entry.ts
 *  runs with the real protocol header, error envelope and flag pack; vinext is stubbed and routes each path to the real route module
 *  from localRuntime. As vinext does, the stub answers an unsupported method with an empty 405 and a thrown handler with an empty 500.
 *  GRAY 136 off: error and success responses are byte-identical (flat unset/"false" and packed). GRAY 136 on (flat and packed):
 *  every error body validates against protocol/schemas/v1/http/error.json and 200 bodies are unchanged. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { localRuntime } from './helpers/local-runtime.mjs';

const E = 'HARIMU_HTTP_ERROR_ENVELOPE_ENABLED', H = 'HARIMU_PROTOCOL_HEADER_ENABLED';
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

const ROUTES = [
  ['/api/version', 'app/api/version/route.ts'], ['/api/world', 'app/api/world/route.ts'],
  ['/api/world/ownership', 'app/api/world/ownership/route.ts'], ['/api/army/positions', 'app/api/army/positions/route.ts'],
  ['/api/army/battles', 'app/api/army/battles/route.ts'], ['/api/congregations', 'app/api/congregations/route.ts'],
];
const ROUTE_FLAGS = ['HARIMU_MAP_OVERLAYS_ENABLED', 'HARIMU_ARMY_MAP_ENABLED', 'HARIMU_ARMIES_ENABLED', 'HARIMU_ARMY_BATTLES_ENABLED', 'HARIMU_ARMY_SUPPLY_ENABLED', 'HARIMU_WAR_ENABLED'];
const ALL_ON = Object.fromEntries(ROUTE_FLAGS.map(f => [f, 'true']));
/** /api/congregations exports POST too, so its unsupported-method case uses PUT. */
const POST_ROUTES = new Set(['/api/congregations']);

async function loadWorker(r) {
  const dir = await mkdtemp(join(tmpdir(), 'public-read-errors-part2-1727-'));
  const protocolUrl = pathToFileURL(join(dir, 'protocol-header.mjs')).href;
  const envelopeUrl = pathToFileURL(join(dir, 'http-error-envelope.mjs')).href;
  const flagPackUrl = JSON.stringify(new URL('../lib/flag-pack.mjs', import.meta.url).href);
  const compile = file => ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
    .replace(/from ['"]\.\/flag-pack\.mjs['"]/, 'from ' + flagPackUrl);
  await writeFile(new URL(protocolUrl), compile('lib/protocol-header.ts'));
  await writeFile(new URL(envelopeUrl), compile('lib/http-error-envelope.ts'));
  const mods = {};
  for (const [p, f] of ROUTES) if (p === '/api/version') { // not in the local-runtime module list; compiled as tests/public-read-protocol-audit-1727.test.mjs does
      const v = {}; new Function('exports', '__HARIMU_BUILD_SHA__', '__HARIMU_BUILT_AT__', ts.transpileModule(read(f), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(v, 'a'.repeat(40), '2026-12-16T00:00:00.000Z'); mods[p] = v;
    } else mods[p] = await r.importModule(f);
  globalThis.__pre1727 = { mods, env: null, throwPath: null };
  const stubs = {
    'vinext/server/app-router-entry': 'export default { async fetch(request) { const g = globalThis.__pre1727; const p = new URL(request.url).pathname; const m = g.mods[p];' +
      ' if (!m) return new Response("This page could not be found", { status: 404 });' +
      ' if (g.throwPath === p) return new Response(null, { status: 500 });' +
      ' const h = m[request.method] ?? (request.method === "HEAD" ? m.GET : undefined);' +
      ' if (!h) return new Response(null, { status: 405 });' +
      ' const res = await h(request);' +
      ' return request.method === "HEAD" ? new Response(null, { status: res.status, headers: res.headers }) : res; } };',
    'cloudflare:workers': 'export const env = new Proxy({}, { get: (_, key) => globalThis.__pre1727.env?.[key], has: (_, key) => key in (globalThis.__pre1727.env ?? {}) });',
    '../lib/city-presence': 'export const presenceSocketPath = "/api/presence/ws"; export async function presenceUpgrade() { return new Response("Upgrade Required", { status: 426 }); }',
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
  return async (method, path, opts = {}) => {
    const { headers = {}, env = {}, throws = false } = opts; const full = { ...ALL_ON, ...env };
    globalThis.__pre1727.env = full; globalThis.__pre1727.throwPath = throws ? path.split('?')[0] : null;
    for (const k of ROUTE_FLAGS) r.setFixtureEnv(k, full[k]);
    const res = await worker.fetch(new Request('https://fixture.invalid' + path, { method, headers, ...(opts.body === undefined ? {} : { body: opts.body }) }), {}, { waitUntil() {} });
    return { status: res.status, headers: Object.fromEntries(res.headers), text: await res.text() };
  };
}

const P7 = { 'Harimu-Protocol': '7' };
/** [label, method, path, headers, route flag overrides, throws, expected status] */
const errorCases = [];
for (const [path] of ROUTES) {
  errorCases.push([path + (POST_ROUTES.has(path) ? ' PUT (405)' : ' POST (405)'), POST_ROUTES.has(path) ? 'PUT' : 'POST', path, {}, {}, false, 405]);
  errorCases.push([path + ' handler throws (500)', 'GET', path, {}, {}, true, 500]);
  errorCases.push([path + ' protocol 7 (426)', 'GET', path, P7, { [H]: 'true' }, false, 426]);
}
errorCases.push(
  ['ownership off (404)', 'GET', '/api/world/ownership', {}, { HARIMU_MAP_OVERLAYS_ENABLED: 'false' }, false, 404],
  ['army positions off (404)', 'GET', '/api/army/positions', {}, { HARIMU_ARMY_MAP_ENABLED: 'false' }, false, 404],
  ['army battles off (404)', 'GET', '/api/army/battles', {}, { HARIMU_ARMY_BATTLES_ENABLED: 'false' }, false, 404],
);
const successCases = ROUTES.map(([p]) => [p, p]);
const OFF = [['unset', {}], ['"false"', { [E]: 'false' }], ['packed "false"', { HARIMU_GRAY_PACK_2: JSON.stringify({ [E]: 'false' }) }]];
const ON = [['flat', { [E]: 'true' }], ['packed', { HARIMU_GRAY_PACK_2: JSON.stringify({ [E]: 'true' }) }]];
const stripId = headers => Object.fromEntries(Object.entries(headers).filter(([k]) => k !== 'x-request-id'));
/** Non-listed /api path: vinext's empty 405 stays bodiless even with GRAY 136 on (exclusion pair). */
const NON_LISTED = '/api/admin/reports';

for (const backend of ['sqlite', 'postgres']) {
  test(backend + ': GRAY 136 off keeps every error and success response byte-identical on the six part-2 public reads', async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    const call = await loadWorker(r);
    for (const [label, method, path, headers, flags, throws] of errorCases) {
      const base = await call(method, path, { headers, env: flags, throws });
      assert.ok(base.status >= 400, label + ': ' + base.status);
      assert.equal(base.headers['x-request-id'], undefined, label);
      for (const [fname, env] of OFF) {
        const got = await call(method, path, { headers, env: { ...flags, ...env }, throws });
        assert.deepEqual(got, base, backend + ' ' + label + ' ' + fname);
        if (got.text.startsWith('{')) { const b = JSON.parse(got.text); assert.equal('code' in b || 'requestId' in b, false, label); }
      }
    }
    for (const [label, path] of successCases) {
      const base = await call('GET', path);
      assert.equal(base.status, 200, label + ': ' + base.status + ' ' + base.text.slice(0, 120));
      for (const [fname, env] of OFF) assert.deepEqual(await call('GET', path, { env }), base, backend + ' ' + label + ' ' + fname);
    }
  });

  test(backend + ': GRAY 136 on makes every error on the six part-2 public reads validate against http/error.json, and leaves 200 bodies unchanged', async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    const call = await loadWorker(r);
    for (const [label, method, path, headers, flags, throws, status] of errorCases) {
      const base = await call(method, path, { headers, env: flags, throws });
      for (const [fname, env] of ON) {
        const tag = backend + ' ' + label + ' ' + fname;
        const got = await call(method, path, { headers, env: { ...flags, ...env }, throws });
        assert.equal(got.status, status, tag + ': status');
        assert.match(got.headers['x-request-id'] ?? '', UUID, tag + ': X-Request-Id');
        assert.match(got.headers['content-type'] ?? '', /json/, tag + ': JSON error body');
        const body = JSON.parse(got.text);
        ok(body, tag);
        assert.equal(body.requestId, got.headers['x-request-id'], tag + ': body requestId equals X-Request-Id');
        assert.deepEqual(stripId(got.headers)['cache-control'] ?? null, base.headers['cache-control'] ?? null, tag + ': Cache-Control preserved');
        if (base.text.startsWith('{')) {
          const legacy = JSON.parse(base.text);
          const rest = Object.fromEntries(Object.entries(body).filter(([k]) => k !== 'code' && k !== 'requestId'));
          assert.deepEqual(rest, legacy, tag + ': legacy fields unchanged');
        }
        if (status === 426) assert.deepEqual([body.reason, body.min, body.max], ['protocol_unsupported', 1, 1], tag);
        if (status === 405) assert.equal(body.reason, 'method_not_allowed', tag);
        if (status === 500) assert.equal(body.reason, 'internal_error', tag);
      }
    }
    for (const [label, path] of successCases) {
      const base = await call('GET', path);
      assert.equal(base.status, 200, label);
      for (const [fname, env] of ON) {
        const got = await call('GET', path, { env });
        assert.equal(got.status, 200, label);
        assert.equal(got.text, base.text, backend + ' ' + label + ' ' + fname + ': 200 body unchanged');
        assert.deepEqual(stripId(got.headers), base.headers, backend + ' ' + label + ': 200 headers unchanged apart from X-Request-Id');
        assert.match(got.headers['x-request-id'] ?? '', UUID);
      }
    }
  });

  test(backend + ': HEAD framework errors stay bodiless on listed paths; a non-listed path keeps its bodiless framework error; congregations POST JSON errors are wrapped as before', async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    const call = await loadWorker(r);
    for (const [path] of ROUTES) {
      for (const opts of [{ throws: true }, { headers: P7, env: { [H]: 'true' } }]) {
        const base = await call('HEAD', path, opts);
        for (const [fname, env] of ON) {
          const got = await call('HEAD', path, { ...opts, env: { ...(opts.env ?? {}), ...env } });
          const tag = backend + ' HEAD ' + path + ' ' + fname;
          if (opts.throws) assert.equal(got.text, '', tag + ': HEAD framework error stays bodiless');
          else { assert.equal(got.status, 426, tag); ok(JSON.parse(got.text), tag + ': HEAD protocol 426 is the JSON refusal, wrapped'); }
          assert.equal(got.status, base.status, tag);
          assert.match(got.headers['x-request-id'] ?? '', UUID, tag);
        }
        for (const [, env] of OFF) assert.deepEqual(await call('HEAD', path, { ...opts, env: { ...(opts.env ?? {}), ...env } }), base, backend + ' HEAD off ' + path);
      }
    }
    const otherOn = await call('POST', NON_LISTED, { env: { [E]: 'true' } });
    const otherOff = await call('POST', NON_LISTED);
    assert.ok(otherOn.status >= 400, 'non-listed path is an error');
    assert.deepEqual([otherOn.status, otherOn.text, stripId(otherOn.headers)], [otherOff.status, otherOff.text, otherOff.headers], 'non-listed path: framework error unchanged with GRAY 136 on, apart from X-Request-Id');
    assert.equal(otherOn.text.startsWith('{'), false, 'non-listed path: not normalized');
    assert.match(otherOn.headers['x-request-id'] ?? '', UUID);
    const listedOn = await call('POST', '/api/world', { env: { [E]: 'true' } });
    assert.equal(JSON.parse(listedOn.text).reason, 'method_not_allowed', 'listed path: 405 normalized');
    const postOff = await call('POST', '/api/congregations', { body: '{}' });
    const postOn = await call('POST', '/api/congregations', { body: '{}', env: { [E]: 'true' } });
    assert.equal(postOff.status, 401);
    assert.equal('code' in JSON.parse(postOff.text), false);
    assert.equal(postOn.status, 401);
    ok(JSON.parse(postOn.text), backend + ' congregations POST 401');
  });
}
