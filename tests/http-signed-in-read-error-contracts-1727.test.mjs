/** #1727: live §8.1 error contracts for the first four signed-in read routes (/api/citizen, /api/news, /api/city, /api/square), on SQLite and Postgres.
 *  The real worker/entry.ts runs with the real protocol header, error envelope and flag pack; vinext is stubbed and routes to the real route modules
 *  from localRuntime. As vinext does, an unsupported method is an empty 405 and a thrown handler is an empty 500. */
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

const ROUTES = ['/api/citizen', '/api/news', '/api/city', '/api/square'];
const UNLISTED = ['/api/admin/reports', '/api/admin/vote-buying', '/api/admin/moderation-summary'];


async function loadWorker(r) {
  const dir = await mkdtemp(join(tmpdir(), 'signed-in-read-errors-1727-'));
  const protocolUrl = pathToFileURL(join(dir, 'protocol-header.mjs')).href;
  const envelopeUrl = pathToFileURL(join(dir, 'http-error-envelope.mjs')).href;
  const flagPackUrl = JSON.stringify(new URL('../lib/flag-pack.mjs', import.meta.url).href);
  const compile = file => ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
    .replace(/from ['"]\.\/flag-pack\.mjs['"]/, 'from ' + flagPackUrl);
  await writeFile(new URL(protocolUrl), compile('lib/protocol-header.ts'));
  await writeFile(new URL(envelopeUrl), compile('lib/http-error-envelope.ts'));
  const mods = {};
  for (const p of [...ROUTES, ...UNLISTED]) mods[p] = await r.importModule('app' + p + '/route.ts');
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
    const { headers = {}, env = {}, throws = false, user = null, body } = opts;
    globalThis.__pre1727.env = env; globalThis.__pre1727.throwPath = throws ? path.split('?')[0] : null; globalThis.__pre1727.user = user;
    const request = () => new Request('https://fixture.invalid' + path, { method, headers: { Origin: 'https://fixture.invalid', 'Content-Type': 'application/json', ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const res = await worker.fetch(request(), {}, { waitUntil() {} });
    return { status: res.status, headers: Object.fromEntries(res.headers), text: await res.text() };
  };
}

const P7 = { headers: { 'Harimu-Protocol': '7' }, env: { [H]: 'true' } };
const OFF = [['unset', {}], ['"false"', { [E]: 'false' }], ['packed "false"', { HARIMU_GRAY_PACK_2: JSON.stringify({ [E]: 'false' }) }]];
const ON = [['flat', { [E]: 'true' }], ['packed', { HARIMU_GRAY_PACK_2: JSON.stringify({ [E]: 'true' }) }]];
const stripId = headers => Object.fromEntries(Object.entries(headers).filter(([k]) => k !== 'x-request-id'));
const withEnv = (opts, env) => ({ ...opts, env: { ...(opts.env ?? {}), ...env } });
/** [method, path, options, expected status]. All four routes export POST, so PUT exercises the unsupported-method 405. */
const cases = [];
for (const p of ROUTES) {
  cases.push(['GET', p, {}, 401], ['POST', p, { body: {} }, 401], ['PUT', p, {}, 405],
    ['GET', p, { throws: true }, 500], ['POST', p, { throws: true }, 500],
    ['GET', p, P7, 426], ['POST', p, { ...P7, body: {} }, 426]);
}
for (const p of ['/api/news', '/api/city', '/api/square']) cases.push(['GET', p, { user: 'newcomer' }, 403]);
cases.push(
  ['GET', '/api/news', { user: 'bob' }, 404],
  ['POST', '/api/citizen', { user: 'alice', body: { action: 'nation-start-work' } }, 404],
  ['POST', '/api/news', { user: 'alice', body: { action: 'file-state-media' } }, 404],
  ['POST', '/api/square', { user: 'alice', body: { action: 'delete', id: '6f1c2a40-7b7e-4c1e-9a3d-2f6f0c9b8a11', expectedNationId: 'kindle' } }, 404],
  ['POST', '/api/city', { user: 'alice', body: {} }, 400],
);
const synthesized = {
  405: { error: 'Method not allowed.', reason: 'method_not_allowed' },
  500: { error: 'Internal Server Error', reason: 'internal_error' },
};

for (const backend of ['sqlite', 'postgres']) {
  test(backend + ': GRAY 136 on the four signed-in reads keeps flag-off responses byte-identical and wraps errors when on', async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    await r.db.prepare("UPDATE citizens SET nation_id = 'confluence' WHERE clerk_user_id = 'bob'").run(); // no news edition while Confluence news is off
    const call = await loadWorker(r);
    const checked = (got, tag) => {
      assert.match(got.headers['x-request-id'] ?? '', UUID, tag + ': X-Request-Id');
      assert.match(got.headers['content-type'] ?? '', /json/, tag + ': JSON error body');
      const body = JSON.parse(got.text); ok(body, tag);
      assert.equal(body.requestId, got.headers['x-request-id'], tag + ': requestId');
      return body;
    };
    const pair = async (method, path, opts, status) => {
      const tag = backend + ' ' + method + ' ' + path + ' ' + status;
      const base = await call(method, path, opts);
      assert.equal(base.status, status, tag + ': ' + base.text.slice(0, 200));
      assert.equal(base.headers['x-request-id'], undefined, tag);
      for (const [name, env] of OFF) assert.deepEqual(await call(method, path, withEnv(opts, env)), base, tag + ' off ' + name);
      for (const [name, env] of ON) {
        const got = await call(method, path, withEnv(opts, env));
        assert.equal(got.status, status, tag + ' on ' + name);
        assert.equal(got.headers['cache-control'] ?? null, base.headers['cache-control'] ?? null, tag + ': Cache-Control');
        if (method === 'HEAD' && status === 500) {
          assert.equal(got.text, '', tag + ': HEAD framework error stays bodiless');
          assert.deepEqual(stripId(got.headers), base.headers, tag);
          assert.match(got.headers['x-request-id'] ?? '', UUID, tag);
          continue;
        }
        const body = checked(got, tag + ' on ' + name);
        if (base.text.startsWith('{')) {
          const legacy = JSON.parse(base.text);
          assert.equal('code' in legacy || 'requestId' in legacy, false, tag + ': flag off has no envelope fields');
          const rest = Object.fromEntries(Object.entries(body).filter(([k]) => k !== 'code' && k !== 'requestId'));
          assert.deepEqual(rest, legacy, tag + ': legacy fields unchanged');
        } else {
          assert.equal(base.text, '', tag + ': flag off framework error is bodiless');
          const made = synthesized[status];
          assert.deepEqual(body, { ...made, code: path.split('/')[2] + '.' + made.reason, requestId: got.headers['x-request-id'] }, tag);
        }
      }
    };
    for (const c of cases) await pair(...c);

    for (const path of ROUTES) {
      await pair('HEAD', path, { throws: true }, 500);
      await pair('HEAD', path, P7, 426);
      const headGet = await call('HEAD', path, { env: { [E]: 'true' } });
      assert.equal(headGet.status, 401, backend + ' HEAD ' + path + ': signed-out HEAD');
      assert.equal(headGet.text, '', backend + ' HEAD ' + path);

      const success = await call('GET', path, { user: 'alice' });
      assert.equal(success.status, 200, backend + ' ' + path + ': ' + success.text.slice(0, 200));
      for (const [name, env] of OFF) assert.deepEqual(await call('GET', path, { user: 'alice', env }), success, backend + ' ' + path + ' 200 off ' + name);
      for (const [name, env] of ON) {
        const got = await call('GET', path, { user: 'alice', env });
        assert.equal(got.status, 200, path);
        assert.equal(got.text, success.text, backend + ' ' + path + ' 200 on ' + name);
        assert.deepEqual(stripId(got.headers), success.headers, backend + ' ' + path + ' 200 headers');
        assert.match(got.headers['x-request-id'] ?? '', UUID);
      }
    }

    // Query strings do not change the exact-path match; neighbouring unlisted subpaths remain excluded.
    const query = await call('PUT', '/api/city?view=1', { env: { [E]: 'true' } });
    assert.equal(checked(query, backend + ' query').code, 'city.method_not_allowed');
    assert.equal((await call('PUT', '/api/city?view=1')).text, '');
    for (const path of UNLISTED) {
      for (const [method, status] of [['GET', 500], ['POST', 500], ['PUT', 405]]) {
        const opts = { throws: status === 500 };
        const base = await call(method, path, opts);
        const got = await call(method, path, { ...opts, env: { [E]: 'true' } });
        assert.equal(got.status, status);
        assert.equal(got.text, '', backend + ' unlisted ' + method + ' ' + path);
        assert.deepEqual(stripId(got.headers), base.headers, backend + ' unlisted ' + path);
        assert.match(got.headers['x-request-id'] ?? '', UUID);
      }
    }
  });
}
