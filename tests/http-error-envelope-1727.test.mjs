/** #1727 §8.1 (harimu-docs client protocol spec): HTTP error envelope behind HARIMU_HTTP_ERROR_ENVELOPE_ENABLED
 *  (GRAY 136, dense index 135; re-pins to GRAY 137 if #1683 merges first). Flag on: every /api/* response carries X-Request-Id, and a JSON error body gains
 *  code, requestId and, on 429 or 503, retryAfter seconds equal to Retry-After. Flag off: the same response object
 *  dispatch returned, headers and body byte-identical. SQLite and PGlite cover the real account-export 429. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { FLAG_PACKS, flagOn, grayPackOf } from '../lib/flag-pack.mjs';
import { DEFAULT_RETRY_AFTER_SECONDS, HTTP_ERROR_ENVELOPE_FLAG, REQUEST_ID_HEADER, applyHttpErrorEnvelope, errorCode } from '../lib/http-error-envelope.ts';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';

const FLAG = HTTP_ERROR_ENVELOPE_FLAG;
const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const strip = text => JSON.parse(text.replace(/^\s*\/\/.*$/gm, ''));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const on = { [FLAG]: 'true' };

async function snap(response) {
  const text = response.status === 101 ? '' : await response.clone().text();
  return { status: response.status, headers: [...response.headers.entries()].sort(), text };
}

/** Loads worker/entry.ts with the real protocol header, error envelope and flag pack; every other import is stubbed. */
async function loadWorker(routes) {
  const dir = await mkdtemp(join(tmpdir(), 'envelope-1727-worker-'));
  const protocolUrl = pathToFileURL(join(dir, 'protocol-header.mjs')).href;
  const envelopeUrl = pathToFileURL(join(dir, 'http-error-envelope.mjs')).href;
  const flagPackUrl = JSON.stringify(new URL('../lib/flag-pack.mjs', import.meta.url).href);
  const compile = file => ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
    .replace(/from ['"]\.\/flag-pack\.mjs['"]/, `from ${flagPackUrl}`);
  await writeFile(new URL(protocolUrl), compile('lib/protocol-header.ts'));
  await writeFile(new URL(envelopeUrl), compile('lib/http-error-envelope.ts'));
  globalThis.__envelope1727 = { routes, env: null, upgrade101: false };
  const stubs = {
    'vinext/server/app-router-entry': `export default { async fetch(request) { const g = globalThis.__envelope1727; const route = g.routes[new URL(request.url).pathname];
      return route ? route(request) : Response.json({ error: 'Not found.', reason: 'not_found' }, { status: 404, headers: { 'Cache-Control': 'private, no-store' } }); } };`,
    'cloudflare:workers': `export const env = new Proxy({}, { get: (_, key) => globalThis.__envelope1727.env?.[key], has: (_, key) => key in (globalThis.__envelope1727.env ?? {}) });`,
    '../lib/city-presence': `export const presenceSocketPath = '/api/presence/ws'; export async function presenceUpgrade() { const g = globalThis.__envelope1727;
      if (g.upgrade101) { const headers = new Headers(); const upgrade = { status: 101, headers, body: null, writes: [] }; const set = headers.set.bind(headers); headers.set = (k, v) => { upgrade.writes.push(k); return set(k, v); }; return upgrade; }
      return new Response('Upgrade Required', { status: 426 }); }`,
    '../lib/better-auth': `export const isBetterAuthPath = p => p === '/api/auth' || p.startsWith('/api/auth/'); export function createAuth() { return null; }`,
    '../lib/account-suspension': `export async function accountSuspensionGate() { return null; }`,
  };
  let source = read('worker/entry.ts').replace(/export \{ (CityPresence|WorldRealtime) \} from '\.\/[a-z-]+';.*\n/g, '');
  source = source.replace(/from (['"])([^'"]+)\1/g, (_match, _q, spec) => {
    if (spec === '../lib/protocol-header.ts') return `from ${JSON.stringify(protocolUrl)}`;
    if (spec === '../lib/http-error-envelope.ts') return `from ${JSON.stringify(envelopeUrl)}`;
    if (spec === '../lib/flag-pack.mjs') return `from ${flagPackUrl}`;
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
    async fetch(path, { method = 'GET', headers = {}, env = {}, body } = {}) {
      globalThis.__envelope1727.env = env;
      const request = new Request(`https://fixture.invalid${path}`, { method, headers, ...(body === undefined ? {} : { body }) });
      const response = await worker.fetch(request, {}, { waitUntil() {} });
      if (response.status === 101) return { response, status: 101, headers: [...response.headers.entries()].sort(), text: '', requestId: response.headers.get(REQUEST_ID_HEADER) };
      const text = await response.clone().text();
      return { response, status: response.status, headers: [...response.headers.entries()].sort(), text, requestId: response.headers.get(REQUEST_ID_HEADER) };
    },
  };
}

const routes = {
  '/api/city-chat': () => Response.json({ error: 'Wait 10 seconds between messages; limit 20 per hour.', reason: 'rate_limited' }, { status: 429, headers: { 'Cache-Control': 'private, no-store' } }),
  '/api/global-chat': () => Response.json({ error: 'Wait 10 seconds between messages; limit 20 per hour.', reason: 'rate_limited' }, { status: 429, headers: { 'Cache-Control': 'private, no-store' } }),
  '/api/account/export': () => Response.json({ error: 'You can export your data once every 10 minutes.', reason: 'rate_limited' }, { status: 429, headers: { 'Cache-Control': 'private, no-store', 'Retry-After': '540' } }),
  '/api/tessera/rewards': () => Response.json({ error: 'The reward could not be claimed right now. Try again.', reason: 'unavailable' }, { status: 503, headers: { 'Cache-Control': 'private, no-store' } }),
  '/api/world': () => Response.json({ nations: [{ id: 'kindle' }] }, { status: 200, headers: { 'Cache-Control': 'private, no-store' } }),
  '/api/admin/plain': () => new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain;charset=UTF-8' } }),
  '/api/dated': () => Response.json({ error: 'Slow down.', reason: 'rate_limited' }, { status: 429, headers: { 'Retry-After': 'Wed, 21 Oct 2015 07:28:00 GMT' } }),
  '/api/kept': () => Response.json({ error: 'Missing.', reason: 'not_found', details: { path: '/a' }, code: 'kept.code', requestId: 'already' }, { status: 404 }),
};

test('flags: GRAY 136 at dense index 135, preview "true", production "false", registered in local-runtime', () => {
  const gray = FLAG_PACKS.HARIMU_GRAY_PACK;
  assert.equal(gray.indexOf(FLAG), 135);
  assert.equal(gray.indexOf(FLAG), gray.indexOf('HARIMU_CITY_ID_SUMMARY_ENABLED') + 1);
  assert.equal(gray.indexOf('HARIMU_REALTIME_WORLD_ENABLED'), 136, '#1760 keeps GRAY 137');
  assert.equal(gray.indexOf('HARIMU_KINDLE_BRIEF_ASSEMBLY_BALLOT_ENABLED'), 137, '#1683 is GRAY 138, dense index 137, after #1760');
  assert.equal(gray[138], 'HARIMU_WORLD_NUMERIC_FIELDS_ENABLED', '#1727 item (c) appended GRAY 139 at dense index 138, after #1758 (GRAY 138, index 137)');
  const preview = strip(read('wrangler.jsonc')), prod = strip(read('wrangler.prod.jsonc'));
  assert.equal(grayPackOf(preview.vars)[FLAG], 'true');
  assert.equal(grayPackOf(prod.vars)[FLAG], 'false');
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf(FLAG), 135);
  assert.equal(Object.keys(grayPackOf(prod.vars)).indexOf(FLAG), 135);
  assert.equal(preview.vars[FLAG], undefined, 'packed, not its own binding');
  assert.equal(flagOn({ HARIMU_GRAY_PACK_2: preview.vars.HARIMU_GRAY_PACK_2 }, FLAG), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK_2: prod.vars.HARIMU_GRAY_PACK_2 }, FLAG), false);
  assert.equal(flagOn({ HARIMU_GRAY_PACK_2: preview.vars.HARIMU_GRAY_PACK_2, [FLAG]: 'false' }, FLAG), false, 'a direct string wins');
  assert.match(read('tests/helpers/local-runtime.mjs'), /'lib\/http-error-envelope\.ts'/);
  assert.equal(errorCode('/api/city-chat', 429, { reason: 'rate_limited' }), 'chat.rate_limited');
  assert.equal(errorCode('/api/global-chat', 429, { reason: 'rate_limited' }), 'chat.rate_limited');
  assert.equal(errorCode('/api/dm-chat', 429, { reason: 'rate_limited' }), 'chat.rate_limited');
  assert.equal(errorCode('/api/account/export', 429, { reason: 'rate_limited' }), 'account.rate_limited');
  assert.equal(errorCode('/api/account/export', 401, {}), 'account.unauthorized');
  assert.equal(errorCode('/api/tessera/rewards', 503, { reason: 'unavailable' }), 'tessera.unavailable');
  assert.equal(errorCode('/api/version', 426, { reason: 'protocol_unsupported' }), 'version.protocol_unsupported');
  assert.equal(DEFAULT_RETRY_AFTER_SECONDS, 10);
});

test('flag off: worker responses stay byte-identical', async () => {
  const raw = Response.json({ error: 'Sign in required.' }, { status: 401, headers: { 'Cache-Control': 'private, no-store' } });
  const request = new Request('https://fixture.invalid/api/account/export');
  for (const env of [{}, { [FLAG]: 'false' }, { HARIMU_GRAY_PACK_2: JSON.stringify({ [FLAG]: 'false' }) }, { HARIMU_GRAY_PACK_2: JSON.stringify({ [FLAG]: 'true' }), [FLAG]: 'false' }]) {
    const again = raw.clone();
    assert.equal(await applyHttpErrorEnvelope(env, request, again), again, `flag off returns the same object (${JSON.stringify(env)})`);
  }
  const w = await loadWorker(routes);
  const paths = ['/api/city-chat', '/api/account/export', '/api/tessera/rewards', '/api/world', '/api/admin/plain', '/api/nope', '/world', '/api/presence/ws'];
  for (const path of paths) {
    const base = await snap((await w.fetch(path)).response);
    assert.equal(base.headers.some(([k]) => k.toLowerCase() === 'x-request-id'), false, path);
    for (const env of [{}, { [FLAG]: 'false' }, { HARIMU_GRAY_PACK_2: JSON.stringify({ [FLAG]: 'false' }) }]) {
      for (const headers of [{}, { 'X-Request-Id': 'client-supplied', 'Idempotency-Key': '11111111-1111-4111-8111-111111111111' }, { 'Harimu-Protocol': '2' }]) {
        assert.deepEqual(await snap((await w.fetch(path, { env, headers })).response), base, `${path} ${JSON.stringify(env)} ${JSON.stringify(headers)}`);
      }
    }
  }
});

test('flag on: X-Request-Id on every /api response, code and retryAfter on errors, success bodies unchanged', async () => {
  const w = await loadWorker(routes);
  const worldOff = await w.fetch('/api/world');
  const worldOn = await w.fetch('/api/world', { env: on, headers: { 'X-Request-Id': 'client-supplied', 'Idempotency-Key': '11111111-1111-4111-8111-111111111111' } });
  assert.equal(worldOn.text, worldOff.text, 'a success body is unchanged');
  assert.match(worldOn.requestId, UUID);
  assert.notEqual(worldOn.requestId, 'client-supplied', 'an incoming X-Request-Id is not the server id');
  assert.equal((await w.fetch('/api/world', { env: on })).requestId === worldOn.requestId, false, 'each response gets its own id');
  const page = await w.fetch('/world', { env: on });
  assert.equal(page.requestId, null, 'non-/api responses are untouched');
  assert.equal(page.text, (await w.fetch('/world')).text);

  const chat = await w.fetch('/api/city-chat', { env: on });
  const chatBody = JSON.parse(chat.text);
  assert.equal(chat.status, 429);
  assert.deepEqual(Object.keys(chatBody), ['error', 'reason', 'code', 'retryAfter', 'requestId']);
  assert.equal(chatBody.error, 'Wait 10 seconds between messages; limit 20 per hour.');
  assert.equal(chatBody.reason, 'rate_limited');
  assert.equal(chatBody.code, 'chat.rate_limited');
  assert.equal(chatBody.retryAfter, 10);
  assert.equal(chatBody.requestId, chat.requestId);
  assert.match(chat.requestId, UUID);
  assert.equal(chat.response.headers.get('Retry-After'), '10');
  assert.equal(chat.response.headers.get('Cache-Control'), 'private, no-store');
  const prior = JSON.stringify({ error: 'Slow.', reason: 'rate_limited', retryAfter: 7 });
  const rebuilt = await applyHttpErrorEnvelope(on, new Request('https://fixture.invalid/api/city-chat'), new Response(prior, { status: 429, headers: { 'Content-Type': 'application/json', 'Content-Length': '2', 'Retry-After': '540' } }));
  const rebuiltText = await rebuilt.text();
  assert.equal(JSON.parse(rebuiltText).retryAfter, 7, 'an existing numeric retryAfter is kept');
  const len = rebuilt.headers.get('Content-Length');
  assert.ok(len === null || Number(len) === Buffer.byteLength(rebuiltText), 'Content-Length matches the rebuilt body');
  assert.equal(JSON.parse((await w.fetch('/api/global-chat', { env: on })).text).code, 'chat.rate_limited');

  const exp = await w.fetch('/api/account/export', { env: on });
  const expBody = JSON.parse(exp.text);
  assert.equal(expBody.code, 'account.rate_limited');
  assert.equal(expBody.retryAfter, 540);
  assert.equal(exp.response.headers.get('Retry-After'), '540', 'an existing delta-seconds Retry-After is kept');
  assert.equal(expBody.error, 'You can export your data once every 10 minutes.');
  assert.equal(expBody.reason, 'rate_limited');
  assert.equal(expBody.requestId, exp.requestId);

  const down = await w.fetch('/api/tessera/rewards', { env: on });
  const downBody = JSON.parse(down.text);
  assert.equal(down.status, 503);
  assert.equal(downBody.code, 'tessera.unavailable');
  assert.equal(downBody.retryAfter, 10);
  assert.equal(down.response.headers.get('Retry-After'), '10');
  assert.equal(downBody.error, 'The reward could not be claimed right now. Try again.');
  assert.equal(downBody.reason, 'unavailable');

  const plain = await w.fetch('/api/admin/plain', { env: on });
  assert.equal(plain.status, 404);
  assert.equal(plain.text, 'Not found', 'a non-JSON error body is unchanged');
  assert.match(plain.requestId, UUID);

  const dated = await w.fetch('/api/dated', { env: on });
  const datedBody = JSON.parse(dated.text);
  assert.equal(dated.response.headers.get('Retry-After'), 'Wed, 21 Oct 2015 07:28:00 GMT');
  assert.equal('retryAfter' in datedBody, false, 'a non-integer Retry-After is left alone and no retryAfter is invented');
  assert.equal(datedBody.code, 'dated.rate_limited');
  assert.equal(datedBody.requestId, dated.requestId);

  const kept = JSON.parse((await w.fetch('/api/kept', { env: on })).text);
  assert.equal(kept.code, 'kept.code');
  assert.equal(kept.requestId, 'already');
  assert.deepEqual(kept.details, { path: '/a' });
  assert.equal(kept.error, 'Missing.');
  assert.equal('retryAfter' in kept, false);

  const both = { ...on, HARIMU_PROTOCOL_HEADER_ENABLED: 'true' };
  const refused = await w.fetch('/api/world', { env: both, headers: { 'Harimu-Protocol': '9' } });
  const refusedBody = JSON.parse(refused.text);
  assert.equal(refused.status, 426);
  assert.equal(refused.response.headers.get('Harimu-Protocol'), '1');
  assert.equal(refusedBody.error, 'Unsupported Harimu-Protocol version.');
  assert.equal(refusedBody.reason, 'protocol_unsupported');
  assert.equal(refusedBody.min, 1);
  assert.equal(refusedBody.max, 1);
  assert.equal(refusedBody.code, 'world.protocol_unsupported');
  assert.equal(refusedBody.requestId, refused.requestId);
  assert.equal('retryAfter' in refusedBody, false);
  assert.deepEqual(Object.keys(refusedBody), ['error', 'reason', 'min', 'max', 'code', 'requestId']);

  globalThis.__envelope1727.upgrade101 = true;
  const socket = await w.fetch('/api/presence/ws', { env: on });
  assert.equal(socket.status, 101);
  assert.equal(socket.requestId, null, 'a 101 upgrade is not rebuilt');
  globalThis.__envelope1727.upgrade101 = false;
});

for (const backend of ['sqlite', 'postgres']) {
  test(`${backend}: account export 429 and 401 gain the envelope, and flag off stays byte-identical`, async t => {
    const r = await localRuntime({ backend });
    t.after(() => r.close());
    r.setFixtureEnv('HARIMU_ACCOUNT_EXPORT_ENABLED', 'true');
    const route = await r.importModule('app/api/account/export/route.ts');
    const { identify } = await r.importModule('lib/auth.ts');
    const user = `envelope-${backend}`;
    const call = async who => {
      const request = new Request('https://fixture.invalid/api/account/export');
      if (who) identify(request, who);
      const response = await route.GET(request);
      return { request, response };
    };
    const signedOut = await call(null);
    assert.equal(signedOut.response.status, 401);
    const off401 = await applyHttpErrorEnvelope({}, signedOut.request, signedOut.response.clone());
    assert.deepEqual(await snap(off401), await snap(signedOut.response.clone()), 'flag off is byte-identical');
    const on401 = await applyHttpErrorEnvelope(on, signedOut.request, signedOut.response.clone());
    const body401 = JSON.parse(await on401.clone().text());
    assert.equal(body401.error, 'Sign in required.');
    assert.equal(body401.code, 'account.unauthorized');
    assert.equal('retryAfter' in body401, false);
    assert.equal(body401.requestId, on401.headers.get(REQUEST_ID_HEADER));
    assert.match(body401.requestId, UUID);
    assert.equal(on401.headers.get('Cache-Control'), 'private, no-store');

    assert.equal((await call(user)).response.status, 200);
    r.setNow(r.now + 60_000);
    const limited = await call(user);
    assert.equal(limited.response.status, 429);
    const before = await snap(limited.response.clone());
    assert.equal(before.headers.some(([k]) => k.toLowerCase() === 'x-request-id'), false);
    assert.equal('code' in JSON.parse(before.text), false);
    assert.equal(JSON.parse(before.text).reason, 'rate_limited');
    const off429 = await applyHttpErrorEnvelope({ [FLAG]: 'false' }, limited.request, limited.response.clone());
    assert.deepEqual(await snap(off429), before, 'flag off leaves the 429 byte-identical');
    const on429 = await applyHttpErrorEnvelope(on, limited.request, limited.response.clone());
    const body429 = JSON.parse(await on429.clone().text());
    const retry = limited.response.headers.get('Retry-After');
    assert.equal(retry, '540');
    assert.equal(on429.headers.get('Retry-After'), retry);
    assert.equal(body429.retryAfter, Number(retry));
    assert.equal(body429.code, 'account.rate_limited');
    assert.equal(body429.error, 'You can export your data once every 10 minutes.');
    assert.equal(body429.reason, 'rate_limited');
    assert.equal(body429.requestId, on429.headers.get(REQUEST_ID_HEADER));
    assert.equal(on429.headers.get('Cache-Control'), before.headers.find(([k]) => k.toLowerCase() === 'cache-control')[1]);
  });
}

test('mutants: removing the flag gate is caught', () => {
  const tree = mutantTree();
  try {
    const restore = tree.mutate('lib/http-error-envelope.ts', 'if (!httpErrorEnvelopeEnabled(env)) return response;', 'if (false) return response;');
    try {
      const result = tree.run(['tests/http-error-envelope-1727.test.mjs'], 'flag off: worker responses stay byte-identical');
      assert.notEqual(result.status, 0, `mutant survived:\n${result.stdout}\n${result.stderr}`);
    } finally { restore(); }
  } finally { tree.close(); }
});
