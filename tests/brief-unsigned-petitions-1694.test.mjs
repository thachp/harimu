/** #1694 (`QA1` nits on #1686, ARC ruling 7583530123): the Kindle Morning brief's petition list comes from its own read-only snapshot field `briefPetitions`,
 *  set only for a Kindle citizen while HARIMU_KINDLE_BRIEF_NOTIFICATIONS_ENABLED (GRAY 125) is on. One SQL query: collecting, not signed by this citizen, newest first, LIMIT 3.
 *  The shared petitions read (newest 50, panel and /api/petitions) is unchanged. Flag off: queries and snapshot JSON are byte-identical.
 *  Pins by indexOf. Mutants run in mutantTree() copies only. The baseline accepts Node 22's "# pass N" and Node 24's "ℹ pass N" (the #1659 fix). */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { briefNotifications, readBriefPetitions } from '../lib/morning-brief-notifications.ts';
import { briefSectionsFor, morningBriefSections, morningBriefSources } from '../lib/morning-brief.ts';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';
import { createRequire } from 'node:module';
import ts from 'typescript';

const FLAG = 'HARIMU_KINDLE_BRIEF_NOTIFICATIONS_ENABLED';
const NOW = 1_796_000_000; // seconds
const HOUR = 3600;
const WEEK = 604800;
const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

/** created hours ago; state: collecting | signed | reached | responded | expired */
async function seedPetitions(r, list) {
  for (const p of list) {
    const created = NOW - p.hoursAgo * HOUR;
    const expired = p.state === 'expired';
    const at = expired ? created - 2 * WEEK : created;
    await r.db.prepare('INSERT INTO civic_petitions (id,creator_id,nation_id,title,demand,created_at,expires_at,weekly_humans,threshold,reached_at,response_text,response_at) VALUES (?,?,?,?,?,?,?,1,1,?,?,?)')
      .bind(p.id, 'maker', 'kindle', `Title ${p.id}`, 'Demand', at, at + WEEK, p.state === 'reached' || p.state === 'responded' ? at + 10 : null, p.state === 'responded' ? 'Answered' : null, p.state === 'responded' ? at + 20 : null).run();
    if (p.state === 'signed') await r.db.prepare("INSERT INTO civic_petition_signatures (petition_id,clerk_user_id,request_id,kind,signed_at,policy) VALUES (?,? ,?,'sign',?,'tier1-human-v1')").bind(p.id, 'alice', `sig-${p.id}`, at + 5).run();
  }
}
async function runtime(t, backend) {
  const r = await localRuntime({ backend });
  t.after(() => r.close());
  r.setNow(NOW * 1000);
  await r.db.prepare("INSERT INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at) VALUES ('maker','kindle','Maker',18,0,'Good standing','2026-10-14T00:00:00Z','2026-10-14T00:00:00Z')").run();
  return r;
}
async function snapshot(r, nation) {
  await r.db.prepare('UPDATE citizens SET nation_id=? WHERE clerk_user_id=?').bind(nation, 'alice').run();
  const prepare = r.db.prepare.bind(r.db);
  const seen = [];
  r.db.prepare = (q) => { seen.push(q); return prepare(q); };
  try {
    const res = await r.call('citizen', 'alice');
    assert.equal(res.status, 200, res.data?.error);
    return { data: res.data, seen, json: JSON.stringify(res.data) };
  } finally { r.db.prepare = prepare; }
}
const briefQueries = (seen) => seen.filter((q) => q.indexOf('NOT EXISTS (SELECT 1 FROM civic_petition_signatures') !== -1 && q.indexOf('LIMIT ?') !== -1);

for (const backend of backends) {
  test(`flag off: the citizen snapshot JSON and its queries are byte-identical, and briefPetitions is absent (${backend})`, async (t) => {
    const r = await runtime(t, backend);
    await seedPetitions(r, [{ id: 'p1', hoursAgo: 1, state: 'collecting' }]);
    const unset = await snapshot(r, 'kindle');
    r.setFixtureEnv(FLAG, 'false');
    const off = await snapshot(r, 'kindle');
    assert.equal('briefPetitions' in off.data, false);
    assert.equal('briefPetitions' in unset.data, false);
    assert.equal(off.json, unset.json, 'flag unset and false: identical JSON');
    assert.deepEqual(off.seen, unset.seen, 'flag unset and false: identical queries in the same order');
    assert.equal(briefQueries(off.seen).length, 0, 'no brief query while off');
  });

  test(`flag on: exactly one extra query, and the newest 3 unsigned collecting petitions even behind 55 newer signed ones (${backend})`, async (t) => {
    const r = await runtime(t, backend);
    const newer = Array.from({ length: 55 }, (_, i) => ({ id: `signed-${String(i).padStart(2, '0')}`, hoursAgo: i + 1, state: 'signed' }));
    await seedPetitions(r, [...newer, { id: 'u1', hoursAgo: 60, state: 'collecting' }, { id: 'u2', hoursAgo: 61, state: 'collecting' }, { id: 'u3', hoursAgo: 62, state: 'collecting' }, { id: 'u4', hoursAgo: 63, state: 'collecting' }]);
    r.setFixtureEnv(FLAG, 'false');
    const off = await snapshot(r, 'kindle');
    assert.equal(off.data.collectivePetitions.petitions.length, 50, 'fixture: the shared list is capped at the newest 50, all signed');
    assert.deepEqual(briefNotifications({ nationId: 'kindle', petitions: off.data.collectivePetitions, election: null }).petitions, [], 'the old path finds none');
    r.setFixtureEnv(FLAG, 'true');
    const on = await snapshot(r, 'kindle');
    assert.equal(on.seen.length, off.seen.length + 1, 'exactly one extra query');
    assert.equal(briefQueries(on.seen).length, 1);
    assert.deepEqual(on.data.briefPetitions.map((p) => p.id), ['u1', 'u2', 'u3'], 'newest 3 unsigned collecting');
    assert.equal(JSON.stringify(on.data.collectivePetitions), JSON.stringify(off.data.collectivePetitions), 'the shared petitions list is unchanged');
    const rest = { ...on.data }; delete rest.briefPetitions; delete rest.flags;
    const offRest = { ...off.data }; delete offRest.flags;
    assert.equal(JSON.stringify(rest), JSON.stringify(offRest), 'nothing else in the snapshot changes');
    assert.equal(on.data.flags.briefNotifications, true);
  });

  test(`only collecting and unsigned-by-this-citizen petitions count: reached, responded, expired and signed are left out (${backend})`, async (t) => {
    const r = await runtime(t, backend);
    await seedPetitions(r, [
      { id: 'c1', hoursAgo: 1, state: 'collecting' }, { id: 'sg', hoursAgo: 2, state: 'signed' }, { id: 'rc', hoursAgo: 3, state: 'reached' },
      { id: 'rs', hoursAgo: 4, state: 'responded' }, { id: 'ex', hoursAgo: 5, state: 'expired' }, { id: 'c2', hoursAgo: 6, state: 'collecting' },
    ]);
    // Another citizen's signature does not hide a petition from alice.
    await r.db.prepare("INSERT INTO civic_petition_signatures (petition_id,clerk_user_id,request_id,kind,signed_at,policy) VALUES ('c2','maker','sig-other','sign',?,'tier1-human-v1')").bind(NOW - 5 * HOUR).run();
    r.setFixtureEnv(FLAG, 'true');
    const on = await snapshot(r, 'kindle');
    assert.deepEqual(on.data.briefPetitions.map((p) => p.id), ['c1', 'c2']);
  });

  test(`Korund and Aurelle citizens: no briefPetitions and the same queries with the flag on (${backend})`, async (t) => {
    const r = await runtime(t, backend);
    for (const nation of ['korund', 'aurelle']) {
      r.setFixtureEnv(FLAG, 'false');
      const off = await snapshot(r, nation);
      r.setFixtureEnv(FLAG, 'true');
      const on = await snapshot(r, nation);
      assert.equal('briefPetitions' in on.data, false, nation);
      assert.equal(on.json, off.json, `${nation} snapshot byte-identical`);
      assert.deepEqual(on.seen, off.seen, `${nation} queries identical`);
    }
  });

  test(`the SQL "collecting" condition agrees with the in-code status derivation for every state (${backend})`, async (t) => {
    const r = await runtime(t, backend);
    const states = ['collecting', 'signed', 'reached', 'responded', 'expired'];
    await seedPetitions(r, states.map((state, i) => ({ id: `s-${state}`, hoursAgo: i + 1, state })));
    const shared = (await r.call('petitions', 'alice'));
    assert.equal(shared.status, 200);
    const bySql = new Set((await readBriefPetitions(r.db, 'alice', NOW)).map((p) => p.id));
    // Also include the boundary: expires exactly now is expired in code (now >= expires_at).
    const edge = NOW - WEEK; // created a week ago, so expires_at === NOW
    await r.db.prepare('INSERT INTO civic_petitions (id,creator_id,nation_id,title,demand,created_at,expires_at,weekly_humans,threshold) VALUES (?,?,?,?,?,?,?,1,1)').bind('edge', 'maker', 'kindle', 'Title edge', 'Demand', edge, NOW).run();
    const edgeSql = new Set((await readBriefPetitions(r.db, 'alice', NOW)).map((p) => p.id));
    assert.equal(edgeSql.has('edge'), false, 'expires_at === now is expired (code: now >= expires_at), so the SQL must use >');
    for (const p of shared.data.petitions) {
      const codeCollecting = p.status === 'collecting' && !p.signed;
      assert.equal(bySql.has(p.id), codeCollecting, `${p.id} (${p.status}, signed ${p.signed})`);
    }
    assert.equal(shared.data.petitions.length, 5);
  });
}

test('brief: the snapshot list is used as is, capped at 3, and falls back to the shared list when absent', () => {
  const shared = { petitions: [{ id: 'old', title: 'Old', status: 'collecting', signed: false, createdAt: 1 }] };
  const picked = briefNotifications({ nationId: 'kindle', petitions: shared, briefPetitions: [{ id: 'n1', title: 'N1' }, { id: 'n2', title: 'N2' }, { id: 'n3', title: 'N3' }, { id: 'n4', title: 'N4' }], election: null });
  assert.deepEqual(picked.petitions.map((p) => p.id), ['n1', 'n2', 'n3']);
  assert.deepEqual(briefNotifications({ nationId: 'kindle', petitions: shared, briefPetitions: [], election: null }).petitions, [], 'an empty snapshot list is not replaced by the shared one');
  assert.deepEqual(briefNotifications({ nationId: 'kindle', petitions: shared, briefPetitions: null, election: null }).petitions.map((p) => p.id), ['old'], 'null: the #1681 path');
  for (const nationId of ['korund', 'aurelle']) assert.deepEqual(briefNotifications({ nationId, petitions: shared, briefPetitions: [{ id: 'n1', title: 'N1' }], election: null }).petitions, [], nationId);
});

/** #1698 (ARC A3): the parenthesis-matching cut of the page's brief expression is gone. The page's one brief call site is the exported helper briefSectionsFor(),
 *  which the rendered test below imports and calls directly. A source pin only checks that the page calls it once, with the snapshot's briefPetitions. */
test('page keeps the snapshot field: hydrate stores briefPetitions and the brief input reads it', () => {
  const page = read('app/page.tsx');
  assert.notEqual(page.indexOf("if ('briefPetitions' in snapshot) setBriefPetitions(filterSignedBriefPetitions(snapshot.briefPetitions ?? null, signedBriefPetitionIds.current)); // #1694, #1710"), -1);
  assert.notEqual(page.indexOf('const [briefPetitions, setBriefPetitions] = useState<{ id: string; title: string }[] | null>(null); // #1694'), -1);
});

test('rendered page wiring: flag on renders the snapshot petition list in Notifications with Government links; flag off renders no Notifications', async () => {
  const require = createRequire(import.meta.url);
  const React = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const compiled = ts.transpileModule(read('app/morning-brief.tsx'), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
  const exports = {}; new Function('exports', 'require', compiled)(exports, (name) => name === 'react' ? React : name === '@/lib/morning-brief' ? require('../lib/morning-brief.ts') : require(name));
  const { MorningBrief } = exports;
  const base = { citizenNation: { id: 'kindle' }, guestActive: false, briefHeadlines: null, citizenNationId: 'kindle', guestActive: false, briefInventory: 2, capacity: 12, guideNow: NOW * 1000, marketShown: true, activeShift: null, government: null, briefHeadlines: null, briefNotifications, collectivePetitions: { petitions: [] }, election: null, morningBriefSources, morningBriefSections };
  const list = [{ id: 'n1', title: 'Unsigned one' }, { id: 'n2', title: 'Unsigned two' }];
  const input = { food: base.briefInventory, capacity: base.capacity, now: base.guideNow, nationId: base.citizenNation.id, marketOpen: base.marketShown, shift: null, leaderOrder: null, headlines: [] };
  const lists = (enabled) => ({ enabled, nationId: base.citizenNationId, petitions: base.collectivePetitions, briefPetitions: list, election: base.election });
  const on = briefSectionsFor(input, lists(true));
  const html = renderToStaticMarkup(React.createElement(MorningBrief, { nationName: 'Kindle', sections: on, onNavigate() {}, onClose() {} }));
  const at = (text) => { const i = html.indexOf(text); assert.notEqual(i, -1, text); return i; };
  assert.ok(at('<h3>Notifications</h3>') < at('Unsigned one'));
  assert.ok(at('Unsigned one') < at('Unsigned two'));
  assert.notEqual(html.indexOf('Open petition'), -1);
  const off = briefSectionsFor(input, lists(false));
  assert.equal(JSON.stringify(off), JSON.stringify(morningBriefSections(input)), 'flag off: the helper is exactly morningBriefSections with the default sources');
  const page = read('app/page.tsx');
  assert.equal(page.split('briefSectionsFor(').length - 1, 1, 'one call site in app/page.tsx');
  assert.notEqual(page.indexOf('enabled: briefNotificationsFlag, nationId: citizenNationId, petitions: collectivePetitions, briefPetitions, election, assemblyEnabled: briefAssemblyBallotFlag, assembly }'), -1, 'the page passes the flag and the snapshot list');
  assert.equal(page.indexOf('morningBriefSections('), -1, 'the page no longer builds the brief itself');
  const offHtml = renderToStaticMarkup(React.createElement(MorningBrief, { nationName: 'Kindle', sections: off, onNavigate() {}, onClose() {} }));
  assert.equal(offHtml.indexOf('Notifications'), -1, 'flag off: no Notifications section');
  assert.equal(offHtml.indexOf('Unsigned one'), -1);
  // The item buttons navigate to Government.
  const items = on.find((s) => s.id === 'notifications').items;
  assert.deepEqual(items.map((i) => i.target), ['government', 'government']);
});

test('mutants die: SQL conditions, order, cap, snapshot gate, brief preference, page input (mutantTree copies only, never lib/)', () => {
  const unit = 'tests/brief-unsigned-petitions-1694.test.mjs';
  const lib = 'lib/morning-brief-notifications.ts', route = 'app/api/citizen/route.ts', page = 'app/page.tsx';
  const cases = [
    { file: lib, find: "AND p.response_text IS NULL AND p.reached_at IS NULL AND p.expires_at > ?", replace: "AND p.response_text IS NULL AND p.expires_at > ?", pattern: 'SQL "collecting" condition agrees' },
    { file: lib, find: "AND p.response_text IS NULL AND p.reached_at IS NULL AND p.expires_at > ?", replace: "AND p.response_text IS NULL AND p.reached_at IS NULL AND p.expires_at >= ?", pattern: 'SQL "collecting" condition agrees' },
    { file: lib, find: "AND NOT EXISTS (SELECT 1 FROM civic_petition_signatures s WHERE s.petition_id = p.id AND s.clerk_user_id = ?)", replace: '', pattern: 'only collecting and unsigned' },
    { file: lib, find: "s.clerk_user_id = ?)", replace: "s.clerk_user_id <> ?)", pattern: 'only collecting and unsigned' },
    { file: lib, find: 'ORDER BY p.created_at DESC, p.id LIMIT ?', replace: 'ORDER BY p.created_at ASC, p.id LIMIT ?', pattern: 'newest 3 unsigned' },
    { file: lib, find: "AND p.nation_id = 'kindle' AND p.response_text", replace: 'AND p.response_text', pattern: 'Korund and Aurelle', optional: true },
    { file: lib, find: 'input.briefPetitions ? input.briefPetitions.slice', replace: 'false ? input.briefPetitions.slice', pattern: 'snapshot list is used as is' },
    { file: lib, find: 'input.briefPetitions.slice(0, briefPetitionCap)', replace: 'input.briefPetitions.slice(0, briefPetitionCap + 1)', pattern: 'snapshot list is used as is' },
    { file: lib, find: 'ORDER BY p.created_at DESC, p.id LIMIT ?', replace: 'ORDER BY p.created_at DESC, p.id LIMIT 50', pattern: 'newest 3 unsigned' },
    { file: lib, find: '.bind(now, userId, briefPetitionCap)', replace: '.bind(now, userId, briefPetitionCap + 1)', pattern: 'newest 3 unsigned' },
    { file: route, find: "briefNotificationsEnabled(env) && profile?.nation_id === 'kindle' ? { briefPetitions:", replace: "profile?.nation_id === 'kindle' ? { briefPetitions:", pattern: 'flag off: the citizen snapshot' },
    { file: route, find: "briefNotificationsEnabled(env) && profile?.nation_id === 'kindle' ? { briefPetitions:", replace: "briefNotificationsEnabled(env) ? { briefPetitions:", pattern: 'Korund and Aurelle citizens' },
    { file: page, find: 'petitions: collectivePetitions, briefPetitions, election, assemblyEnabled: briefAssemblyBallotFlag, assembly }', replace: 'petitions: collectivePetitions, election, assemblyEnabled: briefAssemblyBallotFlag, assembly }', pattern: 'rendered page wiring' },
  ].filter((c) => !c.optional);
  const previous = process.env.HARIMU_MUTANT_BACKENDS;
  process.env.HARIMU_MUTANT_BACKENDS = 'sqlite';
  const tree = mutantTree();
  let killed = 0;
  try {
    for (const pattern of new Set(cases.map((c) => c.pattern))) {
      const base = tree.run([unit], pattern);
      assert.equal(base.status, 0, `baseline for "${pattern}" must pass:\n${base.stdout}\n${base.stderr}`);
      assert.match(base.stdout, /^(?:ℹ|#) pass [1-9]/m, `baseline for "${pattern}" must run at least one test`);
    }
    for (const c of cases) {
      const restore = tree.mutate(c.file, c.find, c.replace);
      try {
        const result = tree.run([unit], c.pattern);
        assert.notEqual(result.status, 0, `mutant survived (${c.file}: ${c.replace}):\n${result.stdout}\n${result.stderr}`);
        killed += 1;
      } finally { restore(); }
    }
  } finally {
    tree.close();
    if (previous === undefined) delete process.env.HARIMU_MUTANT_BACKENDS;
    else process.env.HARIMU_MUTANT_BACKENDS = previous;
  }
  assert.equal(killed, cases.length);
});
