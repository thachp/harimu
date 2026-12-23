/** #1727 §8.3 item 3 (ARC ruling 7792393999): `Idempotency-Key: <uuid v4>` as a fallback for an absent body requestId (city chat post: message id),
 *  behind HARIMU_PROTOCOL_HEADER_ENABLED (GRAY 133). Flag off: ignored. Flag on: malformed header or a mismatch with the body id is 400. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { localRuntime } from './helpers/local-runtime.mjs';


const FLAG = 'HARIMU_PROTOCOL_HEADER_ENABLED', ENVELOPE = 'HARIMU_HTTP_ERROR_ENVELOPE_ENABLED';
const eligible = (r, user) => r.setVerification(user, { userId: user, emailVerified: true, phoneVerified: true, phoneUnique: true, revoked: false, checkedAt: r.now, expiresAt: r.now + 60000 });
const V1 = '6ba7b810-9dad-11d1-80b4-00c04fd430c8', V5 = '886313e1-3b8a-5372-9b90-0c9aee199e5d', BAD_VARIANT = randomUUID().replace(/^(.{19})./, '$1c');
const ELECTION_RANKING = ['ines-varro', 'tobin-achterberg', 'mara-quell'];
const malformed = [V1, V5, BAD_VARIANT, 'not-a-uuid', '', '   '];

/** One route family: its endpoint, body field, a valid command builder, and the stored-receipt lookup. */
async function family(t, name, opts = {}) {
  const r = await localRuntime({ ballotPrivacyReady: true, presidentialCalendar: true, ...opts }); t.after(() => r.close());
  eligible(r, 'alice'); await r.call('world', null);
  const iso = new Date(r.now).toISOString();
  if (name === 'city-chat') { r.setFixtureEnv('HARIMU_CITY_CHAT_ENABLED', 'true'); await r.db.prepare("INSERT OR IGNORE INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at) VALUES ('alice','kindle','Private alice',18,0,'Good standing',?,?)").bind(iso, iso).run(); }
  const electionView = name === 'election' ? (await r.call('election', 'alice')).data : null;
  const electionId = electionView?.id ?? null;
  const addressId = name === 'addresses' ? (await r.call('addresses', 'alice')).data.addresses[0].id : null;
  const cityId = name === 'city-chat' ? (await r.call('city-chat', 'alice')).data.cityId : null;
  const field = name === 'city-chat' ? 'id' : 'requestId';
  const command = id => {
    const base = name === 'petitions' ? { action: 'create', title: 'Repair the public waterworks', demand: 'Publish an audited plan to repair the district waterworks.' }
      : name === 'election' ? { action: 'vote', electionId, ranking: opts.ranking ?? ELECTION_RANKING }
      : name === 'addresses' ? { action: 'react', addressId, expectedNationId: 'kindle', reaction: 'agree' }
      : { action: 'post', text: 'hello city', expectedCityId: cityId };
        return id === undefined ? base : { ...base, [field]: id };
  };
  const stored = async id => name === 'petitions' ? (await r.db.prepare('SELECT request_id FROM civic_petition_signatures WHERE request_id=?').bind(id).all()).results
    : name === 'election' ? (await r.db.prepare('SELECT request_id FROM civic_voter_receipts WHERE request_id=?').bind(id).all()).results
    : name === 'addresses' ? (await r.db.prepare('SELECT request_id FROM address_reactions WHERE request_id=?').bind(id).all()).results
    : (await r.db.prepare('SELECT id FROM city_chat_messages WHERE id=?').bind(id).all()).results;
  const post = (body, key) => r.call(name, 'alice', body, 'https://fixture.invalid', '', key === undefined ? {} : { 'Idempotency-Key': key });
  return { r, name, field, command, stored, post };
}
const families = ['petitions', 'election', 'addresses', 'city-chat'];
for (const name of families) {
  test(`#1727 ${name}: GRAY 133 off ignores Idempotency-Key (valid, malformed or disagreeing)`, async t => {
    
    for (const flag of [undefined, 'false']) {
      for (const key of [randomUUID(), 'garbage', randomUUID()]) {
        const f = await family(t, name); if (flag !== undefined) f.r.setFixtureEnv(FLAG, flag);
        const id = randomUUID();
        const withKey = await f.post(f.command(id), key);
        let g; g = await family(t, name); if (flag !== undefined) g.r.setFixtureEnv(FLAG, flag);
        const noKey = await g.post(g.command(id));
        const norm = x => JSON.parse(JSON.stringify(x).replace(/Citizen-[0-9a-f]{16}/g, 'Citizen-#')); // city chat assigns a random handle
        assert.deepEqual(norm(withKey), norm(noKey), `${flag} ${key}`);
      }
      const f = await family(t, name); if (flag !== undefined) f.r.setFixtureEnv(FLAG, flag);
      const res = await f.post(f.command(undefined), randomUUID());
      assert.equal(res.status, 400, 'header-only without the flag is still the missing-id 400');
    }
  });

  test(`#1727 ${name}: GRAY 133 on accepts the header as the id, keeps body ids, refuses mismatch and malformed headers`, async t => {
    
    const make = async () => { const f = await family(t, name); f.r.setFixtureEnv(FLAG, 'true'); return f; };
    // header only, upper-case, stored lower-case
    let f = await make(); const upper = randomUUID().toUpperCase();
    let res = await f.post(f.command(undefined), `  ${upper} `);
    assert.equal(res.status, 200, JSON.stringify(res.data)); assert.equal((await f.stored(upper.toLowerCase())).length, 1);
    // replay through the body id
    res = await f.post(f.command(upper.toLowerCase())); assert.equal(res.status, 200);
    // body only unchanged
    f = await make(); const bodyId = randomUUID().toUpperCase(); res = await f.post(f.command(bodyId)); assert.equal(res.status, 200, JSON.stringify(res.data));
    // both present and matching, case-insensitively
    f = await make(); const same = randomUUID(); res = await f.post(f.command(same.toUpperCase()), same); assert.equal(res.status, 200, JSON.stringify(res.data));
    // both present and disagreeing
    f = await make(); res = await f.post(f.command(randomUUID()), randomUUID());
    assert.equal(res.status, 400); assert.equal(res.data.reason, 'idempotency_key_mismatch');
    // malformed header, with or without a body id
    for (const bad of malformed) for (const id of [undefined, randomUUID()]) {
      f = await make(); res = await f.post(f.command(id), bad);
      assert.equal(res.status, 400, `${JSON.stringify(bad)}`); assert.equal(res.data.reason, 'idempotency_key_invalid');
    }
    // absent header: body validation unchanged
    f = await make(); res = await f.post(f.command(undefined)); assert.equal(res.status, 400); assert.equal(res.data.reason, undefined);
    f = await make(); res = await f.post(f.command('bad-id'), undefined); assert.equal(res.status, 400);
    if (name === 'city-chat') { // delete names an existing message, so the header never fills or checks its id
      f = await make(); res = await f.post({ action: 'delete' }, randomUUID()); assert.equal(res.status, 400); assert.equal(res.data.error, 'Invalid message.');
      const mid = randomUUID(); assert.equal((await f.post(f.command(mid))).status, 200);
      res = await f.post({ action: 'delete', id: mid }, randomUUID()); assert.equal(res.status, 200, JSON.stringify(res.data));
    }
  });
}

test('#1727 helper: unit cases', async t => {
  const r = await localRuntime(); t.after(() => r.close());
  const mod = await r.importModule('lib/idempotency-key.ts');
  const req = key => new Request('https://fixture.invalid/api/petitions', { method: 'POST', headers: key === undefined ? {} : { 'Idempotency-Key': key } });
  const id = randomUUID();
  const out = (key, body, field) => mod.applyIdempotencyKey(req(key), body, field);
  r.setFixtureEnv(FLAG, undefined);
  assert.deepEqual(out('garbage', {}), { body: {} });
  r.setFixtureEnv(FLAG, 'true');
  assert.deepEqual(out(undefined, { requestId: id }), { body: { requestId: id } });
  for (const absent of [undefined, null, '']) assert.equal(out(id.toUpperCase(), { requestId: absent }).body.requestId, id);
  assert.equal(out(id, {}, 'id').body.id, id);
  assert.deepEqual(out(id.toUpperCase(), { requestId: id.toUpperCase() }), { body: { requestId: id.toUpperCase() } });
  assert.equal(out(id, { requestId: randomUUID() }).refusal.status, 400);
  assert.equal(out(id, { requestId: 5 }).refusal.status, 400);
  for (const bad of malformed) assert.equal((await out(bad, {}).refusal.json()).reason, 'idempotency_key_invalid', JSON.stringify(bad));
});

/** Real worker/entry.ts dispatch (vinext stubbed to the real route module) so the GRAY 133 protocol header and the GRAY 136 §8.1 envelope apply. */
async function loadWorker(r) {
  const dir = await mkdtemp(join(tmpdir(), 'idempotency-1727-worker-'));
  const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
  const compile = file => ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  const flagPackUrl = JSON.stringify(new URL('../lib/flag-pack.mjs', import.meta.url).href);
  // #1509: compiled copies go into the mkdtemp dir, via named variables derived from `dir` (as in tests/protocol-header-1744.test.mjs).
  const protocolUrl = pathToFileURL(join(dir, 'protocol-header.mjs')).href, envelopeUrl = pathToFileURL(join(dir, 'http-error-envelope.mjs')).href;
  const urls = { 'protocol-header': protocolUrl, 'http-error-envelope': envelopeUrl };
  await writeFile(new URL(protocolUrl), compile('lib/protocol-header.ts').replace(/from ['"]\.\/flag-pack\.mjs['"]/, `from ${flagPackUrl}`));
  await writeFile(new URL(envelopeUrl), compile('lib/http-error-envelope.ts').replace(/from ['"]\.\/flag-pack\.mjs['"]/, `from ${flagPackUrl}`));
  globalThis.__idem1727 = { env: null, route: (await r.importModule('app/api/petitions/route.ts')).POST };
  const stubs = {
    'vinext/server/app-router-entry': `export default { async fetch(request) { return globalThis.__idem1727.route(request); } };`,
    'cloudflare:workers': `export const env = new Proxy({}, { get: (_, key) => globalThis.__idem1727.env?.[key] });`,
    '../lib/better-auth': `export const isBetterAuthPath = p => p === '/api/auth' || p.startsWith('/api/auth/'); export function createAuth() { return null; }`,
    '../lib/account-suspension': `export async function accountSuspensionGate() { return null; }`,
    '../lib/city-presence': `export const presenceSocketPath = '/api/presence/ws'; export async function presenceUpgrade() { return new Response('Upgrade Required', { status: 426 }); }`,
  };
  for (const [i, spec] of Object.keys(stubs).entries()) await writeFile(join(dir, `stub-${i}.mjs`), stubs[spec]);
  let source = read('worker/entry.ts').replace(/export \{ (CityPresence|WorldRealtime) \} from '\.\/[a-z-]+';.*\n/g, '');
  source = source.replace(/from (['"])([^'"]+)\1/g, (match, _q, spec) => {
    if (spec === '../lib/protocol-header.ts') return `from ${JSON.stringify(urls['protocol-header'])}`;
    if (spec === '../lib/http-error-envelope.ts') return `from ${JSON.stringify(urls['http-error-envelope'])}`;
    if (spec === '../lib/flag-pack.mjs') return `from ${flagPackUrl}`;
    if (stubs[spec]) { const file = join(dir, `stub-${Object.keys(stubs).indexOf(spec)}.mjs`); return `from ${JSON.stringify(pathToFileURL(file).href)}`; }
    const line = read('worker/entry.ts').split('\n').find(l => l.startsWith('import ') && l.includes(`'${spec}'`)) ?? '';
    const names = [...(line.match(/\{([^}]*)\}/)?.[1] ?? '').split(',')].map(n => n.trim().replace(/^type /, '')).filter(n => n && !n.startsWith('type '));
    return `from ${JSON.stringify('data:text/javascript,' + encodeURIComponent('export default {};' + names.map(n => `export const ${n} = undefined;`).join('')))}`;
  });
  const file = join(dir, 'entry.mjs'); await writeFile(file, ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText);
  const worker = (await import(pathToFileURL(file).href)).default;
  return Object.assign(worker, { dir });
}

test('#1727 worker dispatch: GRAY 133 on returns the §8.1 envelope for mismatch and malformed headers; flag off ignores the header', async t => {
  const f = await family(t, 'petitions'); let g; const worker = await loadWorker(f.r); t.after(() => rm(worker.dir, { recursive: true, force: true }));
  const send = async (env, body, key) => {
    globalThis.__idem1727.env = env; for (const k of [FLAG, ENVELOPE]) { f.r.setFixtureEnv(k, env[k]); g?.r.setFixtureEnv(k, env[k]); }
    const headers = { Origin: 'https://fixture.invalid', 'Content-Type': 'application/json', ...(key === undefined ? {} : { 'Idempotency-Key': key }) };
    const request = new Request('https://fixture.invalid/api/petitions', { method: 'POST', headers, body: JSON.stringify(body) });
    (await (g ?? f).r.importModule('lib/auth.ts')).identify(request, 'alice');
    const response = await worker.fetch(request, {}, { waitUntil() {} });
    return { status: response.status, headers: Object.fromEntries([...response.headers].filter(([k]) => k !== 'x-request-id')), body: await response.json() };
  };
  const on = { [FLAG]: 'true', [ENVELOPE]: 'true' };
  let res = await send(on, f.command(randomUUID()), randomUUID());
  assert.equal(res.status, 400); assert.equal(res.body.code, 'petitions.idempotency_key_mismatch'); assert.equal(typeof res.body.requestId, 'string'); assert.equal(res.headers['harimu-protocol'], '1');
  res = await send(on, f.command(undefined), V1);
  assert.equal(res.status, 400); assert.equal(res.body.code, 'petitions.idempotency_key_invalid'); assert.equal(res.body.error, 'Idempotency-Key must be a UUID v4.');
  const id = randomUUID(); res = await send(on, f.command(undefined), id.toUpperCase());
  assert.equal(res.status, 200, JSON.stringify(res.body)); assert.equal((await f.stored(id)).length, 1);
  g = await family(t, 'petitions'); globalThis.__idem1727.route = (await g.r.importModule('app/api/petitions/route.ts')).POST;
  const offBody = g.command(randomUUID());
  const off1 = await send({}, offBody, 'garbage'), off2 = await send({}, offBody);
  assert.deepEqual(off1, off2); assert.equal(off1.status, 200, JSON.stringify(off1.body));
});
