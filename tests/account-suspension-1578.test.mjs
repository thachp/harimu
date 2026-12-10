/** #1578: temporary account suspension via the operator var HARIMU_ACCOUNT_SUSPENSION (docs 21.3; follow-up to #1517). Entries `citizenId@startISO..endISO`, end required, <= 90 days.
 *  Parser (copied from lib/chat-ban.ts; a malformed var suspends nobody with exactly one warning), the pure Worker gate (403 account_suspended on POST/PUT/PATCH/DELETE under /api/,
 *  reads never refused, /api/auth/* and /api/world-id/* not gated, no auth call when the var is empty), and the wiring in worker/entry.ts (before vinext.fetch; lib/auth.ts untouched). */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ACCOUNT_SUSPENSION_MAX_IDS, ACCOUNT_SUSPENSION_MAX_SECONDS, accountSuspendedUntil, accountSuspensionGate, accountSuspensionListProblem, accountSuspensionRefusal, parseAccountSuspension, routePathname, suspensionGates } from '../lib/account-suspension.ts';

const iso = seconds => new Date(seconds * 1000).toISOString().replace('.000Z', 'Z');
const T = (d, h) => `2026-12-${String(d).padStart(2, '0')}T${String(h).padStart(2, '0')}:00:00Z`, S = (d, h) => Date.parse(T(d, h)) / 1000;
const entries = n => Array.from({ length: n }, (_, i) => `u${i}@${T(1, 0)}..${T(2, 0)}`).join(',');

test('#1578 parse: id@start..end; end required, <= 90 days, no overlap per id; malformed suspends nobody with exactly one warning', () => {
  const warned = []; const w = m => warned.push(m);
  assert.equal(ACCOUNT_SUSPENSION_MAX_SECONDS, 90 * 86400);
  for (const empty of [undefined, null, '', '  ', ',', ' , ,']) assert.equal(parseAccountSuspension(empty, w).size, 0);
  assert.deepEqual(parseAccountSuspension(`alice@${T(1, 9)}..${T(1, 10)}`, w).get('alice'), [{ from: S(1, 9), to: S(1, 10) }]);
  const m = parseAccountSuspension(` alice@${T(2, 9)}..${T(3, 9)} , bob@2026-12-01T09:30:00+02:00..${T(1, 12)},alice@${T(1, 9)}..${T(2, 9)},, `, w);
  assert.deepEqual(m.get('alice'), [{ from: S(1, 9), to: S(2, 9) }, { from: S(2, 9), to: S(3, 9) }], 'sorted; touching windows are fine; empty entries ignored');
  assert.deepEqual(m.get('bob'), [{ from: S(1, 7) + 1800, to: S(1, 12) }]);
  assert.equal(parseAccountSuspension(`alice@${T(1, 0)}..${iso(S(1, 0) + ACCOUNT_SUSPENSION_MAX_SECONDS)}`, w).size, 1, 'exactly 90 days is allowed');
  assert.equal(parseAccountSuspension(entries(ACCOUNT_SUSPENSION_MAX_IDS), w).size, 90, '90 entries is the cap');
  assert.equal(warned.length, 0);
  const bads = [`alice@${T(1, 9)}`, `alice@${T(1, 9)}..`, `alice@${T(1, 10)}..${T(1, 9)}`, `alice@${T(1, 9)}..${T(1, 9)}`,
    `alice@${T(1, 0)}..${iso(S(1, 0) + ACCOUNT_SUSPENSION_MAX_SECONDS + 1)}`, `alice@${T(1, 9)}..${T(1, 11)},alice@${T(1, 10)}..${T(1, 12)}`, 'alice', 'alice,bob', 'all', 'ALL', 'true', 'False',
    `all@${T(1, 9)}..${T(1, 10)}`, `a b@${T(1, 9)}..${T(1, 10)}`, `alice@2026-12-01T09:00:00..${T(1, 10)}`, `alice@${T(1, 9)}..2026-12-01T10:00:00.5Z`,
    `alice@${T(1, 9)}..${T(1, 10)}..${T(1, 11)}`, 'alice@yesterday..tomorrow', entries(ACCOUNT_SUSPENSION_MAX_IDS + 1), 42, {}, ['a']];
  for (const bad of bads) {
    const before = warned.length;
    assert.equal(parseAccountSuspension(bad, w).size, 0, String(bad).slice(0, 48)); assert.equal(warned.length, before + 1, `one warning: ${String(bad).slice(0, 48)}`);
    assert.equal(typeof accountSuspensionListProblem(bad), 'string');
  }
  assert.match(warned[0], /HARIMU_ACCOUNT_SUSPENSION is malformed \(must give every suspension an end time.*suspends nobody/);
  assert.equal(accountSuspensionListProblem(''), null); assert.equal(accountSuspensionListProblem(undefined), null);
  assert.equal(parseAccountSuspension(`good@${T(1, 9)}..${T(1, 10)},bad`, w).size, 0, 'one bad entry fails the whole var safe (suspends nobody)');
});

test('#1578 accountSuspendedUntil: the end for start <= now < end; null at exactly end, before start (not yet started), after (expired) and for unlisted ids', () => {
  const map = parseAccountSuspension(`alice@${T(1, 9)}..${T(1, 10)},alice@${T(2, 9)}..${T(2, 10)}`);
  for (const [now, want] of [[S(1, 9) - 1, null], [S(1, 9), S(1, 10)], [S(1, 10) - 1, S(1, 10)], [S(1, 10), null], [S(2, 9) + 5, S(2, 10)], [S(2, 10), null], [S(9, 0), null]]) assert.equal(accountSuspendedUntil(map, 'alice', now), want, String(now));
  assert.equal(accountSuspendedUntil(map, 'bob', S(1, 9)), null);
});

test('#1578 gated requests: mutating methods under /api/ except /api/auth/* and /api/world-id/*', () => {
  for (const method of ['POST', 'put', 'PATCH', 'DELETE']) assert.equal(suspensionGates(method, '/api/citizen'), true, method);
  for (const method of ['GET', 'HEAD', 'OPTIONS']) assert.equal(suspensionGates(method, '/api/citizen'), false, method);
  for (const path of ['/api/auth/sign-in', '/api/auth', '/api/world-id/verify', '/api/world-id', '/', '/world', '/apiary']) assert.equal(suspensionGates('POST', path), false, path);
  assert.equal(suspensionGates('POST', '/api/authors'), true, 'only the auth path itself is exempt');
});

test('#1578 QA1 on #1582: the gate decides on the decoded route path (vinext decodes each segment), so encoded /api forms cannot step around it', () => {
  assert.equal(routePathname('/%61pi/citizen'), '/api/citizen');
  assert.equal(routePathname('/a%70i/citizen'), '/api/citizen');
  assert.equal(routePathname('/api//citizen/./x/../y'), '/api/citizen/y');
  assert.equal(routePathname('/api/a%2Fb'), '/api/a%2Fb', 'an encoded slash stays inside its segment');
  assert.equal(routePathname('/api/a%23b%3Fc%5Cd'), '/api/a%23b%3Fc%5Cd');
  assert.equal(routePathname('/%2561pi/x'), '/%61pi/x', 'decoded once, like vinext');
  assert.equal(routePathname('/api/%zz'), null); assert.equal(routePathname('/%zzapi'), null);
  for (const path of ['/%61pi/x', '/a%70i/x', '/%61%70%69/x', '/api//x', '/api/./x', '/api/%2e%2e/api/x', '/api/%zz', '/%zzapi', '/%zzapi/x', '/api/%e0%a4%a']) {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) assert.equal(suspensionGates(method, path), true, `${method} ${path}`);
    assert.equal(suspensionGates('GET', path), false, `GET ${path} stays open`);
  }
  for (const path of ['/api/auth/sign-in', '/api/auth', '/api/world-id/verify', '/api/world-id']) assert.equal(suspensionGates('POST', path), false, `${path} stays exempt on the raw path`);
  for (const path of ['/%2561pi/x', '/apix/y', '/world/%61pi', '/a%2Fpi/x']) assert.equal(suspensionGates('POST', path), false, `${path} does not route to /api`);
  assert.equal(suspensionGates('POST', '/%61pi/auth/sign-in'), true, 'the exemption is raw-path only: this reaches vinext, so it is gated');
});

const call = async (method, path, raw, now, user = 'alice') => {
  const calls = [], lines = [];
  const info = console.info; console.info = line => lines.push(line);
  try {
    const res = await accountSuspensionGate(new Request(`https://fixture.invalid${path}`, { method }), raw, now, async request => { calls.push(request.method); return user; });
    return { res, calls, lines, body: res ? await res.json() : null };
  } finally { console.info = info; }
};

test('#1578 gate: suspended is 403 account_suspended with the UTC end, one log line, no body; not suspended, expired and not-yet-started pass', async () => {
  const raw = `alice@${T(1, 9)}..${T(1, 10)},bob@${T(5, 9)}..${T(5, 10)}`;
  const hit = await call('POST', '/api/citizen', raw, S(1, 9) + 30);
  assert.equal(hit.res.status, 403);
  assert.equal(hit.res.headers.get('Cache-Control'), 'private, no-store');
  assert.deepEqual(hit.body, { reason: 'account_suspended', error: 'This account is suspended until 2026-12-01T10:00:00Z.' });
  assert.equal(hit.lines.length, 1);
  assert.deepEqual(JSON.parse(hit.lines[0]), { event: 'account_suspension_refused', citizenId: 'alice', method: 'POST', path: '/api/citizen' });
  for (const method of ['PUT', 'PATCH', 'DELETE']) assert.equal((await call(method, '/api/square', raw, S(1, 9))).res.status, 403, method);
  assert.equal((await call('POST', '/api/citizen', raw, S(1, 9) - 1)).res, null, 'not yet started');
  assert.equal((await call('POST', '/api/citizen', raw, S(1, 10))).res, null, 'expired at exactly the end');
  const other = await call('POST', '/api/citizen', raw, S(1, 9) + 30, 'carol');
  assert.equal(other.res, null); assert.equal(other.lines.length, 0, 'an unlisted citizen is untouched and nothing is logged');
  assert.equal((await call('POST', '/api/citizen', raw, S(1, 9) + 30, null)).res, null, 'unauthenticated callers fall through to the route (its own 401)');
});

test('#1578 gate: encoded /api paths and a malformed escape are refused for a suspended id; /api/auth/sign-in and /api/world-id/verify are not gated; an account id is matched case-sensitively', async () => {
  const raw = `Alice-X@${T(1, 9)}..${T(1, 10)}`, now = S(1, 9) + 30;
  for (const path of ['/%61pi/x', '/a%70i/x', '/api/%zz', '/%zzapi']) {
    const out = await call('POST', path, raw, now, 'Alice-X');
    assert.equal(out.res.status, 403, path); assert.equal(out.body.reason, 'account_suspended'); assert.deepEqual(out.calls, ['POST']);
  }
  for (const path of ['/api/auth/sign-in', '/api/world-id/verify']) { const out = await call('POST', path, raw, now, 'Alice-X'); assert.equal(out.res, null, path); assert.deepEqual(out.calls, []); }
  assert.equal((await call('POST', '/api/citizen', raw, now, 'Alice-X')).res.status, 403, 'mixed-case id is matched exactly');
  for (const other of ['alice-x', 'ALICE-X']) assert.equal((await call('POST', '/api/citizen', raw, now, other)).res, null, `${other} is a different account`);
});

test('#1578 reads stay open: GET and HEAD are never refused, including GET /api/account/export, and need no auth call; auth paths are not gated', async () => {
  const raw = `alice@${T(1, 9)}..${T(1, 10)}`, now = S(1, 9) + 30;
  for (const [method, path] of [['GET', '/api/account/export'], ['GET', '/api/citizen'], ['HEAD', '/api/citizen'], ['GET', '/world'], ['POST', '/api/auth/sign-in/email'], ['POST', '/api/world-id/verify'], ['POST', '/not-api']]) {
    const out = await call(method, path, raw, now);
    assert.equal(out.res, null, `${method} ${path}`); assert.deepEqual(out.calls, [], 'no auth call'); assert.equal(out.lines.length, 0);
  }
});

test('#1578 empty or malformed var: no behavior change and no auth call', async t => {
  t.mock.method(console, 'warn', () => {});
  for (const raw of [undefined, null, '', ' , ', 'all', `alice@${T(1, 9)}`, `alice@${T(1, 9)}..${iso(S(1, 9) + ACCOUNT_SUSPENSION_MAX_SECONDS + 1)}`]) {
    const out = await call('POST', '/api/citizen', raw, S(1, 9) + 30);
    assert.equal(out.res, null, String(raw)); assert.equal(out.lines.length, 0);
    if (raw === undefined || raw === null || raw === '') assert.deepEqual(out.calls, [], `no auth call for ${String(raw)}`);
  }
  const refusal = accountSuspensionRefusal(parseAccountSuspension(`alice@${T(1, 9)}..${T(1, 10)}`), 'alice', S(1, 9), 'post', '/api/x', () => {});
  assert.equal(refusal.reason, 'account_suspended');
});

test('#1578 wiring: the gate runs in worker/entry.ts before vinext.fetch and after the auth branch; lib/auth.ts and production config are untouched', () => {
  const entry = readFileSync('worker/entry.ts', 'utf8');
  const gate = entry.indexOf('accountSuspensionGate(request'), vinext = entry.indexOf('return vinext.fetch'), betterAuth = entry.indexOf('isBetterAuthPath(url.pathname)');
  assert.ok(betterAuth > 0 && gate > betterAuth && vinext > gate, 'order: Better Auth branch, then the gate, then vinext'); // #469: the World ID branch was removed
  assert.match(entry, /HARIMU_ACCOUNT_SUSPENSION\?: string/);
  assert.match(entry, /accountSuspensionGate\(request, \(env as unknown as \{ HARIMU_ACCOUNT_SUSPENSION\?: string \}\)\.HARIMU_ACCOUNT_SUSPENSION, /, 'the property read is the var name (a typo would silently disable suspension)');
  assert.equal([...entry.matchAll(/HARIMU_ACCOUNT_SUSPENSION\w*/g)].every(m => m[0] === 'HARIMU_ACCOUNT_SUSPENSION'), true);
  assert.doesNotMatch(readFileSync('lib/auth.ts', 'utf8'), /suspen/i);
  const strip = text => JSON.parse(text.replace(/^\s*\/\/.*$/gm, ''));
  assert.equal(strip(readFileSync('wrangler.jsonc', 'utf8')).vars.HARIMU_ACCOUNT_SUSPENSION, '');
  assert.equal('HARIMU_ACCOUNT_SUSPENSION' in strip(readFileSync('wrangler.prod.jsonc', 'utf8')).vars, false, 'preview-only: production config does not carry it');
  assert.doesNotMatch(readFileSync('scripts/production-config.mjs', 'utf8'), /ACCOUNT_SUSPENSION/);
  assert.match(readFileSync('tests/wrangler-prod-501b.test.mjs', 'utf8'), /previewOnlyVars = \[[^\]]*'HARIMU_ACCOUNT_SUSPENSION'/);
});
