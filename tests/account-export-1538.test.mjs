/** #1538: GET /api/account/export downloads the signed-in player's own records as JSON. Flag HARIMU_ACCOUNT_EXPORT_ENABLED (GRAY 109, index 108).
 *  Own rows only, no peer names, report snapshots, ballots or staff data; a missing table is an empty section; one export per 10 minutes. SQLite + PGlite.
 *  #1553: the limit is durable (account_export_log, migration 0140), so its mutants and edge cases live in account-export-1553.test.mjs; this file keeps the 429 contract. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import ts from 'typescript';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';

const require = createRequire(import.meta.url);
const A = 'exp-alice-1538', B = 'exp-bob-1538';
const LEAK = ['Bobsecret-1538', 'bob-body-1538', 'bob-msg-', 'bob-note-1538', 'bob-ledger-', 'bob-econ-', 'bob-report-', 'bobiron-1538'];
const SECRET = /ballot|receipt|risk|review_queue|reviewQueue|kill_switch|killSwitch|clerk/i;
const quiet = fn => async t => { t.mock.method(console, 'warn', () => {}); t.mock.method(console, 'info', () => {}); await fn(t); };

test('#1538 mutations: own-user filter, auth, flag-off, rate limit, missing-table tolerance, sort and snapshot leak are each caught', () => {
  const lib = 'lib/account-export.ts', route = 'app/api/account/export/route.ts';
  const cases = [
    [lib, 'FROM square_messages WHERE user_id=?', 'FROM square_messages WHERE 1=1 OR user_id=?', 'only the caller'],
    [lib, 'FROM dm_chat_messages WHERE sender_id=?', 'FROM dm_chat_messages WHERE 1=1 OR sender_id=?', 'only the caller'],
    [lib, 'FROM moderation_reports WHERE reporter_id=?', 'FROM moderation_reports WHERE 1=1 OR reporter_id=?', 'only the caller'],
    [lib, 'FROM citizen_tessera_ledger WHERE clerk_user_id=?', 'FROM citizen_tessera_ledger WHERE 1=1 OR clerk_user_id=?', 'only the caller'],
    [lib, 'FROM citizen_economy_events WHERE clerk_user_id=?', 'FROM citizen_economy_events WHERE 1=1 OR clerk_user_id=?', 'only the caller'],
    [lib, 'SELECT id,target_kind,target_id,reason_id,note,created_at FROM', 'SELECT id,target_kind,target_id,reason_id,note,created_at,target_snapshot FROM', 'only the caller'],
    [route, "if(!userId)return Response.json({error:'Sign in required.'},{status:401,headers:noStore});", '', 'signed out is 401'],
    [route, 'if(!accountExportEnabled(env))return', 'if(false)return', 'flag off is 404'],
    ['app/api/citizen/route.ts', 'accountExportEnabled(env) ? { accountExport: true } : {}', '{ accountExport: true }', 'flag off is 404'],
    [lib, 'catch (error) { if (isMissingRelation(error)) return []; throw error; }', 'catch (error) { throw error; }', 'missing table is an empty section'],
    [lib, 'catch (error) { if (isMissingRelation(error)) return []; throw error; }', 'catch (error) { return []; }', 'missing table is an empty section'],
    [lib, 'timeOf(a) - timeOf(b) || ', '', 'only the caller'],
  ];
  process.env.HARIMU_MUTANT_BACKENDS = 'sqlite';
  const tree = mutantTree();
  try {
    for (const [file, find, replace, pattern] of cases) {
      const restore = tree.mutate(file, find, replace);
      try {
        const result = tree.run(['tests/account-export-1538.test.mjs'], pattern);
        assert.notEqual(result.status, 0, `mutant survived (${pattern}: ${find}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
  } finally { tree.close(); }
});

test('#1538 account menu: flag off is 404 and has no export link; on shows privacyExport label and help', async () => {
  const src = await readFile(new URL('../app/account-menu.tsx', import.meta.url), 'utf8');
  const js = ts.transpileModule(src, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
  const exports = {};
  new Function('exports', 'require', js)(exports, name => name === '@clerk/nextjs' ? { useClerk: () => ({}) } : name.endsWith('.css') ? {} : name.startsWith('@/lib/') ? require(`../lib/${name.slice(6)}.ts`) : require(name));
  const { renderToStaticMarkup } = require('react-dom/server'), React = require('react');
  const off = renderToStaticMarkup(React.createElement(exports.AccountMenu)), offProp = renderToStaticMarkup(React.createElement(exports.AccountMenu, { exportEnabled: false }));
  for (const html of [off, offProp]) { assert.doesNotMatch(html, /account\/export|Export my data/); }
  const on = renderToStaticMarkup(React.createElement(exports.AccountMenu, { exportEnabled: true }));
  assert.match(on, /<a href="\/api\/account\/export" download="">Export my data<\/a><span>Get a copy of the data Harimu keeps about you\.<\/span>/);
});

const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];
for (const backend of backends) {
  async function setup(t, flag = 'true') {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    r.setFixtureEnv('HARIMU_ACCOUNT_EXPORT_ENABLED', flag);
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
    return { r, get, lib, db: r.db };
  }
  async function seed(db, now) {
    const iso = new Date(now).toISOString(), run = (sql, ...a) => db.prepare(sql).bind(...a).run();
    for (const [u, name] of [[A, 'Alice-1538'], [B, LEAK[0]]]) await run("INSERT INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at) VALUES (?,'kindle',?,18,0,'Good standing',?,?)", u, name, iso, iso);
    // Ids sort opposite to time so the order proves "time, then id".
    await run("INSERT INTO citizen_economy_events (id,clerk_user_id,kind,item,quantity_delta,wallet_delta,occurred_at) VALUES ('a-econ-2',?,'buy','food',1,-100,100)", A);
    await run("INSERT INTO citizen_economy_events (id,clerk_user_id,kind,item,quantity_delta,wallet_delta,occurred_at) VALUES ('a-econ-1',?,'buy','food',2,-200,200)", A);
    await run("INSERT INTO citizen_economy_events (id,clerk_user_id,kind,item,quantity_delta,wallet_delta,occurred_at) VALUES ('bob-econ-1',?,'buy','food',1,-100,150)", B);
    await run("INSERT INTO citizen_economy_events (id,clerk_user_id,kind,item,quantity_delta,wallet_delta,occurred_at) VALUES ('bob-econ-2',?,'buy','bobiron-1538',5,-500,160)", B);
    await run("INSERT INTO citizen_tessera_ledger (id,clerk_user_id,delta_minor,reason,occurred_at) VALUES ('a-ledger-1',?,500,'starter-grant',50)", A);
    await run("INSERT INTO citizen_tessera_ledger (id,clerk_user_id,delta_minor,reason,occurred_at) VALUES ('bob-ledger-1',?,500,'starter-grant',60)", B);
    for (const [u, p] of [[A, 'a'], [B, 'bob']]) {
      const body = u === A ? 'alice-body-1538' : LEAK[1];
      await run('INSERT INTO square_messages (id,user_id,nation_id,body,posted_at) VALUES (?,?,?,?,?)', `${p}-msg-sq-b`, u, 'kindle', body, 300);
      await run('INSERT INTO square_messages (id,user_id,nation_id,body,posted_at) VALUES (?,?,?,?,?)', `${p}-msg-sq-a`, u, 'kindle', body, 300);
      await run('INSERT INTO city_chat_messages (id,user_id,nation_id,city_id,body,posted_at) VALUES (?,?,?,?,?,?)', `${p}-msg-city`, u, 'kindle', 'kindle-capital', body, 310);
      await run('INSERT INTO global_chat_messages (id,user_id,nation_id,body,posted_at) VALUES (?,?,?,?,?)', `${p}-msg-global`, u, 'kindle', body, 320);
      await run('INSERT INTO dm_chat_messages (id,conversation_id,sender_id,peer_id,body,posted_at) VALUES (?,?,?,?,?,?)', `${p}-msg-dm`, `${A}:${B}`, u, u === A ? B : A, body, 330);
      await run('INSERT INTO moderation_reports (id,request_id,reporter_id,target_kind,target_id,reason_id,note,created_at,target_snapshot) VALUES (?,?,?,?,?,?,?,?,?)',
        `${p}-report-1`, `${p}-req-1`, u, 'citizen-name', u === A ? B : A, 'hate-harassment', u === A ? 'alice-note-1538' : 'bob-note-1538', 400, u === A ? LEAK[0] : 'Alice-1538');
    }
  }

  test(`#1538 ${backend}: the export holds only the caller's rows, sorted by time then id, with no peer name, report snapshot or secret table`, quiet(async t => {
    const { r, get, lib, db } = await setup(t);
    await seed(db, r.now);
    const res = await get(A);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Content-Type'), 'application/json; charset=utf-8');
    assert.equal(res.headers.get('Content-Disposition'), `attachment; filename="harimu-export-${new Date(r.now).toISOString().slice(0, 10)}.json"`);
    assert.equal(res.headers.get('Cache-Control'), 'private, no-store');
    const { version, exportedAt, sections: s } = res.data;
    assert.equal(version, 1); assert.equal(exportedAt, new Date(r.now).toISOString());
    assert.deepEqual(Object.keys(s), ['citizen', 'balances', 'economyEvents', 'tesseraLedger', 'messages', 'reports']);
    assert.deepEqual(s.citizen, { nation_id: 'kindle', display_name: 'Alice-1538', nation_changes: 0, created_at: new Date(r.now).toISOString(), last_active_at: null });
    assert.deepEqual(s.economyEvents.map(e => e.id), ['a-econ-2', 'a-econ-1']);
    assert.deepEqual(s.economyEvents[0], { id: 'a-econ-2', kind: 'buy', item: 'food', quantity_delta: 1, wallet_delta: -100, occurred_at: 100 });
    assert.deepEqual(s.tesseraLedger, [{ id: 'a-ledger-1', delta_minor: 500, reason: 'starter-grant', occurred_at: 50 }]);
    assert.equal(s.balances.tesseraMinor, 500);
    // #1553 (QA1 on #1552): wallet and inventory content, not just their shape. Alice bought food 1 + 2 for 100 + 200.
    assert.deepEqual(s.balances, { walletMinor: -300, tesseraMinor: 500, inventory: [{ item: 'food', quantity: 3 }] });
    assert.equal(res.data.rowLimit, 5000); assert.deepEqual(res.data.truncated, []);
    assert.deepEqual(s.messages.square.map(m => m.id), ['a-msg-sq-a', 'a-msg-sq-b']);
    assert.deepEqual(s.messages.city.map(m => m.id), ['a-msg-city']);
    assert.deepEqual(s.messages.global.map(m => m.id), ['a-msg-global']);
    assert.deepEqual(s.messages.dm, [{ id: 'a-msg-dm', conversation_id: `${A}:${B}`, peer_id: B, body: 'alice-body-1538', posted_at: 330, deleted: 0 }]);
    assert.deepEqual(s.reports, [{ id: 'a-report-1', target_kind: 'citizen-name', target_id: B, reason_id: 'hate-harassment', note: 'alice-note-1538', created_at: 400 }]);
    for (const leak of LEAK) assert.equal(res.text.includes(leak), false, `only the caller's rows: ${leak}`);
    const keys = JSON.stringify(s, (k, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).map(x => [x, typeof v[x] === 'object' ? v[x] : 0])) : v);
    assert.doesNotMatch(keys, SECRET, 'no ballot, receipt, risk, review-queue or Clerk data');
    for (const sql of Object.values(lib.accountExportSql)) assert.doesNotMatch(sql.match(/FROM (\w+)/)[1], /ballot|receipt|risk|review_queue|kill_switch|auth_/);
    assert.deepEqual(await lib.readAccountExport(db, A, r.now), await lib.readAccountExport(db, A, r.now), 'deterministic for the same data');
    const bob = await get(B);
    assert.equal(bob.status, 200);
    assert.deepEqual(bob.data.sections.messages.dm.map(m => m.id), ['bob-msg-dm']);
    assert.deepEqual(bob.data.sections.balances, { walletMinor: -600, tesseraMinor: 500, inventory: [{ item: 'bobiron-1538', quantity: 5 }, { item: 'food', quantity: 1 }] }, "Bob's own wallet and inventory, none of Alice's");
    assert.equal(bob.text.includes('alice-body-1538') || bob.text.includes('alice-note-1538') || bob.text.includes('Alice-1538'), false, 'only the caller sees their rows');
    assert.equal(res.text.includes('bobiron') || res.text.includes('"walletMinor": -600'), false, "Alice's export has no Bob inventory or wallet");
  }));

  test(`#1538 ${backend}: signed in with no citizen is 200 with empty sections; signed out is 401`, quiet(async t => {
    const { get } = await setup(t);
    const none = await get('exp-nobody-1538');
    assert.equal(none.status, 200);
    assert.deepEqual(none.data.sections, { citizen: null, balances: { walletMinor: null, tesseraMinor: 0, inventory: [] }, economyEvents: [], tesseraLedger: [], messages: { square: [], city: [], global: [], dm: [] }, reports: [] });
    const out = await get(null);
    assert.equal(out.status, 401, 'signed out is 401');
  }));

  test(`#1538 ${backend}: flag off is 404 before auth or any read, and /api/citizen flags has no accountExport`, quiet(async t => {
    const { r, get, db } = await setup(t, 'false');
    const prepare = db.prepare.bind(db); let touched = 0; db.prepare = (...a) => { touched++; return prepare(...a); };
    for (const user of [A, null]) assert.equal((await get(user)).status, 404, 'flag off is 404');
    assert.equal(touched, 0, 'flag off is 404 with no database access');
    db.prepare = prepare;
    const off = await r.call('citizen', 'alice');
    assert.equal(off.status, 200);
    assert.equal('accountExport' in (off.data.flags ?? {}), false, 'flag off is 404 and the citizen flags have no accountExport');
    r.setFixtureEnv('HARIMU_ACCOUNT_EXPORT_ENABLED', 'true');
    assert.equal((await r.call('citizen', 'alice')).data.flags.accountExport, true);
  }));

  test(`#1538 ${backend}: a second export within 10 minutes is 429 with Retry-After; exactly 10 minutes later is allowed`, quiet(async t => {
    const { r, get } = await setup(t);
    const start = r.now;
    assert.equal((await get(A)).status, 200);
    r.setNow(start + 60_000);
    const again = await get(A);
    assert.equal(again.status, 429, 'second export within 10 minutes is 429');
    assert.equal(again.headers.get('Retry-After'), '540');
    assert.equal(again.data.reason, 'rate_limited');
    assert.equal((await get(B)).status, 200, 'another player is not limited');
    r.setNow(start + 10 * 60_000 - 1);
    const edge = await get(A);
    assert.equal(edge.status, 429, 'second export within 10 minutes is 429 one millisecond before the window ends');
    assert.equal(edge.headers.get('Retry-After'), '1');
    r.setNow(start + 10 * 60_000);
    assert.equal((await get(A)).status, 200, 'second export within 10 minutes is 429 but exactly 10 minutes later is allowed');
  }));

  test(`#1538 ${backend}: a missing table is an empty section; any other error still fails`, quiet(async t => {
    const { r, get, lib, db } = await setup(t);
    await seed(db, r.now);
    if (backend === 'sqlite') {
      await db.prepare('DROP TABLE dm_chat_messages').run();
      const res = await get(A);
      assert.equal(res.status, 200, 'a missing table is an empty section');
      assert.deepEqual(res.data.sections.messages.dm, []);
      assert.deepEqual(res.data.sections.messages.square.map(m => m.id), ['a-msg-sq-a', 'a-msg-sq-b']);
    }
    const failing = error => ({ prepare() { return { bind() { return this; }, all: async () => { throw error; }, first: async () => { throw error; } }; } });
    for (const error of [Object.assign(new Error('no such table: citizens'), { code: 'SQLITE_ERROR' }), Object.assign(new Error('relation "citizens" does not exist'), { code: '42P01' })]) {
      const body = await lib.readAccountExport(failing(error), A, r.now);
      assert.deepEqual(body.sections.reports, [], 'a missing table is an empty section');
      assert.equal(body.sections.citizen, null);
    }
    await assert.rejects(lib.readAccountExport(failing(new Error('disk I/O error')), A, r.now), /disk I\/O/, 'a missing table is an empty section, but any other error still fails');
  }));
}
