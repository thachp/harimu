/** #1698 (`QA1` nits on #1697, ARC ruling 7586652174):
 *  A1: the citizen reset path clears briefPetitions together with collectivePetitions.
 *  A2: after a successful sign, the panel reports the signed petition id and the page drops it from briefPetitions locally (no refetch, no lookup in the panel's newest-50 list).
 *  A3: the page's one brief call site is the exported helper briefSectionsFor() (lib/morning-brief.ts); the rendered test imports and renders it.
 *  A4: no new flag, no migration; still gated by HARIMU_KINDLE_BRIEF_NOTIFICATIONS_ENABLED (GRAY 125).
 *  Mutants run in mutantTree() copies only. The baseline accepts Node 22's "# pass N" and Node 24's "ℹ pass N". */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { dropSignedBriefPetition } from '../lib/morning-brief-notifications.ts';
import { briefSectionsFor, morningBriefSections } from '../lib/morning-brief.ts';
import { displayTimestamp } from '../lib/display-preferences.ts';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';

const FLAG = 'HARIMU_KINDLE_BRIEF_NOTIFICATIONS_ENABLED';
const NOW = 1_796_000_000; // seconds
const HOUR = 3600;
const WEEK = 604800;
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const eligible = (r, user) => r.setVerification(user, { userId: user, emailVerified: true, phoneVerified: true, phoneUnique: true, revoked: false, checkedAt: r.now, expiresAt: r.now + 60000 });

async function seed(r, list) {
  for (const p of list) {
    const created = NOW - p.hoursAgo * HOUR;
    await r.db.prepare('INSERT INTO civic_petitions (id,creator_id,nation_id,title,demand,created_at,expires_at,weekly_humans,threshold) VALUES (?,?,?,?,?,?,?,1,1)')
      .bind(p.id, 'maker', 'kindle', `Title ${p.id.slice(-3)}`, 'Demand', created, created + WEEK).run();
    if (p.signed) await r.db.prepare("INSERT INTO civic_petition_signatures (petition_id,clerk_user_id,request_id,kind,signed_at,policy) VALUES (?,? ,?,'sign',?,'tier1-human-v1')").bind(p.id, 'alice', `sig-${p.id}`, created + 5).run();
  }
}
async function runtime(t, backend) {
  const r = await localRuntime({ backend });
  t.after(() => r.close());
  r.setNow(NOW * 1000);
  await r.db.prepare("INSERT INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at) VALUES ('maker','kindle','Maker',18,0,'Good standing','2026-10-14T00:00:00Z','2026-10-14T00:00:00Z')").run();
  await r.db.prepare("UPDATE citizens SET nation_id='kindle' WHERE clerk_user_id='alice'").run();
  r.setFixtureEnv(FLAG, 'true');
  return r;
}
const briefInput = { food: 2, capacity: 12, now: NOW * 1000, nationId: 'kindle', marketOpen: true, shift: null, leaderOrder: null, headlines: [] };

for (const backend of ['sqlite', 'postgres']) {
  test(`A2: signing a petition outside the panel's newest-50 window removes it from the brief locally (${backend})`, async (t) => {
    const r = await runtime(t, backend);
    // 55 newer petitions that alice already signed, then 3 older unsigned ones: the brief lists the older ones, the panel's list (newest 50) has none of them.
    const newer = Array.from({ length: 55 }, (_, i) => ({ id: uuid(100 + i), hoursAgo: i + 1, signed: true }));
    const older = [{ id: uuid(1), hoursAgo: 60 }, { id: uuid(2), hoursAgo: 61 }, { id: uuid(3), hoursAgo: 62 }];
    await seed(r, [...newer, ...older]);
    eligible(r, 'alice');
    const before = (await r.call('citizen', 'alice')).data;
    assert.deepEqual(before.briefPetitions.map((p) => p.id), older.map((p) => p.id), 'brief: the 3 older unsigned petitions');
    assert.equal(before.collectivePetitions.petitions.length, 50);
    assert.equal(before.collectivePetitions.petitions.some((p) => p.id === older[0].id), false, 'the signed petition is outside the panel window');

    // The sign itself succeeds on the server; its response is the panel's newest-50 snapshot.
    const signed = await r.call('petitions', 'alice', { action: 'sign', requestId: randomUUID(), petitionId: older[0].id });
    assert.equal(signed.status, 200, signed.data?.error);
    assert.equal(signed.data.petitions.some((p) => p.id === older[0].id), false, 'the POST response (newest 50) does not contain the signed petition');

    // The page: the panel's onSigned hands the id over; briefPetitions is filtered locally, no refetch.
    const local = dropSignedBriefPetition(before.briefPetitions, older[0].id);
    assert.deepEqual(local.map((p) => p.id), [older[1].id, older[2].id]);
    const notes = (briefPetitions) => briefSectionsFor(briefInput, { enabled: true, nationId: 'kindle', petitions: signed.data, briefPetitions, election: null });
    const titles = (sections) => (sections.find((s) => s.id === 'notifications')?.items ?? []).map((i) => i.label);
    assert.ok(titles(notes(before.briefPetitions)).some((l) => l.indexOf('Title 001') !== -1), 'before the sign the brief lists it');
    assert.equal(titles(notes(local)).some((l) => l.indexOf('Title 001') !== -1), false, 'after the sign the brief no longer lists it');
    assert.equal(titles(notes(local)).length, 2);
    // Filtering against the panel's newest-50 list could not have removed it: it is not in that list at all.
    assert.equal(signed.data.petitions.filter((p) => p.id === older[0].id).length, 0);
  });
}

test('A2: dropSignedBriefPetition removes only that id, keeps order, leaves null null and does not mutate', () => {
  const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  assert.deepEqual(dropSignedBriefPetition(list, 'b').map((p) => p.id), ['a', 'c']);
  assert.deepEqual(list.map((p) => p.id), ['a', 'b', 'c']);
  assert.equal(dropSignedBriefPetition(null, 'b'), null);
  assert.deepEqual(dropSignedBriefPetition([], 'b'), []);
  assert.deepEqual(dropSignedBriefPetition(list, 'zzz'), list);
});

/** The petitions panel with a fetch stub and hook stubs (as in collective-petitions-ui.test.mjs), plus an onSigned recorder. */
async function panelHarness(data, { ok = true, failure = false } = {}) {
  const require = createRequire(import.meta.url);
  const compile = async (file) => ts.transpileModule(await readFile(new URL(`../app/${file}`, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const actions = {}; new Function('exports', 'require', await compile('action-button.tsx'))(actions, require);
  const source = await compile('collective-petitions.tsx');
  let cursor = 0, refCursor = 0, fail = failure; const states = [data, '', false, false, false, 'A valid petition title', 'A sufficiently detailed fixture demand.'], refs = [], requests = [], snapshots = [], signedIds = [];
  const react = { useCallback: (fn) => fn, useEffect() {}, useRef(initial) { const i = refCursor++; return refs[i] ?? (refs[i] = { current: initial }); }, useState(initial) { const i = cursor++; if (!(i in states)) states[i] = initial; return [states[i], (value) => { states[i] = typeof value === 'function' ? value(states[i]) : value; }]; } };
  const exports = {}; new Function('exports', 'require', 'fetch', source)(exports, (name) => name === 'react' ? react : name === './display-preferences' ? { useDisplayTimestamp: () => displayTimestamp } : name === './game-timer' ? { GameTimer: () => React.createElement('span', null, 'Fixture deadline timer') } : name === './action-button' ? actions : name === '../lib/collective-petitions' ? require('../lib/collective-petitions.ts') : require(name), async (url, options) => { requests.push({ url, body: options?.body }); if (fail) { fail = false; throw Error('Fixture connection interrupted.'); } return { ok, status: ok ? 200 : 409, json: async () => (ok ? data : { error: 'Petition could not be confirmed.' }) }; });
  const render = () => { cursor = 0; refCursor = 0; return exports.CollectivePetitionsPanel({ onSnapshot: (value) => snapshots.push(value), onSigned: (id) => signedIds.push(id) }); };
  const all = (node) => [node, ...[node?.props?.children].flat(Infinity).filter(Boolean).flatMap((child) => typeof child === 'object' ? all(child) : [child])];
  const action = (text) => all(render()).find((node) => node?.type === actions.ActionButton && node.props.children === text);
  const form = () => all(render()).find((node) => node?.type === 'form');
  return { render, action, form, requests, snapshots, signedIds };
}
const panelPetition = { id: uuid(7), title: 'Publish the waterworks audit', demand: 'Publish an audited repair plan for the public waterworks.', createdAt: 1760000000, expiresAt: 1760604800, weeklyHumans: 100, threshold: 3, signatures: 2, signed: false, mine: false, status: 'collecting', reachedAt: null, response: null };
const panelSnapshot = { nationId: 'kindle', asOf: 1760000100, weeklyHumans: 100, petitions: [panelPetition], verification: { countedActionsEligible: true, tier: 1, status: 'eligible', reason: 'Verified fixture human.' } };

test('A2: the panel reports the signed petition id only after a successful sign, never for create, a rejected sign or an interrupted one', async () => {
  const ok = await panelHarness(panelSnapshot);
  ok.action('Sign petition').props.onClick(); await new Promise(setImmediate);
  assert.deepEqual(ok.signedIds, [uuid(7)], 'successful sign reports its id');
  assert.equal(ok.snapshots.length, 1, 'the shared snapshot callback still fires once');

  const rejected = await panelHarness(panelSnapshot, { ok: false });
  rejected.action('Sign petition').props.onClick(); await new Promise(setImmediate);
  assert.deepEqual(rejected.signedIds, [], 'a rejected sign reports nothing');

  const interrupted = await panelHarness(panelSnapshot, { failure: true });
  interrupted.action('Sign petition').props.onClick(); await new Promise(setImmediate);
  assert.deepEqual(interrupted.signedIds, [], 'an interrupted sign reports nothing until the retry is confirmed');
  interrupted.action('Retry same petition command').props.onClick(); await new Promise(setImmediate);
  assert.deepEqual(interrupted.signedIds, [uuid(7)], 'the confirmed retry reports it once');

  const create = await panelHarness(panelSnapshot);
  create.form().props.onSubmit({ preventDefault() {} }); await new Promise(setImmediate);
  assert.equal(create.requests.length, 1);
  assert.equal(JSON.parse(create.requests[0].body).action, 'create');
  assert.deepEqual(create.signedIds, [], 'create reports nothing');
});

test('A1: the citizen reset path clears briefPetitions next to collectivePetitions', () => {
  const page = read('app/page.tsx');
  assert.notEqual(page.indexOf('setCollectivePetitions(null);setBriefPetitions(null);signedBriefPetitionIds.current.clear();setElection(null);'), -1);
  const hydrate = page.indexOf("if ('briefPetitions' in snapshot) setBriefPetitions(filterSignedBriefPetitions(snapshot.briefPetitions ?? null, signedBriefPetitionIds.current)); // #1694, #1710");
  assert.notEqual(hydrate, -1, 'the snapshot still hydrates it');
});

test('A2 wiring: the page passes onSigned to the panel, which drops that id from briefPetitions with the helper', () => {
  const page = read('app/page.tsx');
  assert.notEqual(page.indexOf('onSigned={(petitionId)=>{signedBriefPetitionIds.current.add(petitionId);setBriefPetitions(current=>dropSignedBriefPetition(current,petitionId));}}'), -1);
  assert.equal(page.indexOf("fetch('/api/petitions'"), -1, 'no refetch');
});

test('A3: the exported helper is the one brief call site; flag off equals morningBriefSections with the default sources, flag on adds the lists', async () => {
  const page = read('app/page.tsx');
  assert.equal(page.split('briefSectionsFor(').length - 1, 1, 'one call site in app/page.tsx');
  assert.equal(page.indexOf('morningBriefSections('), -1);
  const list = [{ id: 'n1', title: 'Unsigned one' }, { id: 'n2', title: 'Unsigned two' }];
  const lists = (enabled) => ({ enabled, nationId: 'kindle', petitions: { petitions: [] }, briefPetitions: list, election: null });
  assert.equal(JSON.stringify(briefSectionsFor(briefInput, lists(false))), JSON.stringify(morningBriefSections(briefInput)), 'flag off: byte-identical sections');
  // The default sources hide any list, so the output alone cannot show a gate that always adds the lists: pin the helper's two gate expressions.
  const helper = read('lib/morning-brief.ts');
  assert.notEqual(helper.indexOf('const lists = notifications.enabled ? briefNotifications(notifications) : {};'), -1, 'helper: flag off passes no lists');
  assert.notEqual(helper.indexOf('notifications.enabled ? { ...morningBriefSources, petitions: true, ballots: true } : morningBriefSources'), -1, 'helper: flag off keeps the default sources');
  const compiled = ts.transpileModule(read('app/morning-brief.tsx'), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
  const exports = {}; new Function('exports', 'require', compiled)(exports, (name) => name === 'react' ? React : name === '@/lib/morning-brief' ? createRequire(import.meta.url)('../lib/morning-brief.ts') : createRequire(import.meta.url)(name));
  const html = renderToStaticMarkup(React.createElement(exports.MorningBrief, { nationName: 'Kindle', sections: briefSectionsFor(briefInput, lists(true)), onNavigate() {}, onClose() {} }));
  assert.ok(html.indexOf('<h3>Notifications</h3>') !== -1 && html.indexOf('<h3>Notifications</h3>') < html.indexOf('Unsigned one'), 'flag on: rendered Notifications lists the snapshot petitions');
  const offHtml = renderToStaticMarkup(React.createElement(exports.MorningBrief, { nationName: 'Kindle', sections: briefSectionsFor(briefInput, lists(false)), onNavigate() {}, onClose() {} }));
  assert.equal(offHtml.indexOf('Notifications'), -1);
});

test('mutants die: reset clear, sign report, local drop, helper gate and call site (mutantTree copies only, never lib/)', () => {
  const unit = 'tests/brief-petitions-refresh-1698.test.mjs';
  const lib = 'lib/morning-brief-notifications.ts', brief = 'lib/morning-brief.ts', page = 'app/page.tsx', panel = 'app/collective-petitions.tsx';
  const cases = [
    { file: page, find: 'setCollectivePetitions(null);setBriefPetitions(null);', replace: 'setCollectivePetitions(null);', pattern: 'A1: the citizen reset path' },
    { file: panel, find: "if(command.action==='sign')signedCallback.current?.(command.petitionId);", replace: '', pattern: 'A2: the panel reports' },
    { file: panel, find: "if(command.action==='sign')signedCallback.current?.(command.petitionId);", replace: 'signedCallback.current?.(command.petitionId);', pattern: 'A2: the panel reports' },
    { file: lib, find: 'list.filter((p) => p.id !== petitionId)', replace: 'list.filter((p) => p.id === petitionId)', pattern: 'A2: dropSignedBriefPetition' },
    { file: lib, find: 'list.filter((p) => p.id !== petitionId)', replace: '[...list]', pattern: 'A2: signing a petition outside' },
    { file: lib, find: 'return list === null ? null : list.filter', replace: 'return list === null ? [] : list.filter', pattern: 'A2: dropSignedBriefPetition' },
    { file: page, find: 'onSigned={(petitionId)=>{signedBriefPetitionIds.current.add(petitionId);setBriefPetitions(current=>dropSignedBriefPetition(current,petitionId));}}', replace: '', pattern: 'A2 wiring' },
    { file: brief, find: 'const lists = notifications.enabled ? briefNotifications(notifications) : {};', replace: 'const lists = true ? briefNotifications(notifications) : {};', pattern: 'A3: the exported helper' },
    { file: brief, find: 'notifications.enabled ? { ...morningBriefSources, petitions: true, ballots: true } : morningBriefSources', replace: '{ ...morningBriefSources, petitions: true, ballots: true }', pattern: 'A3: the exported helper' },
  ];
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
