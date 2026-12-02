/** #1553: the export's one-per-10-minutes limit is durable. account_export_log (migration 0140, one row per user, unix seconds) is claimed by one conditional
 *  upsert, so a fresh isolate, a second Worker or a parallel request still gets 429 inside the window. Runs under HARIMU_ACCOUNT_EXPORT_ENABLED (GRAY 109, index 108);
 *  no new flag. A missing table (0140 not applied) falls back to the in-isolate limiter and tolerates only a missing relation. Also the row cap (QA1 on #1552):
 *  5000 newest rows per list section, `truncated` names what was cut. SQLite + PGlite. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { FLAG_PACKS } from '../lib/flag-pack.mjs';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';

const A = 'lim-alice-1553', B = 'lim-bob-1553', FLAG = 'HARIMU_ACCOUNT_EXPORT_ENABLED', WINDOW = 600_000;
const quiet = fn => async t => { t.mock.method(console, 'warn', () => {}); t.mock.method(console, 'info', () => {}); await fn(t); };

test('#1553 migration: 0140 is additive, identical for D1 and Postgres, matches the bootstrap; no new flag', () => {
  const d1 = readFileSync('drizzle/0140_account_export_log.sql', 'utf8');
  assert.equal(readFileSync('db/postgres/0140_account_export_log.sql', 'utf8'), d1);
  assert.doesNotMatch(d1.replace(/^--.*$/gm, ''), /\b(DROP|DELETE|UPDATE|ALTER|INSERT)\b/i);
  const bootstrap = readFileSync('lib/account-export.ts', 'utf8').match(/accountExportLogSchema = '(CREATE TABLE IF NOT EXISTS account_export_log[^']*)'/)?.[1];
  assert.ok(bootstrap && d1.includes(`${bootstrap};`), 'migration and bootstrap hold the same CREATE TABLE');
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf(FLAG), 108, 'the export flag keeps dense index 108 (GRAY 109); this change adds no flag');
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.length, 109);
  assert.match(readFileSync('lib/account-export.ts', 'utf8'), /accountExportRowLimit = 5000/);
});

const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];
for (const backend of backends) {
  async function setup(t, flag = 'true') {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    r.setFixtureEnv(FLAG, flag);
    const route = await r.importModule('app/api/account/export/route.ts');
    const { identify } = await r.importModule('lib/auth.ts');
    const lib = await r.importModule('lib/account-export.ts');
    const get = async user => {
      const request = new Request('https://fixture.invalid/api/account/export');
      if (user) identify(request, user);
      const res = await route.GET(request);
      const text = await res.text();
      return { status: res.status, headers: res.headers, text, data: JSON.parse(text) };
    };
    const row = async user => (await r.db.prepare('SELECT last_export_at FROM account_export_log WHERE clerk_user_id=?').bind(user).first())?.last_export_at;
    /** Every statement naming the log table hits a real missing-relation error (migration 0140 not applied). */
    const withoutTable = fn => async () => {
      const prepare = r.db.prepare.bind(r.db); r.db.prepare = sql => prepare(sql.replace(/\baccount_export_log\b/g, 'account_export_log_missing_1553'));
      try { return await fn(); } finally { r.db.prepare = prepare; }
    };
    /** Statements whose SQL matches `pattern` fail with `error`. */
    const failing = async (pattern, error, fn) => {
      const prepare = r.db.prepare.bind(r.db); r.db.prepare = sql => { if (pattern.test(sql)) throw error; return prepare(sql); };
      try { return await fn(); } finally { r.db.prepare = prepare; }
    };
    return { r, get, lib, db: r.db, row, withoutTable, failing };
  }

  test(`#1553 ${backend}: durable 429 across isolates; exactly 10 minutes later is allowed`, quiet(async t => {
    const { r, get, lib, row } = await setup(t);
    const start = r.now, startS = start / 1000;
    assert.equal((await get(A)).status, 200);
    assert.equal(Number(await row(A)), startS, 'the claim is one row holding unix seconds');
    lib.releaseAccountExportSlot(A); // a fresh isolate: the in-memory limiter knows nothing
    r.setNow(start + 60_000);
    const again = await get(A);
    assert.equal(again.status, 429, 'second export within 10 minutes is 429 even in a fresh isolate');
    assert.equal(again.headers.get('Retry-After'), '540');
    assert.equal(again.data.reason, 'rate_limited');
    assert.equal(Number(await row(A)), startS, 'a refused request does not move the window');
    assert.equal((await get(B)).status, 200, 'another player is not limited');
    r.setNow(start + WINDOW - 1);
    lib.releaseAccountExportSlot(A);
    const edge = await get(A);
    assert.equal(edge.status, 429, 'one second short of the window is still 429');
    assert.equal(edge.headers.get('Retry-After'), '1');
    r.setNow(start + WINDOW);
    lib.releaseAccountExportSlot(A);
    assert.equal((await get(A)).status, 200, 'exactly 10 minutes later is allowed');
    assert.equal(Number(await row(A)), startS + 600, 'and the row moves to the new export');
    assert.equal((await get(A)).status, 429, 'the new window limits again');
    assert.equal((await get('lim-nobody-1553')).status, 200, 'a player with no citizen is limited too');
    assert.equal((await get('lim-nobody-1553')).status, 429);
  }));

  test(`#1553 ${backend}: atomic claim, parallel requests for one player produce exactly one export`, quiet(async t => {
    const { r, get, lib, db, row } = await setup(t);
    const claims = await Promise.all(Array.from({ length: 8 }, () => lib.claimAccountExport(db, A, r.now)));
    assert.equal(claims.filter(c => c.wait === 0).length, 1, 'exactly one claim wins');
    assert.ok(claims.filter(c => c.wait > 0).every(c => c.wait === 600), 'the rest wait the full window');
    assert.equal(Number((await db.prepare('SELECT COUNT(*) AS n FROM account_export_log WHERE clerk_user_id=?').bind(A).first()).n), 1, 'one row per user');
    r.setNow(r.now + WINDOW);
    const exports = await Promise.all(Array.from({ length: 6 }, () => get(A)));
    assert.deepEqual(exports.map(e => e.status).sort(), [200, 429, 429, 429, 429, 429], 'parallel requests: one 200, the rest 429');
    assert.equal(Number(await row(A)), r.now / 1000);
  }));

  test(`#1553 ${backend}: give-back after a failed export; never undoes a later claim`, quiet(async t => {
    const { r, get, lib, db, row, failing } = await setup(t);
    await assert.rejects(failing(/FROM citizens WHERE/, new Error('disk I/O error'), () => get(A)), /disk I\/O/, 'a failed export surfaces');
    assert.equal((await get(A)).status, 200, 'a failed export does not lock the player out for 10 minutes');
    r.setNow(r.now + WINDOW);
    const first = await lib.claimAccountExport(db, A, r.now);
    assert.equal(first.wait, 0);
    const later = r.now + WINDOW;
    const second = await lib.claimAccountExport(db, A, later);
    assert.equal(second.wait, 0, 'a later window claims');
    await lib.releaseAccountExport(db, A, first); // the older claim gives back late
    assert.equal(Number(await row(A)), later / 1000, 'the give-back leaves the later claim alone');
    await lib.releaseAccountExport(db, A, second);
    assert.equal((await lib.claimAccountExport(db, A, later)).wait, 0, 'the claim that failed is given back');
  }));

  test(`#1553 ${backend}: missing-table tolerance, 0140 not applied falls back to the in-isolate limit; any other error surfaces`, quiet(async t => {
    const { r, get, lib, db, row, withoutTable, failing } = await setup(t);
    await withoutTable(async () => {
      assert.equal((await get(A)).status, 200, 'a missing table does not block the export');
      const again = await get(A);
      assert.equal(again.status, 429, 'the in-isolate limit still applies');
      assert.equal(again.headers.get('Retry-After'), '600');
      lib.releaseAccountExportSlot(A);
      assert.equal((await get(A)).status, 200, 'the fallback is the in-memory map, not the table');
      assert.equal((await get(B)).status, 200, 'another player is not limited');
      const start = r.now;
      r.setNow(start + WINDOW - 1);
      assert.equal((await get(A)).status, 429, 'the fallback still limits one millisecond before the window ends');
      r.setNow(start + WINDOW);
      assert.equal((await get(A)).status, 200, 'the fallback window ends after 10 minutes');
    })();
    assert.equal(await row(A), undefined, 'nothing was written to the (renamed) table');
    for (const pattern of [/SELECT 1 AS ok FROM account_export_log/, /INSERT INTO account_export_log/, /SELECT last_export_at FROM account_export_log/]) {
      await assert.rejects(failing(pattern, new Error('disk I/O error'), async () => { await lib.claimAccountExport(db, A, r.now + 10 * WINDOW); await lib.claimAccountExport(db, A, r.now + 10 * WINDOW); }), /disk I\/O/, `${pattern}: another error is not tolerated`);
    }
    for (const error of [Object.assign(new Error('no such table: account_export_log'), { code: 'SQLITE_ERROR' }), Object.assign(new Error('relation "account_export_log" does not exist'), { code: '42P01' })]) {
      assert.equal(await lib.accountExportLogReady({ prepare() { return { first: async () => { throw error; } }; } }), false, 'only a missing relation reads as not ready');
    }
    await assert.rejects(lib.accountExportLogReady({ prepare() { return { first: async () => { throw new Error('connection reset'); } }; } }), /connection reset/);
  }));

  test(`#1553 ${backend}: flag off is 404 with no database access and no claim row`, quiet(async t => {
    const { get, db, r } = await setup(t, 'false');
    const prepare = db.prepare.bind(db); let touched = 0; db.prepare = (...a) => { touched++; return prepare(...a); };
    for (const user of [A, null]) assert.equal((await get(user)).status, 404, 'flag off is 404');
    db.prepare = prepare;
    assert.equal(touched, 0, 'flag off is 404 before any database access');
    assert.equal(Number((await db.prepare('SELECT COUNT(*) AS n FROM account_export_log').first()).n), 0);
    r.setFixtureEnv(FLAG, 'true');
    assert.equal((await get(null)).status, 401, 'flag on and signed out is 401, and writes nothing');
    assert.equal(Number((await db.prepare('SELECT COUNT(*) AS n FROM account_export_log').first()).n), 0);
  }));

  test(`#1553 ${backend}: row cap, the newest 5000 rows per section, truncated names what was cut`, quiet(async t => {
    const { r, get, lib, db } = await setup(t);
    const { accountExportRowLimit: cap, accountExportSql: sql } = lib;
    assert.equal(cap, 5000);
    for (const [key, text] of Object.entries(sql)) if (!['citizen', 'wallet'].includes(key)) assert.match(text, new RegExp(`ORDER BY .*LIMIT ${cap + 1}$`), `${key} is ordered and limited`);
    for (const key of ['economyEvents', 'tesseraLedger', 'square', 'city', 'global', 'dm', 'reports']) assert.match(sql[key], /ORDER BY \w+ DESC, id DESC/, `${key} keeps the newest rows`);
    // Pure builder: exactly the cap is not a cut, one more is.
    const rows = n => Array.from({ length: n }, (_, i) => ({ id: `e-${String(i).padStart(5, '0')}`, kind: 'buy', item: 'food', quantity_delta: 1, wallet_delta: -1, occurred_at: i }));
    const empty = { citizen: [], wallet: [], inventory: [], economyEvents: [], tesseraLedger: [], square: [], city: [], global: [], dm: [], reports: [], tesseraMinor: 0 };
    const exact = lib.buildAccountExport({ ...empty, economyEvents: rows(cap) }, r.now);
    assert.deepEqual(exact.truncated, []); assert.equal(exact.sections.economyEvents.length, cap); assert.equal(exact.rowLimit, cap);
    const over = lib.buildAccountExport({ ...empty, economyEvents: rows(cap + 1).reverse(), dm: rows(cap + 7).map(m => ({ ...m, posted_at: m.occurred_at })), inventory: Array.from({ length: cap + 1 }, (_, i) => ({ item: `i-${String(i).padStart(5, '0')}`, quantity: 1 })) }, r.now);
    assert.deepEqual(over.truncated, ['balances.inventory', 'economyEvents', 'messages.dm']);
    assert.equal(over.sections.economyEvents.length, cap); assert.equal(over.sections.economyEvents[0].id, 'e-00001', 'the oldest row is the one dropped');
    assert.equal(over.sections.messages.dm[0].id, 'e-00007'); assert.equal(over.sections.messages.dm.at(-1).id, `e-${String(cap + 6).padStart(5, '0')}`);
    assert.equal(over.sections.balances.inventory.length, cap); assert.equal(over.sections.balances.inventory[0].item, 'i-00000');
    // Database: 5002 messages for Alice, plus one for Bob that must stay out.
    const iso = new Date(r.now).toISOString();
    for (const [u, name] of [[A, 'Alice-1553'], [B, 'Bob-1553']]) await db.prepare("INSERT INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at) VALUES (?,'kindle',?,18,0,'Good standing',?,?)").bind(u, name, iso, iso).run();
    await db.prepare(`INSERT INTO square_messages (id,user_id,nation_id,body,posted_at) WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<5002) SELECT 'big-'||i, '${A}', 'kindle', 'x', i FROM n`).run();
    await db.prepare("INSERT INTO square_messages (id,user_id,nation_id,body,posted_at) VALUES ('other-1',?,'kindle','y',9999999)").bind(B).run();
    const res = await get(A);
    assert.equal(res.status, 200);
    assert.deepEqual(res.data.truncated, ['messages.square']);
    const ids = res.data.sections.messages.square.map(m => m.id);
    assert.equal(ids.length, cap);
    assert.equal(ids.includes('big-1') || ids.includes('big-2') || ids.includes('other-1'), false, 'the two oldest are dropped and Bob has none');
    assert.equal(ids.at(-1), 'big-5002', 'the newest is kept'); assert.equal(ids[0], 'big-3');
  }));
}

test('#1553 mutants: every guard on the claim, the fallback and the size cap is caught by a test', () => {
  const lib = 'lib/account-export.ts', route = 'app/api/account/export/route.ts';
  const cases = [
    [lib, 'WHERE account_export_log.last_export_at<=?', 'WHERE 1=1', 'durable 429'],
    [lib, 'WHERE account_export_log.last_export_at<=?', 'WHERE account_export_log.last_export_at<?', 'durable 429'],
    [lib, 'if (saved.meta.changes) return', 'if (true) return', 'durable 429'],
    [lib, 'last + accountExportWindowSeconds - at', 'last - at', 'durable 429'],
    [lib, 'bind(userId, at, at - accountExportWindowSeconds)', 'bind(userId, at, at)', 'durable 429'],
    [lib, 'if (!await accountExportLogReady(db)) return', 'if (false) return', 'missing-table'],
    [lib, 'if (isMissingRelation(error)) return false; throw error;', 'throw error;', 'missing-table'],
    [lib, 'if (isMissingRelation(error)) return false; throw error;', 'return false;', 'missing-table'],
    [lib, 'wait: takeAccountExportSlot(userId, nowMs), durable: false', 'wait: 0, durable: false', 'missing-table'],
    [lib, 'if (last !== undefined && nowMs - last < accountExportWindowMs)', 'if (false)', 'missing-table'],
    [lib, 'nowMs - last < accountExportWindowMs', 'nowMs - last < accountExportWindowMs - 1', 'missing-table'],
    [lib, 'const saved = await db.prepare(accountExportClaimSql).bind(userId, at, at - accountExportWindowSeconds).run();\n  if (saved.meta.changes) return { wait: 0, durable: true, at };',
      'const seen = await db.prepare(accountExportClaimedSql).bind(userId).first<{ last_export_at: unknown }>();\n  if (!seen || Number(seen.last_export_at) <= at - accountExportWindowSeconds) { await db.prepare(accountExportClaimSql).bind(userId, at, at - accountExportWindowSeconds).run(); return { wait: 0, durable: true, at }; }', 'atomic claim'],
    [lib, 'WHERE clerk_user_id=? AND last_export_at=?', 'WHERE clerk_user_id=?', 'give-back'],
    [lib, 'bind(claim.at - accountExportWindowSeconds, userId, claim.at)', 'bind(claim.at, userId, claim.at)', 'give-back'],
    [route, 'await releaseAccountExport(db,userId,claim).catch(()=>{});', '', 'give-back'],
    [lib, 'all.slice(-accountExportRowLimit)', 'all.slice(0, accountExportRowLimit)', 'row cap'],
    [lib, 'cut: all.length > accountExportRowLimit', 'cut: all.length > accountExportRowLimit + 1', 'row cap'],
    [lib, 'const cap = accountExportRowLimit + 1;', 'const cap = accountExportRowLimit + 2;', 'row cap'],
    [lib, 'FROM square_messages WHERE user_id=? ORDER BY posted_at DESC, id DESC', 'FROM square_messages WHERE user_id=? ORDER BY posted_at, id', 'row cap'],
  ];
  process.env.HARIMU_MUTANT_BACKENDS = 'sqlite';
  const tree = mutantTree();
  try {
    for (const [file, find, replace, pattern] of cases) {
      const restore = tree.mutate(file, find, replace);
      try {
        const result = tree.run(['tests/account-export-1553.test.mjs'], pattern);
        assert.notEqual(result.status, 0, `mutant survived (${pattern}: ${find}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
  } finally { tree.close(); }
});
