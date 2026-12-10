/** #1681 (docs §11.2 Morning brief "notifications (… ballots, petitions)"): the Kindle Notifications section, flag HARIMU_KINDLE_BRIEF_NOTIFICATIONS_ENABLED
 *  (GRAY 125, preview true, prod false). ARC on #1681: collecting petitions the citizen has not signed, newest 3; the open presidential ballot that is privacyReady
 *  and not yet voted; Kindle only; existing brief strings; no new endpoint. The section reads petitions and election state the page already holds from the
 *  citizen snapshot, so it makes no request at all. The Assembly mid-term ballot is not included: neither the snapshot nor GET /api/election returns it (follow-up
 *  issue). Pins by indexOf. Mutants run in mutantTree() copies only. The baseline accepts Node 22's "# pass N" and Node 24's "ℹ pass N" (the #1659 fix). */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { FLAG_PACKS } from '../lib/flag-pack.mjs';
import { morningBriefSections, morningBriefSources } from '../lib/morning-brief.ts';
import { BRIEF_NOTIFICATIONS_FLAG, briefBallotTitle, briefNotifications, briefNotificationsEnabled, briefPetitionCap } from '../lib/morning-brief-notifications.ts';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';

const FLAG = 'HARIMU_KINDLE_BRIEF_NOTIFICATIONS_ENABLED';
const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const petition = (id, createdAt, extra = {}) => ({ id, title: `Petition ${id}`, status: 'collecting', signed: false, createdAt, ...extra });
const open = { id: 'kindle-presidential-1', status: 'open', privacyReady: true, voted: false };
const now = new Date(2026, 11, 10, 8, 0).getTime();

test('GRAY 125 registry: the flag is at index 124, after GRAY 124 in pack 2, listed once, preview true and production false', () => {
  assert.equal(BRIEF_NOTIFICATIONS_FLAG, FLAG);
  const gray = FLAG_PACKS.HARIMU_GRAY_PACK;
  assert.ok(gray.indexOf(FLAG) > gray.indexOf('HARIMU_AURELLE_COURT_GAZETTE_EDITION_ENABLED'), 'after #1674 (GRAY 123)');
  assert.ok(gray.indexOf(FLAG) > gray.indexOf('HARIMU_KINDLE_PRESIDENTIAL_DEADLINE_ENABLED'), 'after #1678 (GRAY 124)');
  assert.equal(gray.indexOf(FLAG), 124, 'GRAY 125 is zero-based index 124');
  assert.ok(gray.indexOf(FLAG) >= 90, 'pack 2 side of GRAY_PACK_SPLIT');
  assert.equal(gray.indexOf(FLAG), gray.lastIndexOf(FLAG));
  const preview = read('wrangler.jsonc'), prod = read('wrangler.prod.jsonc');
  assert.notEqual(preview.indexOf(`"${FLAG}": "true"`), -1);
  assert.equal(preview.indexOf(`"${FLAG}": "false"`), -1);
  assert.notEqual(prod.indexOf(`"${FLAG}": "false"`), -1, 'prod stays dark');
  assert.equal(prod.indexOf(`"${FLAG}": "true"`), -1);
  assert.equal(briefNotificationsEnabled({ [FLAG]: 'true' }), true);
  assert.equal(briefNotificationsEnabled({ [FLAG]: 'false' }), false);
  assert.equal(briefNotificationsEnabled({}), false);
  assert.equal(briefNotificationsEnabled({ HARIMU_GRAY_PACK_2: JSON.stringify({ [FLAG]: 'true' }) }), true, 'read out of the second GRAY binding');
});

test('petitions: collecting only, not signed, newest first, at most 3', () => {
  const petitions = { petitions: [
    petition('a', 10), petition('b', 50), petition('c', 30), petition('d', 40), petition('e', 20),
    petition('signed', 90, { signed: true }), petition('expired', 80, { status: 'expired' }), petition('waiting', 70, { status: 'awaiting-response' }), petition('done', 60, { status: 'responded' }),
  ] };
  const out = briefNotifications({ nationId: 'kindle', petitions, election: null });
  assert.equal(briefPetitionCap, 3);
  assert.deepEqual(out.petitions, [{ id: 'b', title: 'Petition b' }, { id: 'd', title: 'Petition d' }, { id: 'c', title: 'Petition c' }]);
  assert.deepEqual(out.ballots, []);
  const ids = out.petitions.map((p) => p.id);
  assert.equal(ids.indexOf('signed'), -1, 'a petition the citizen already signed is left out');
  assert.equal(ids.indexOf('expired'), -1);
  assert.equal(ids.indexOf('waiting'), -1);
  assert.equal(ids.indexOf('done'), -1);
  assert.ok(ids.indexOf('b') < ids.indexOf('d') && ids.indexOf('d') < ids.indexOf('c'), 'newest first');
  assert.equal(ids.indexOf('a'), -1, 'the fourth newest is cut');
  assert.deepEqual(briefNotifications({ nationId: 'kindle', petitions: { petitions: [petition('x', 1, { signed: true })] }, election: null }).petitions, [], 'only a signed petition: nothing to prompt');
});

test('presidential ballot: open, privacyReady and not voted, and only then', () => {
  const ballots = (election) => briefNotifications({ nationId: 'kindle', petitions: null, election }).ballots;
  assert.deepEqual(ballots(open), [{ id: 'kindle-presidential-1', title: briefBallotTitle }]);
  assert.equal(briefBallotTitle, 'Presidential election · PoC');
  assert.deepEqual(ballots({ ...open, status: 'waiting' }), []);
  assert.deepEqual(ballots({ ...open, status: 'closed' }), []);
  assert.deepEqual(ballots({ ...open, privacyReady: false }), []);
  assert.deepEqual(ballots({ ...open, voted: true }), []);
  assert.deepEqual(ballots(null), []);
  assert.deepEqual(ballots(undefined), []);
});

test('a source that did not load hides only its own section', () => {
  const petitions = { petitions: [petition('a', 1)] };
  const onlyPetitions = briefNotifications({ nationId: 'kindle', petitions, election: null });
  assert.equal(onlyPetitions.petitions.length, 1);
  assert.equal(onlyPetitions.ballots.length, 0);
  const onlyBallot = briefNotifications({ nationId: 'kindle', petitions: null, election: open });
  assert.equal(onlyBallot.petitions.length, 0);
  assert.equal(onlyBallot.ballots.length, 1);
  assert.deepEqual(briefNotifications({ nationId: 'kindle', petitions: null, election: null }), { petitions: [], ballots: [] });
});

test('Korund, Aurelle and an unknown nation get nothing, whatever state is held', () => {
  const input = { petitions: { petitions: [petition('a', 1)] }, election: open };
  for (const nationId of ['korund', 'aurelle', 'confluence', '', undefined, null]) assert.deepEqual(briefNotifications({ ...input, nationId }), { petitions: [], ballots: [] }, String(nationId));
  assert.equal(briefNotifications({ ...input, nationId: 'kindle' }).petitions.length, 1);
});

test('brief: Notifications lists petitions then the ballot, all linking to Government; other sections unchanged; flag off adds nothing', () => {
  const on = { ...morningBriefSources, petitions: true, ballots: true };
  const base = { capacity: 12, now, food: 2, nationId: 'kindle' };
  const notes = briefNotifications({ nationId: 'kindle', petitions: { petitions: [petition('p1', 2), petition('p2', 1)] }, election: open });
  const sections = morningBriefSections({ ...base, ...notes }, on);
  const ids = sections.map((s) => s.id);
  assert.ok(ids.indexOf('needs') < ids.indexOf('notifications'), 'Notifications comes after Your needs');
  const items = sections[ids.indexOf('notifications')].items;
  assert.deepEqual(items.map((i) => i.id), ['petition:p1', 'petition:p2', 'ballot:kindle-presidential-1']);
  assert.deepEqual(items.map((i) => i.detail), ['Open petition', 'Open petition', 'Ballot open'], 'existing brief strings');
  assert.deepEqual(items.map((i) => i.target), ['government', 'government', 'government'], 'links go to Government');
  assert.equal(items[2].label, briefBallotTitle);
  const without = morningBriefSections(base, on);
  assert.equal(JSON.stringify(sections.filter((s) => s.id !== 'notifications')), JSON.stringify(without), 'every other section is unchanged');
  // Flag off: the page passes no petitions or ballots and the default sources, which keep both lists off.
  assert.equal(morningBriefSources.petitions, false);
  assert.equal(morningBriefSources.ballots, false);
  assert.equal(JSON.stringify(morningBriefSections({ ...base, ...notes })), JSON.stringify(without), 'default sources ignore any list');
  assert.equal(JSON.stringify(morningBriefSections(base)), JSON.stringify(without));
  assert.equal(ids.indexOf('notifications') !== -1 && without.map((s) => s.id).indexOf('notifications') === -1, true);
});

for (const backend of backends) {
  test(`citizen snapshot: flags.briefNotifications only when the flag is on and the citizen is Kindle (${backend})`, async (t) => {
    const r = await localRuntime({ backend });
    t.after(() => r.close());
    const flags = async (nation) => {
      await r.db.prepare('UPDATE citizens SET nation_id=? WHERE clerk_user_id=?').bind(nation, 'alice').run();
      const res = await r.call('citizen', 'alice');
      assert.equal(res.status, 200);
      return res.data;
    };
    const unset = await flags('kindle');
    assert.equal('briefNotifications' in unset.flags, false, 'flag unset');
    r.setFixtureEnv(FLAG, 'false');
    const off = await flags('kindle');
    assert.equal('briefNotifications' in off.flags, false);
    assert.equal(JSON.stringify(off.flags), JSON.stringify(unset.flags), 'flag off: flags unchanged');
    r.setFixtureEnv(FLAG, 'true');
    const kindle = await flags('kindle');
    assert.equal(kindle.flags.briefNotifications, true);
    assert.equal(JSON.stringify({ ...kindle.flags, briefNotifications: undefined }), JSON.stringify({ ...unset.flags, briefNotifications: undefined }), 'no other flag changes');
    assert.equal(kindle.collectivePetitions.nationId, 'kindle', 'fixture: the snapshot already carries the petitions the brief reads');
    assert.notEqual(kindle.election, null, 'fixture: and the election');
    for (const nation of ['korund', 'aurelle']) assert.equal('briefNotifications' in (await flags(nation)).flags, false, nation);
  });
}

test('page wiring: the flag comes from the snapshot, off passes the default sources and no lists, no fetch is added', () => {
  const page = read('app/page.tsx');
  const at = (text) => { const i = page.indexOf(text); assert.notEqual(i, -1, text); return i; };
  const set = at('setBriefNotificationsFlag(snapshot.flags?.briefNotifications === true)');
  assert.ok(set > at('setAccountExportFlag(snapshot.flags?.accountExport === true)'), 'read beside the other snapshot flags');
  // #1698 (ARC A3): the flag gate moved into the exported helper briefSectionsFor() in lib/morning-brief.ts; the page's one brief call site passes the flag as `enabled`.
  const use = at('}, { enabled: briefNotificationsFlag, nationId: citizenNationId, petitions: collectivePetitions, briefPetitions, election })');
  assert.ok(use > at('const briefSections = citizenNation && !guestActive ? briefSectionsFor('), 'the page passes the flag to the helper');
  assert.equal(page.split('briefSectionsFor(').length - 1, 1, 'one call site');
  const lib = read('lib/morning-brief.ts');
  const gate = lib.indexOf('const lists = notifications.enabled ? briefNotifications(notifications) : {};');
  assert.notEqual(gate, -1, 'helper: flag off passes no lists');
  assert.notEqual(lib.indexOf('notifications.enabled ? { ...morningBriefSources, petitions: true, ballots: true } : morningBriefSources'), -1, 'helper: flag off keeps the default sources');
  assert.equal(page.indexOf("fetch('/api/petitions'"), -1, 'no new fetch for petitions');
  assert.equal(page.indexOf("fetch('/api/election'"), -1, 'no new fetch for the election');
  const route = read('app/api/citizen/route.ts');
  assert.notEqual(route.indexOf("briefNotificationsEnabled(env) && profile?.nation_id === 'kindle' ? { briefNotifications: true } : {}"), -1);
});

test("QA1's one-line ISO comment is in the Court Gazette reader (comment only)", () => {
  const src = read('lib/aurelle-court-gazette-edition.ts');
  const comment = src.indexOf('// The writers store occurred_at as ISO text only, which is why the LIMIT is applied before the parse below.');
  assert.notEqual(comment, -1);
  assert.ok(comment < src.indexOf('const rows = await db.prepare('), 'directly above the query');
  assert.ok(src.indexOf('LIMIT ?') < src.indexOf('Date.parse(row.occurred_at)'), 'the LIMIT is still applied before the parse');
});

test('mutants die: petition filter, cap, order, nation gate, ballot conditions, flag gate, snapshot key and page use (mutantTree copies only, never lib/)', () => {
  const unit = 'tests/morning-brief-notifications-1681.test.mjs';
  const lib = 'lib/morning-brief-notifications.ts', route = 'app/api/citizen/route.ts', page = 'app/page.tsx';
  const cases = [
    { file: lib, find: "p.status === 'collecting' && !p.signed", replace: "p.status !== 'expired' && !p.signed", pattern: 'petitions: collecting only' },
    { file: lib, find: "p.status === 'collecting' && !p.signed", replace: "p.status === 'collecting'", pattern: 'petitions: collecting only' },
    { file: lib, find: "p.status === 'collecting' && !p.signed", replace: "p.signed", pattern: 'petitions: collecting only' },
    { file: lib, find: 'briefPetitionCap = 3', replace: 'briefPetitionCap = 4', pattern: 'petitions: collecting only' },
    { file: lib, find: 'briefPetitionCap = 3', replace: 'briefPetitionCap = 2', pattern: 'petitions: collecting only' },
    { file: lib, find: '.sort((a, b) => b.createdAt - a.createdAt)', replace: '.sort((a, b) => a.createdAt - b.createdAt)', pattern: 'petitions: collecting only' },
    { file: lib, find: '.sort((a, b) => b.createdAt - a.createdAt)\n', replace: '\n', pattern: 'petitions: collecting only' },
    { file: lib, find: "input.nationId !== 'kindle'", replace: 'false', pattern: 'Korund, Aurelle' },
    { file: lib, find: "input.nationId !== 'kindle'", replace: "input.nationId === 'korund'", pattern: 'Korund, Aurelle' },
    { file: lib, find: "e.status === 'open' && ", replace: '', pattern: 'presidential ballot' },
    { file: lib, find: 'e.privacyReady === true && ', replace: '', pattern: 'presidential ballot' },
    { file: lib, find: 'e.voted === false', replace: 'true', pattern: 'presidential ballot' },
    { file: lib, find: 'e.voted === false', replace: 'e.voted === true', pattern: 'presidential ballot' },
    { file: lib, find: "'Presidential election · PoC'", replace: "'Election'", pattern: 'presidential ballot' },
    { file: lib, find: 'input.petitions?.petitions ?? []', replace: 'input.petitions?.petitions ?? [petition]', pattern: 'did not load' },
    { file: lib, find: "'HARIMU_KINDLE_BRIEF_NOTIFICATIONS_ENABLED'", replace: "'HARIMU_KINDLE_BRIEF_NOTIFICATION_ENABLED'", pattern: 'GRAY 125 registry' },
    { file: route, find: "/* #1538: only when on, so flag-off JSON is unchanged */ ...(briefNotificationsEnabled(env) && profile?.nation_id === 'kindle'", replace: "profile?.nation_id === 'kindle'", pattern: 'citizen snapshot' },
    { file: route, find: "/* #1538: only when on, so flag-off JSON is unchanged */ ...(briefNotificationsEnabled(env) && profile?.nation_id === 'kindle'", replace: 'briefNotificationsEnabled(env)', pattern: 'citizen snapshot' },
    { file: route, find: "/* #1538: only when on, so flag-off JSON is unchanged */ ...(briefNotificationsEnabled(env) && profile?.nation_id === 'kindle'", replace: 'true', pattern: 'citizen snapshot' },
    { file: 'lib/morning-brief.ts', find: 'const lists = notifications.enabled ? briefNotifications(notifications) : {};', replace: 'const lists = true ? briefNotifications(notifications) : {};', pattern: 'page wiring' },
    { file: 'lib/morning-brief.ts', find: 'morningBriefSections({ ...input, ...lists }, notifications.enabled ? { ...morningBriefSources', replace: 'morningBriefSections({ ...input, ...lists }, true ? { ...morningBriefSources', pattern: 'page wiring' },
    { file: page, find: '{ enabled: briefNotificationsFlag, nationId: citizenNationId', replace: '{ enabled: true, nationId: citizenNationId', pattern: 'page wiring' },
    { file: page, find: 'setBriefNotificationsFlag(snapshot.flags?.briefNotifications === true)', replace: 'setBriefNotificationsFlag(true)', pattern: 'page wiring' },
    { file: 'lib/aurelle-court-gazette-edition.ts', find: '  // The writers store occurred_at as ISO text only, which is why the LIMIT is applied before the parse below.\n', replace: '', pattern: 'one-line ISO comment' },
  ];
  const previous = process.env.HARIMU_MUTANT_BACKENDS;
  process.env.HARIMU_MUTANT_BACKENDS = 'sqlite';
  const tree = mutantTree();
  let killed = 0;
  try {
    // A mutant only counts as killed when the same pattern passes on the unmutated copy, so a broken test cannot kill everything.
    for (const pattern of new Set(cases.map((c) => c.pattern))) {
      const base = tree.run([unit], pattern);
      assert.equal(base.status, 0, `baseline for "${pattern}" must pass:\n${base.stdout}\n${base.stderr}`);
      // The summary prefix depends on the default reporter: "ℹ pass N" (spec, Node 24) but "# pass N" (TAP, Node 22, as in CI).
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
