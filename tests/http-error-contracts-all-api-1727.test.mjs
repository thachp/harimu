/** #1727: live GRAY 136 error contracts for every /api/* path, with exclusions, on SQLite and Postgres.
 *  The real worker/entry.ts runs with the real protocol header, error envelope and flag pack; vinext routes to the real route modules. */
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

const ARMY = { HARIMU_ARMIES_ENABLED: 'true', HARIMU_WAR_ENABLED: 'true' };
const ROUTES = ['/api/election', '/api/petitions', '/api/army', '/api/travel'];

async function loadWorker(r) {
  const dir = await mkdtemp(join(tmpdir(), 'all-api-errors-1727-'));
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
    const { headers = {}, env = {}, throws = false, user = null, body } = opts;
    globalThis.__pre1727.env = env; globalThis.__pre1727.throwPath = throws ? path.split('?')[0] : null; globalThis.__pre1727.user = user;
    for (const key of Object.keys(ARMY)) r.setFixtureEnv(key, env[key]);
    const request = () => new Request('https://fixture.invalid' + path, { method, headers: { Origin: 'https://fixture.invalid', 'Content-Type': 'application/json', ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const res = await worker.fetch(request(), {}, { waitUntil() {} });
    return { status: res.status, headers: Object.fromEntries(res.headers), text: await res.text() };
  };
  return Object.assign(call, { direct: applyHttpErrorEnvelope });
}


const P7 = { headers: { 'Harimu-Protocol': '7' }, env: { [H]: 'true' } };
const OFF = [['unset', {}], ['false', { [E]: 'false' }], ['packed false', { HARIMU_GRAY_PACK_2: JSON.stringify({ [E]: 'false' }) }]];
const ON = [['flat', { [E]: 'true' }], ['packed', { HARIMU_GRAY_PACK_2: JSON.stringify({ [E]: 'true' }) }]];
const stripId = headers => Object.fromEntries(Object.entries(headers).filter(([k]) => k !== 'x-request-id'));
const withEnv = (opts, env) => ({ ...opts, env: { ...(opts.env ?? {}), ...env } });

const cases = [
  ['GET', '/api/army', {}, 404], ['POST', '/api/army', { body: {} }, 404],
  ['GET', '/api/election', { user: 'newcomer' }, 403], ['GET', '/api/petitions', { user: 'newcomer' }, 403],
  ['POST', '/api/petitions', { user: 'alice', body: {} }, 400], ['POST', '/api/travel', { user: 'alice', body: {} }, 400],
  ['GET', '/api/election/unknown', {}, 404],
];
for (const p of ROUTES) {
  const env = p === '/api/army' ? ARMY : {};
  cases.push(['GET', p, { env }, 401], ['PUT', p, { env }, 405],
    ['GET', p, { env, throws: true }, 500], ['POST', p, { env, throws: true }, 500],
    ['GET', p, P7, 426], ['POST', p, { ...P7, body: {} }, 426]);
}
const made = {
  404: ['Request failed.', 'not_found'],
  405: ['Method not allowed.', 'method_not_allowed'],
  500: ['Internal Server Error', 'internal_error'],
};

for (const backend of ['sqlite', 'postgres']) {
  test(backend + ': GRAY 136 normalizes framework errors across /api/*, preserving flag-off responses, successes and HEAD', async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    const call = await loadWorker(r);
    const checked = (got, tag) => {
      assert.match(got.headers['x-request-id'] ?? '', UUID, tag);
      assert.match(got.headers['content-type'] ?? '', /json/, tag);
      const body = JSON.parse(got.text); ok(body, tag);
      assert.equal(body.requestId, got.headers['x-request-id'], tag);
      return body;
    };
    for (const [method, path, opts, status] of cases) {
      const tag = backend + ' ' + method + ' ' + path + ' ' + status;
      const base = await call(method, path, opts);
      assert.equal(base.status, status, tag + ': ' + base.text.slice(0, 200));
      assert.equal(base.headers['x-request-id'], undefined, tag);
      for (const [name, env] of OFF) assert.deepEqual(await call(method, path, withEnv(opts, env)), base, tag + ' off ' + name);
      for (const [name, env] of ON) {
        const got = await call(method, path, withEnv(opts, env));
        assert.equal(got.status, status, tag + ' on ' + name);
        assert.equal(got.headers['cache-control'] ?? null, base.headers['cache-control'] ?? null, tag);
        const body = checked(got, tag);
        if (base.text.startsWith('{')) {
          const legacy = JSON.parse(base.text);
          assert.equal('code' in legacy || 'requestId' in legacy, false, tag);
          assert.deepEqual(Object.fromEntries(Object.entries(body).filter(([k]) => k !== 'code' && k !== 'requestId')), legacy, tag);
        } else {
          const [error, reason] = made[status];
          assert.deepEqual(body, { error, reason, code: path.split('/')[2] + '.' + reason, requestId: got.headers['x-request-id'] }, tag);
        }
      }
    }
    for (const path of ROUTES) {
      const env = path === '/api/army' ? ARMY : {};
      const headOff = await call('HEAD', path, { env, throws: true });
      const headOn = await call('HEAD', path, { env: { ...env, [E]: 'true' }, throws: true });
      assert.equal(headOff.status, 500, path);
      assert.equal(headOff.text, '', path);
      assert.deepEqual([headOn.status, headOn.text, stripId(headOn.headers)], [500, '', headOff.headers], backend + ' HEAD ' + path);
      assert.match(headOn.headers['x-request-id'] ?? '', UUID);
      const headProtocol = await call('HEAD', path, withEnv(P7, { [E]: 'true' }));
      assert.equal(headProtocol.status, 426);
      checked(headProtocol, backend + ' HEAD 426 ' + path);

      const success = await call('GET', path, { env, user: 'alice' });
      assert.equal(success.status, 200, backend + ' ' + path + ': ' + success.text.slice(0, 200));
      for (const [name, flags] of OFF) assert.deepEqual(await call('GET', path, { env: { ...env, ...flags }, user: 'alice' }), success, path + ' 200 off ' + name);
      for (const [name, flags] of ON) {
        const got = await call('GET', path, { env: { ...env, ...flags }, user: 'alice' });
        assert.deepEqual([got.status, got.text, stripId(got.headers)], [200, success.text, success.headers], path + ' 200 on ' + name);
        assert.match(got.headers['x-request-id'] ?? '', UUID);
      }
    }
  });

  test(backend + ': excluded paths and path boundaries', async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    const call = await loadWorker(r);
    const excluded = [
      ['/api/admin/reports', {}], ['/api/admin/vote-buying', { throws: true }],
      ['/api/realtime', {}], ['/api/presence/ws', {}],
      ['/api/realtime', { env: { HARIMU_REALTIME_WORLD_ENABLED: 'true' } }],
    ];
    for (const [path, opts] of excluded) {
      for (const method of ['GET', 'POST', 'HEAD']) {
        const base = await call(method, path, opts);
        const tag = backend + ' excluded ' + method + ' ' + path;
        assert.ok(base.status >= 400, tag);
        for (const [, env] of OFF) assert.deepEqual(await call(method, path, withEnv(opts, env)), base, tag);
        for (const [, env] of ON) {
          const got = await call(method, path, withEnv(opts, env));
          assert.deepEqual(stripId(got.headers), base.headers, tag);
          assert.equal(got.status, base.status, tag);
          if (base.text.startsWith('{')) {
            const body = JSON.parse(got.text); ok(body, tag);
            assert.equal(body.error, JSON.parse(base.text).error, tag);
          } else assert.equal(got.text, base.text, tag);
          assert.match(got.headers['x-request-id'] ?? '', UUID, tag);
        }
      }
    }
    // Disabled Better Auth: the worker's plain-text 404 stays as on dev, with only X-Request-Id added.
    for (const path of ['/api/auth', '/api/auth/session']) {
      for (const method of ['GET', 'POST']) {
        const tag = backend + ' auth ' + method + ' ' + path;
        const base = await call(method, path);
        assert.deepEqual([base.status, base.text], [404, 'Not found'], tag);
        for (const [, env] of OFF) assert.deepEqual(await call(method, path, { env }), base, tag);
        for (const [, env] of ON) {
          const got = await call(method, path, { env });
          assert.deepEqual([got.status, got.text, stripId(got.headers)], [404, base.text, base.headers], tag);
          assert.match(got.headers['x-request-id'] ?? '', UUID, tag);
        }
      }
      // Existing JSON enrichment on auth paths is unchanged.
      const json = await call.direct({ [E]: 'true' }, new Request('https://fixture.invalid' + path), Response.json({ message: 'Unauthorized' }, { status: 401 }));
      const id = json.headers.get('x-request-id');
      assert.match(id ?? '', UUID, path);
      assert.deepEqual(await json.json(), { message: 'Unauthorized', code: 'auth.unauthorized', requestId: id }, path);
    }
    const authors = await call('GET', '/api/authors', { env: { [E]: 'true' } });
    assert.equal(JSON.parse(authors.text).code, 'authors.not_found');

    assert.equal((await call('GET', '/api/presence/ws', { env: { [E]: 'true' } })).text, 'Upgrade Required');

    // Similar names do not inherit an exclusion; non-existent WebSocket subpaths are generic missing API routes.
    for (const path of ['/api/administrator', '/api/admin-tools/reports', '/api/realtime-feed', '/api/authors', '/api/presence/ws-extra', '/api/realtime/sub', '/api/presence/ws/sub', '/api/city-chat?view=1']) {
      const base = await call('PUT', path);
      const got = await call('PUT', path, { env: { [E]: 'true' } });
      assert.equal(base.text, 'This page could not be found', path);
      assert.equal(got.status, 404, path);
      const body = JSON.parse(got.text); ok(body, path);
    }

    for (const path of ['/apix', '/apix/election', '/apiary/election', '/election', '/api']) {
      const base = await call('GET', path);
      assert.equal(base.status, 404, path);
      for (const [, env] of ON) {
        const got = await call('GET', path, { env });
        assert.equal(got.text, base.text, backend + ' outside /api/* ' + path);
        if (path !== '/api') assert.deepEqual(got, base, path);
        const response = new Response('untouched', { status: 500 });
        const direct = await call.direct(env, new Request('https://fixture.invalid' + path), response);
        assert.equal(await direct.text(), 'untouched', 'direct envelope ' + path);
      }
      const response = new Response('untouched', { status: 500 });
      assert.equal(await call.direct({}, new Request('https://fixture.invalid' + path), response), response);
    }
    const direct = await call.direct({ [E]: 'true' }, new Request('https://fixture.invalid/api/election'), new Response('untouched', { status: 500 }));
    ok(await direct.json(), 'direct envelope /api/election');
  });
}
