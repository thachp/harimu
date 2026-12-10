/** #1710 (`QA1` nit 1 on #1704, ARC ruling 7588542643): a full citizen GET that started before a sign can resolve after it and bring the just-signed petition back
 *  into briefPetitions. The page keeps a page-local set of ids signed this session (a ref), adds each id from onSigned, filters every snapshot's briefPetitions through
 *  that set when it is applied, and clears the set on the citizen reset path next to setBriefPetitions(null). Signing cannot be undone, so filtering every later
 *  snapshot is correct. No new flag, no migration; still GRAY 125.
 *  Mutants run in mutantTree() copies only. The baseline accepts Node 22's "# pass N" and Node 24's "ℹ pass N". */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { dropSignedBriefPetition, filterSignedBriefPetitions } from '../lib/morning-brief-notifications.ts';
import { briefSectionsFor } from '../lib/morning-brief.ts';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';

const FLAG = 'HARIMU_KINDLE_BRIEF_NOTIFICATIONS_ENABLED';
const NOW = 1_796_000_000; // seconds
const HOUR = 3600;
const WEEK = 604800;
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const eligible = (r, user) => r.setVerification(user, { userId: user, emailVerified: true, phoneVerified: true, phoneUnique: true, revoked: false, checkedAt: r.now, expiresAt: r.now + 60000 });
const briefInput = { food: 2, capacity: 12, now: NOW * 1000, nationId: 'kindle', marketOpen: true, shift: null, leaderOrder: null, headlines: [] };

async function seed(r, list) {
  for (const p of list) {
    const created = NOW - p.hoursAgo * HOUR;
    await r.db.prepare('INSERT INTO civic_petitions (id,creator_id,nation_id,title,demand,created_at,expires_at,weekly_humans,threshold) VALUES (?,?,?,?,?,?,?,1,1)')
      .bind(p.id, 'maker', 'kindle', `Title ${p.id.slice(-3)}`, 'Demand', created, created + WEEK).run();
  }
}

/** The page's three briefPetitions touch points, taken from app/page.tsx source and evaluated, so the test runs the page's own statements:
 *  hydrate (`if ('briefPetitions' in snapshot) setBriefPetitions(...)`), the panel's onSigned, and the reset path. */
function pageModel() {
  const page = read('app/page.tsx');
  const cut = (start, end) => { const a = page.indexOf(start); assert.notEqual(a, -1, start); const b = page.indexOf(end, a); assert.notEqual(b, -1, end); return page.slice(a, b + end.length); };
  const hydrate = cut("if ('briefPetitions' in snapshot) setBriefPetitions(", ");");
  const signedArrow = cut('onSigned={(petitionId)=>{', '}}');
  const signedBody = signedArrow.slice('onSigned={(petitionId)=>{'.length, -2);
  const reset = cut('setBriefPetitions(null);', 'signedBriefPetitionIds.current.clear();');
  assert.notEqual(page.indexOf('const signedBriefPetitionIds = useRef(new Set<string>());'), -1, 'page-local set of ids signed this session');
  return (values) => new Function('dropSignedBriefPetition', 'filterSignedBriefPetitions', `
    let brief = null; const signedBriefPetitionIds = { current: new Set() };
    const setBriefPetitions = (v) => { brief = typeof v === 'function' ? v(brief) : v; };
    return {
      hydrate(snapshot) { ${hydrate} },
      signed(petitionId) { ${signedBody} },
      reset() { ${reset} },
      brief: () => brief,
      signedCount: () => signedBriefPetitionIds.current.size,
    };`)(values.dropSignedBriefPetition, values.filterSignedBriefPetitions);
}

for (const backend of ['sqlite', 'postgres']) {
  test(`in-flight GET: a full citizen GET that started before the sign and resolves after it does not bring the signed petition back (${backend})`, async (t) => {
    const r = await localRuntime({ backend });
    t.after(() => r.close());
    r.setNow(NOW * 1000);
    await r.db.prepare("INSERT INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at) VALUES ('maker','kindle','Maker',18,0,'Good standing','2026-10-14T00:00:00Z','2026-10-14T00:00:00Z')").run();
    await r.db.prepare("UPDATE citizens SET nation_id='kindle' WHERE clerk_user_id='alice'").run();
    r.setFixtureEnv(FLAG, 'true');
    await seed(r, [{ id: uuid(1), hoursAgo: 1 }, { id: uuid(2), hoursAgo: 2 }, { id: uuid(3), hoursAgo: 3 }]);
    eligible(r, 'alice');
    const page = pageModel()({ dropSignedBriefPetition, filterSignedBriefPetitions });

    // The in-flight GET: its response is read before the sign, but it is applied to the page only after the sign.
    const stale = (await r.call('citizen', 'alice')).data;
    assert.deepEqual(stale.briefPetitions.map((p) => p.id), [uuid(1), uuid(2), uuid(3)]);
    page.hydrate(stale);
    assert.deepEqual(page.brief().map((p) => p.id), [uuid(1), uuid(2), uuid(3)], 'initial load');

    const signed = await r.call('petitions', 'alice', { action: 'sign', requestId: randomUUID(), petitionId: uuid(2) });
    assert.equal(signed.status, 200, signed.data?.error);
    page.signed(uuid(2));
    assert.deepEqual(page.brief().map((p) => p.id), [uuid(1), uuid(3)], '#1698: the sign drops it locally');

    page.hydrate(stale); // the stale GET lands now
    assert.deepEqual(page.brief().map((p) => p.id), [uuid(1), uuid(3)], 'the late GET does not restore the signed petition');
    const sections = briefSectionsFor(briefInput, { enabled: true, nationId: 'kindle', petitions: signed.data, briefPetitions: page.brief(), election: null });
    const labels = (sections.find((s) => s.id === 'notifications')?.items ?? []).map((i) => i.label);
    assert.equal(labels.some((l) => l.indexOf('Title 002') !== -1), false, 'the brief does not show the signed petition');
    assert.equal(labels.length, 2);

    // A GET that starts after the sign is the source of truth and agrees.
    const fresh = (await r.call('citizen', 'alice')).data;
    page.hydrate(fresh);
    assert.deepEqual(page.brief().map((p) => p.id), [uuid(1), uuid(3)]);
  });
}

test('reset clears the signed-ids set: after the reset, a snapshot that lists the petition is applied as returned', () => {
  const page = pageModel()({ dropSignedBriefPetition, filterSignedBriefPetitions });
  const list = [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }];
  page.hydrate({ briefPetitions: list });
  page.signed('a');
  page.hydrate({ briefPetitions: list });
  assert.deepEqual(page.brief().map((p) => p.id), ['b'], 'signed this session: filtered');
  page.reset();
  assert.equal(page.brief(), null);
  assert.equal(page.signedCount(), 0, 'reset clears the set');
  page.hydrate({ briefPetitions: list });
  assert.deepEqual(page.brief().map((p) => p.id), ['a', 'b'], 'after reset the set no longer filters');
  page.hydrate({ briefPetitions: null });
  assert.equal(page.brief(), null, 'null stays null');
  page.hydrate({});
  assert.equal(page.brief(), null, 'a snapshot without the key leaves it alone');
});

test('filterSignedBriefPetitions: removes only signed ids, keeps order, leaves null and unchanged lists alone', () => {
  const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  assert.deepEqual(filterSignedBriefPetitions(list, new Set(['b'])).map((p) => p.id), ['a', 'c']);
  assert.equal(filterSignedBriefPetitions(list, new Set(['zzz'])), list, 'unchanged list keeps its reference');
  assert.equal(filterSignedBriefPetitions(list, new Set()), list);
  assert.equal(filterSignedBriefPetitions(null, new Set(['a'])), null);
});

test('mutants die: hydrate filter, onSigned add, reset clear, helper filter (mutantTree copies only, never lib/)', () => {
  const unit = 'tests/brief-get-race-1710.test.mjs';
  const lib = 'lib/morning-brief-notifications.ts', page = 'app/page.tsx';
  const cases = [
    { file: page, find: "setBriefPetitions(filterSignedBriefPetitions(snapshot.briefPetitions ?? null, signedBriefPetitionIds.current));", replace: 'setBriefPetitions(snapshot.briefPetitions ?? null);', pattern: 'in-flight GET' },
    { file: page, find: 'signedBriefPetitionIds.current.add(petitionId);', replace: '', pattern: 'in-flight GET' },
    { file: page, find: 'setBriefPetitions(null);signedBriefPetitionIds.current.clear();', replace: 'setBriefPetitions(null);', pattern: 'reset clears the signed-ids set' },
    { file: lib, find: 'const kept = list.filter((p) => !signedIds.has(p.id));', replace: 'const kept = list.filter((p) => signedIds.has(p.id));', pattern: 'in-flight GET' },
    { file: lib, find: 'const kept = list.filter((p) => !signedIds.has(p.id));', replace: 'const kept = [...list];', pattern: 'in-flight GET' },
    { file: lib, find: 'if (list === null || signedIds.size === 0) return list;', replace: 'if (signedIds.size === 0) return list;', pattern: 'filterSignedBriefPetitions' },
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
