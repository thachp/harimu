/** #1713 (docs §11.2 Morning brief "notifications (bills, rations, ballots, petitions)"): the Korund ration counter notice in the brief's Notifications,
 *  flag HARIMU_KORUND_BRIEF_RATIONS_ENABLED (GRAY 129, HARIMU_GRAY_PACK_2, preview true, prod false). The notice, its title, its text and its conditions are
 *  rationCounterNotice() in lib/civic-inbox.ts, which the dock inbox also calls; the brief reads only the page's existing korundPlan (no fetch, no snapshot key,
 *  no migration) and opens Market. Flag off: the same input and sources as before, so the brief is byte-identical and korundPlan is never read.
 *  Pins by indexOf; the behaviour is tested through the exported helpers briefSectionsFor() and briefRations(). Mutants run in mutantTree() copies only.
 *  The baseline accepts Node 22's "# pass N" and Node 24's "ℹ pass N". */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { FLAG_PACKS } from '../lib/flag-pack.mjs';
import { civicInbox, rationCounterNotice } from '../lib/civic-inbox.ts';
import { briefRations, briefSectionsFor, morningBriefSections, morningBriefSources } from '../lib/morning-brief.ts';
import { KORUND_BRIEF_RATIONS_FLAG, korundBriefRationsEnabled } from '../lib/korund-brief-rations.ts';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';

const FLAG = 'HARIMU_KORUND_BRIEF_RATIONS_ENABLED';
const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const now = new Date(2026, 11, 10, 8, 0).getTime();
const plan = (extra = {}) => ({ available: true, gameWeek: 4, couponFoodRemaining: 2, couponExpiresAt: new Date(now + 3600000).toISOString(), publicFoodRemaining: 2, queue: { waiting: 3, position: 1, requestId: 'fixture-ration' }, ...extra });
const input = { nowHour: 8, jobs: [], pending: [], news: [] };
const off = { enabled: false, nationId: 'korund' };
const ration = (korundPlan, nationId = 'korund', enabled = true) => ({ enabled, nationId, korundPlan, now });
const notes = (sections) => sections.find((s) => s.id === 'notifications');

test('GRAY 129 registry: the flag is the tip of HARIMU_GRAY_PACK, listed once, preview true and production false', () => {
  assert.equal(KORUND_BRIEF_RATIONS_FLAG, FLAG);
  const gray = FLAG_PACKS.HARIMU_GRAY_PACK;
  assert.ok(gray.indexOf(FLAG) > gray.indexOf('HARIMU_KINDLE_PLEDGE_TRACKER_ENABLED'), 'after #1687 (GRAY 126)');
  assert.ok(gray.indexOf(FLAG) >= 90, 'pack 2 side of GRAY_PACK_SPLIT');
  assert.equal(gray.indexOf(FLAG), gray.lastIndexOf(FLAG));
  const preview = read('wrangler.jsonc'), prod = read('wrangler.prod.jsonc');
  assert.notEqual(preview.indexOf(`"${FLAG}": "true"`), -1);
  assert.equal(preview.indexOf(`"${FLAG}": "false"`), -1);
  assert.notEqual(prod.indexOf(`"${FLAG}": "false"`), -1, 'prod stays dark');
  assert.equal(prod.indexOf(`"${FLAG}": "true"`), -1);
  assert.equal(korundBriefRationsEnabled({ [FLAG]: 'true' }), true);
  assert.equal(korundBriefRationsEnabled({ [FLAG]: 'false' }), false);
  assert.equal(korundBriefRationsEnabled({}), false);
  assert.equal(korundBriefRationsEnabled({ HARIMU_GRAY_PACK_2: JSON.stringify({ [FLAG]: 'true' }) }), true, 'read out of the second GRAY binding');
});

test('flag off: the brief is byte-identical and korundPlan is never read', () => {
  const unread = new Proxy({}, { get() { throw new Error('korundPlan was read with the flag off'); }, has() { throw new Error('korundPlan was read with the flag off'); } });
  const before = JSON.stringify(morningBriefSections(input));
  assert.equal(JSON.stringify(briefSectionsFor(input, off)), before, 'no third argument');
  assert.equal(JSON.stringify(briefSectionsFor(input, off, { enabled: false, nationId: 'korund', korundPlan: unread, now })), before, 'flag off: the plan is not touched');
  assert.equal(JSON.stringify(briefSectionsFor(input, { enabled: true, nationId: 'korund', petitions: null, election: null }, { enabled: false, nationId: 'korund', korundPlan: unread, now })), JSON.stringify(briefSectionsFor(input, { enabled: true, nationId: 'korund', petitions: null, election: null })), 'with the Kindle flag on and this one off');
  assert.equal(JSON.stringify(briefSectionsFor(input, off, ration(plan(), 'korund', false))), before, 'a plan that would qualify adds nothing while off');
  assert.equal(morningBriefSources.rations, undefined, 'the default sources carry no rations source');
  assert.equal(JSON.stringify(morningBriefSections({ ...input, rations: briefRations('korund', plan(), now) })), before, 'the default sources ignore any rations list');
});

test('flag on: the ration notice shows in Notifications with the inbox title and text, and opens Market', () => {
  const sections = briefSectionsFor(input, off, ration(plan()));
  const inbox = rationCounterNotice('korund', plan(), now);
  assert.ok(inbox);
  const section = notes(sections);
  assert.ok(section, 'the Notifications section appears');
  assert.equal(section.items.length, 1);
  const [item] = section.items;
  assert.equal(item.label, 'Check the state ration counter');
  assert.equal(item.label, inbox.title, 'word for word the inbox title');
  assert.equal(item.detail, inbox.text, 'word for word the inbox text');
  assert.equal(item.id, 'ration:4:fixture-ration');
  assert.equal(item.id, inbox.id);
  assert.equal(item.target, 'market', 'opens Market');
  assert.equal(item.target, inbox.view, 'the same view as the inbox notice');
  assert.equal(JSON.stringify(sections.filter((s) => s.id !== 'notifications')), JSON.stringify(briefSectionsFor(input, off)), 'every other section is unchanged');
  const dock = civicInbox([], null, 'korund', now, null, null, plan());
  assert.equal(dock.filter((d) => d.id === item.id && d.title === item.label && d.text === item.detail && d.view === item.target).length, 1, 'the dock inbox carries the same notice');
});

test('conditions: the notice appears only when the inbox condition holds', () => {
  const holds = (korundPlan, nationId = 'korund') => (notes(briefSectionsFor(input, off, ration(korundPlan, nationId)))?.items ?? []).length === 1;
  const inbox = (korundPlan, nationId = 'korund') => civicInbox([], null, nationId, now, null, null, korundPlan).some((d) => d.id.startsWith('ration:'));
  const cases = [
    ['qualifying plan', plan(), 'korund', true],
    ['not Korund (Kindle)', plan(), 'kindle', false],
    ['not Korund (Aurelle)', plan(), 'aurelle', false],
    ['no nation', plan(), null, false],
    ['no plan', null, 'korund', false],
    ['plan unavailable', plan({ available: false }), 'korund', false],
    ['no ration left', plan({ couponFoodRemaining: 0 }), 'korund', false],
    ['coupon expired', plan({ couponExpiresAt: new Date(now).toISOString() }), 'korund', false],
    ['coupon expiry invalid', plan({ couponExpiresAt: 'invalid' }), 'korund', false],
    ['state food short', plan({ publicFoodRemaining: 1 }), 'korund', false],
    ['state food exactly covers', plan({ publicFoodRemaining: 2 }), 'korund', true],
    ['no queue', plan({ queue: undefined }), 'korund', false],
    ['queue without a request id', plan({ queue: { waiting: 3, position: 1, requestId: '' } }), 'korund', false],
    ['not at the front', plan({ queue: { waiting: 3, position: 2, requestId: 'fixture-ration' } }), 'korund', false],
    ['nobody waiting', plan({ queue: { waiting: 0, position: 1, requestId: 'fixture-ration' } }), 'korund', false],
  ];
  for (const [name, korundPlan, nationId, want] of cases) {
    assert.equal(holds(korundPlan, nationId), want, `brief: ${name}`);
    assert.equal(inbox(korundPlan, nationId), want, `inbox agrees: ${name}`);
  }
  assert.deepEqual(briefRations('korund', plan(), 0), [], 'a clock that has not started shows nothing, as in the inbox');
  assert.deepEqual(briefRations('korund', plan(), Number.NaN), []);
  assert.deepEqual(briefRations(undefined, plan(), now), []);
  assert.equal(briefRations('korund', plan(), now)[0].id, 'ration:4:fixture-ration');
});

test('Kindle lists: the ration notice sits beside the Kindle lists without changing them', () => {
  const kindle = { enabled: true, nationId: 'korund', petitions: null, election: null };
  const sections = briefSectionsFor(input, kindle, ration(plan()));
  assert.equal(notes(sections).items.length, 1);
  assert.equal(JSON.stringify(sections.filter((s) => s.id !== 'notifications')), JSON.stringify(briefSectionsFor(input, kindle).filter((s) => s.id !== 'notifications')));
});

for (const backend of backends) {
  test(`citizen snapshot: flags.korundBriefRations only when the flag is on and the citizen is Korund (${backend})`, async (t) => {
    const r = await localRuntime({ backend });
    t.after(() => r.close());
    const flags = async (nation) => {
      await r.db.prepare('UPDATE citizens SET nation_id=? WHERE clerk_user_id=?').bind(nation, 'alice').run();
      const res = await r.call('citizen', 'alice');
      assert.equal(res.status, 200);
      return res.data;
    };
    const unset = await flags('korund');
    assert.equal('korundBriefRations' in unset.flags, false, 'flag unset');
    r.setFixtureEnv(FLAG, 'false');
    const offFlag = await flags('korund');
    assert.equal('korundBriefRations' in offFlag.flags, false);
    assert.equal(JSON.stringify(offFlag.flags), JSON.stringify(unset.flags), 'flag off: flags unchanged');
    r.setFixtureEnv(FLAG, 'true');
    const korund = await flags('korund');
    assert.equal(korund.flags.korundBriefRations, true);
    assert.equal(JSON.stringify({ ...korund.flags, korundBriefRations: undefined }), JSON.stringify({ ...unset.flags, korundBriefRations: undefined }), 'no other flag changes');
    for (const nation of ['kindle', 'aurelle']) assert.equal('korundBriefRations' in (await flags(nation)).flags, false, nation);
  });
}

test('page wiring: the flag comes from the snapshot, the one call site passes the page korundPlan, and no fetch is added', () => {
  const page = read('app/page.tsx');
  const at = (text) => { const i = page.indexOf(text); assert.notEqual(i, -1, text); return i; };
  const set = at('setKorundBriefRationsFlag(snapshot.flags?.korundBriefRations === true)');
  assert.ok(set > at('setBriefNotificationsFlag(snapshot.flags?.briefNotifications === true)'), 'read beside the other snapshot flags');
  const use = at('{ enabled: korundBriefRationsFlag, nationId: citizenNationId, korundPlan, now: guideNow })');
  assert.ok(use > at('const briefSections = citizenNation && !guestActive ? briefSectionsFor('), 'the page passes the flag, its korundPlan and the clock to the helper');
  assert.equal(page.split('briefSectionsFor(').length - 1, 1, 'one call site');
  const lib = read('lib/morning-brief.ts');
  assert.notEqual(lib.indexOf('if (!rations?.enabled) return morningBriefSections({ ...input, ...lists }, base);'), -1, 'helper: flag off passes the old input and sources');
  assert.notEqual(lib.indexOf("target: 'market' as SceneView"), -1, 'the item opens Market');
  assert.notEqual(read('app/api/citizen/route.ts').indexOf("korundBriefRationsEnabled(env) && profile?.nation_id === 'korund' ? { korundBriefRations: true } : {}"), -1);
  assert.equal(read('lib/korund-brief-rations.ts').indexOf('fetch('), -1, 'no request');
});

test('mutants die: shared conditions, flag gate, helper gate, Market target, snapshot key and page use (mutantTree copies only, never lib/)', () => {
  const unit = 'tests/korund-brief-rations-1713.test.mjs';
  const inbox = 'lib/civic-inbox.ts', brief = 'lib/morning-brief.ts', route = 'app/api/citizen/route.ts', page = 'app/page.tsx';
  const cases = [
    { file: inbox, find: "nationId==='korund'&&korund?.available", replace: 'korund?.available', pattern: 'conditions:' },
    { file: inbox, find: 'korund.couponFoodRemaining>0&&', replace: '', pattern: 'conditions:' },
    { file: inbox, find: 'korund.publicFoodRemaining>=korund.couponFoodRemaining&&', replace: '', pattern: 'conditions:' },
    { file: inbox, find: 'korund.queue.position===1&&', replace: '', pattern: 'conditions:' },
    { file: inbox, find: 'korund.queue.waiting>0){', replace: 'true){', pattern: 'conditions:' },
    { file: inbox, find: 'rationExpiry>now&&', replace: '', pattern: 'conditions:' },
    { file: inbox, find: ' if(!Number.isFinite(now)||now<=0)return null;\n', replace: '', pattern: 'conditions:' },
    { file: inbox, find: "title:'Check the state ration counter'", replace: "title:'Check the ration counter'", pattern: 'flag on:' },
    { file: inbox, find: "view:'market'};\n }\n return null;", replace: "view:'government'};\n }\n return null;", pattern: 'flag on:' },
    { file: inbox, find: 'const ration=rationCounterNotice(nationId,korund,now);if(ration)entries.set(ration.id,ration);', replace: '', pattern: 'flag on:' },
    { file: brief, find: "target: 'market' as SceneView", replace: "target: 'government' as SceneView", pattern: 'flag on:' },
    { file: brief, find: 'sources.rations ? (input.rations', replace: 'true ? (input.rations', pattern: 'flag off:' },
    { file: brief, find: 'if (!rations?.enabled) return', replace: 'if (false) return', pattern: 'flag off:' },
    { file: brief, find: 'if (!rations?.enabled) return', replace: 'if (!rations) return', pattern: 'flag off:' },
    { file: brief, find: '{ ...base, rations: true }', replace: 'base', pattern: 'flag on:' },
    { file: brief, find: 'detail: notice.text }]', replace: "detail: 'x' }]", pattern: 'flag on:' },
    { file: brief, find: 'nationId ?? null, korundPlan, now', replace: "'korund', korundPlan, now", pattern: 'conditions:' },
    { file: 'lib/korund-brief-rations.ts', find: "'HARIMU_KORUND_BRIEF_RATIONS_ENABLED'", replace: "'HARIMU_KORUND_BRIEF_RATION_ENABLED'", pattern: 'GRAY 129 registry' },
    { file: route, find: "korundBriefRationsEnabled(env) && profile?.nation_id === 'korund'", replace: "profile?.nation_id === 'korund'", pattern: 'citizen snapshot' },
    { file: route, find: "korundBriefRationsEnabled(env) && profile?.nation_id === 'korund'", replace: 'korundBriefRationsEnabled(env)', pattern: 'citizen snapshot' },
    { file: route, find: "korundBriefRationsEnabled(env) && profile?.nation_id === 'korund'", replace: 'true', pattern: 'citizen snapshot' },
    { file: page, find: '{ enabled: korundBriefRationsFlag, nationId: citizenNationId, korundPlan, now: guideNow }', replace: '{ enabled: true, nationId: citizenNationId, korundPlan, now: guideNow }', pattern: 'page wiring' },
    { file: page, find: '{ enabled: korundBriefRationsFlag, nationId: citizenNationId, korundPlan, now: guideNow }', replace: '{ enabled: korundBriefRationsFlag, nationId: citizenNationId, korundPlan: null, now: guideNow }', pattern: 'page wiring' },
    { file: page, find: 'setKorundBriefRationsFlag(snapshot.flags?.korundBriefRations === true)', replace: 'setKorundBriefRationsFlag(true)', pattern: 'page wiring' },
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
