/** #1683 (docs §9.1, follow-up to #1681): the Kindle Morning brief Notifications section also lists the Assembly mid-term ballot.
 *  Flag HARIMU_KINDLE_BRIEF_ASSEMBLY_BALLOT_ENABLED (GRAY 138, dense index 137, pack length 138, preview true, prod false). Not GRAY 125.
 *  #1760 took GRAY 137 (HARIMU_REALTIME_WORLD_ENABLED, dense index 136). This flag is the next free slot.
 *  Shown only while that flag is on, the Notifications section is on, the citizen is Kindle, and the assembly read is open, privacyReady and not voted.
 *  Label is the Assembly panel heading. Detail is the existing "Ballot open". Target is Government. A failed or missing read lists nothing.
 *  GET /api/citizen gains a read-only assembly key for Kindle when the flag is on, and omits it with no extra read when the flag is off or the citizen is not Kindle.
 *  Pins by indexOf. Mutants run in mutantTree() copies only. The baseline accepts Node 22's "# pass N" and Node 24's "ℹ pass N". */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { FLAG_PACKS } from '../lib/flag-pack.mjs';
import { briefSectionsFor, morningBriefSections } from '../lib/morning-brief.ts';
import { BRIEF_ASSEMBLY_BALLOT_FLAG, briefAssemblyBallotEnabled, briefAssemblyBallotTitle, briefBallotTitle, briefNotifications } from '../lib/morning-brief-notifications.ts';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';

const FLAG = 'HARIMU_KINDLE_BRIEF_ASSEMBLY_BALLOT_ENABLED';
const DISTRICT_SQL = "SELECT home_city_id FROM citizen_city_locations WHERE user_id=? AND nation_id='kindle'";
const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const open = { id: 'kindle-assembly-midterm-1', status: 'open', privacyReady: true, voted: false };
const presidential = { id: 'kindle-presidential-1', status: 'open', privacyReady: true, voted: false };
const now = new Date(2026, 11, 10, 8, 0).getTime();
const kindle = (assemblyEnabled, assembly, election = null) => briefNotifications({ nationId: 'kindle', petitions: null, election, assemblyEnabled, assembly });

test('GRAY 138 registry: dense index 137, pack length 138, preview true, production false, and square purchase stays false', () => {
  assert.equal(BRIEF_ASSEMBLY_BALLOT_FLAG, FLAG);
  const gray = FLAG_PACKS.HARIMU_GRAY_PACK;
  assert.equal(gray.indexOf(FLAG), 137, 'GRAY 138 is zero-based index 137');
  assert.equal(gray.length, 140); // #1727 item (c) GRAY 139 at index 138, then slice 2 GRAY 140 at index 139
  assert.equal(gray.indexOf('HARIMU_REALTIME_WORLD_ENABLED'), 136, '#1760 keeps GRAY 137');
  assert.equal(gray.indexOf('HARIMU_HTTP_ERROR_ENVELOPE_ENABLED'), 135, '#1757 keeps GRAY 136');
  assert.equal(gray.indexOf('HARIMU_CITY_ID_SUMMARY_ENABLED'), 134, '#1753 keeps GRAY 135');
  assert.ok(gray.indexOf(FLAG) > gray.indexOf('HARIMU_REALTIME_WORLD_ENABLED'), 'after #1760');
  assert.ok(gray.indexOf(FLAG) > gray.indexOf('HARIMU_KINDLE_BRIEF_NOTIFICATIONS_ENABLED'), 'not riding GRAY 125');
  assert.equal(gray.indexOf(FLAG), gray.lastIndexOf(FLAG));
  assert.ok(gray.indexOf(FLAG) >= 90, 'pack 2 side of GRAY_PACK_SPLIT');
  const preview = read('wrangler.jsonc'), prod = read('wrangler.prod.jsonc');
  assert.notEqual(preview.indexOf(`"${FLAG}": "true"`), -1);
  assert.equal(preview.indexOf(`"${FLAG}": "false"`), -1);
  assert.notEqual(prod.indexOf(`"${FLAG}": "false"`), -1, 'prod stays dark');
  assert.equal(prod.indexOf(`"${FLAG}": "true"`), -1);
  assert.notEqual(preview.indexOf('"HARIMU_SQUARE_PURCHASE_ENABLED": "false"'), -1);
  assert.notEqual(prod.indexOf('"HARIMU_SQUARE_PURCHASE_ENABLED": "false"'), -1);
  assert.equal(briefAssemblyBallotEnabled({ [FLAG]: 'true' }), true);
  assert.equal(briefAssemblyBallotEnabled({ [FLAG]: 'false' }), false);
  assert.equal(briefAssemblyBallotEnabled({}), false);
  assert.equal(briefAssemblyBallotEnabled({ HARIMU_GRAY_PACK_2: JSON.stringify({ [FLAG]: 'true' }) }), true, 'read out of the second GRAY binding');
  const explainer = read('lib/assembly-copy.ts');
  const explainerAt = explainer.indexOf('export const ballotExplainer=');
  assert.notEqual(explainerAt, -1);
  const heading = /title:'([^']*)'/.exec(explainer.slice(explainerAt));
  assert.equal(briefAssemblyBallotTitle, heading[1], 'the brief uses the Assembly panel heading, not new copy');
  assert.notEqual(read('app/assembly-ballot.tsx').indexOf('<h3>{ballotExplainer.title}</h3>'), -1, 'the panel heading is that same text');
  assert.notEqual(read('lib/morning-brief-notifications.ts').indexOf(`briefAssemblyBallotTitle = '${heading[1]}'`), -1);
});

test('assembly ballot item lists one only when open, privacyReady and not voted, and lists none otherwise', () => {
  assert.deepEqual(kindle(true, open).ballots, [{ id: open.id, title: briefAssemblyBallotTitle }]);
  assert.deepEqual(kindle(true, { ...open, status: 'waiting' }).ballots, [], 'status waiting');
  assert.deepEqual(kindle(true, { ...open, status: 'closed' }).ballots, [], 'status closed');
  assert.deepEqual(kindle(true, { ...open, privacyReady: false }).ballots, [], 'privacy not ready');
  assert.deepEqual(kindle(true, { ...open, voted: true }).ballots, [], 'already voted');
  assert.deepEqual(kindle(true, null).ballots, [], 'missing read');
  assert.deepEqual(kindle(true, undefined).ballots, [], 'missing read');
  assert.deepEqual(kindle(false, open).ballots, [], 'flag off');
  assert.deepEqual(kindle(undefined, open).ballots, [], 'flag unset');
  assert.deepEqual(kindle(false, open, presidential), briefNotifications({ nationId: 'kindle', petitions: null, election: presidential }), 'flag off leaves the presidential item unchanged');
  for (const nationId of ['korund', 'aurelle']) assert.deepEqual(briefNotifications({ nationId, petitions: null, election: presidential, assemblyEnabled: true, assembly: open }).ballots, [], nationId);
  const base = { capacity: 12, now, food: 2, nationId: 'kindle' };
  const both = briefSectionsFor(base, { enabled: true, nationId: 'kindle', petitions: null, election: presidential, assemblyEnabled: true, assembly: open });
  const items = both[both.map((s) => s.id).indexOf('notifications')].items;
  assert.deepEqual(items.map((i) => i.id), [`ballot:${presidential.id}`, `ballot:${open.id}`]);
  assert.deepEqual(items.map((i) => i.label), [briefBallotTitle, 'The mid-term Assembly election']);
  assert.deepEqual(items.map((i) => i.detail), ['Ballot open', 'Ballot open']);
  assert.deepEqual(items.map((i) => i.target), ['government', 'government']);
  const notificationsOff = briefSectionsFor(base, { enabled: false, nationId: 'kindle', petitions: null, election: presidential, assemblyEnabled: true, assembly: open });
  assert.equal(JSON.stringify(notificationsOff), JSON.stringify(morningBriefSections(base)), 'Notifications section off: no assembly item, brief unchanged');
  assert.equal(notificationsOff.map((s) => s.id).indexOf('notifications'), -1);
});

const addedQueries = (on, off) => {
  const left = [...on];
  for (const query of off) { const at = left.indexOf(query); if (at !== -1) left.splice(at, 1); }
  return left;
};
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
const withoutAssembly = (data) => {
  const copy = JSON.parse(JSON.stringify(data));
  delete copy.assembly;
  if (copy.flags) delete copy.flags.briefAssemblyBallot;
  return JSON.stringify(copy);
};

for (const backend of backends) {
  test(`citizen snapshot: assembly is present for Kindle when the flag is on, and absent with zero extra DB reads when off (${backend})`, async (t) => {
    const r = await localRuntime({ backend });
    t.after(() => r.close());
    r.setNow(now);
    const unset = await snapshot(r, 'kindle');
    r.setFixtureEnv(FLAG, 'false');
    const off = await snapshot(r, 'kindle');
    assert.equal('assembly' in off.data, false);
    assert.equal('assembly' in unset.data, false);
    assert.equal('briefAssemblyBallot' in off.data.flags, false);
    assert.equal('briefAssemblyBallot' in unset.data.flags, false);
    assert.equal(off.json, unset.json, 'flag unset and false: identical JSON');
    assert.deepEqual(off.seen, unset.seen, 'flag unset and false: identical queries');
    assert.equal(addedQueries(off.seen, unset.seen).length, 0, 'zero extra DB reads');
    r.setFixtureEnv(FLAG, 'true');
    const on = await snapshot(r, 'kindle');
    const assembly = await r.importModule('lib/assembly.ts');
    const direct = await assembly.readAssembly(r.db, 'alice', Math.floor(r.now / 1000), assembly.assemblyScope({}), assembly.assemblyTiming({}));
    assert.deepEqual(on.data.assembly, { id: direct.id, status: direct.status, privacyReady: direct.privacyReady, voted: direct.voted });
    assert.deepEqual(Object.keys(on.data.assembly).sort(), ['id', 'privacyReady', 'status', 'voted']);
    assert.equal(on.data.flags.briefAssemblyBallot, true);
    assert.equal(withoutAssembly(on.data), withoutAssembly(off.data), 'nothing else in the snapshot changes');
    const added = addedQueries(on.seen, off.seen);
    assert.equal(added.length, 1, 'exactly one extra read');
    assert.notEqual(added[0].indexOf(DISTRICT_SQL), -1, 'the extra read is the Assembly district read');
    assert.equal(added[0].indexOf('INSERT'), -1);
    assert.equal(added[0].indexOf('UPDATE'), -1);
  });

  test(`citizen snapshot: Korund and Aurelle have no assembly key and no extra reads (${backend})`, async (t) => {
    const r = await localRuntime({ backend });
    t.after(() => r.close());
    r.setNow(now);
    for (const nation of ['korund', 'aurelle']) {
      r.setFixtureEnv(FLAG, 'false');
      const off = await snapshot(r, nation);
      r.setFixtureEnv(FLAG, 'true');
      const on = await snapshot(r, nation);
      assert.equal('assembly' in on.data, false, nation);
      assert.equal('briefAssemblyBallot' in on.data.flags, false, nation);
      assert.equal(on.json, off.json, `${nation} snapshot byte-identical`);
      assert.deepEqual(on.seen, off.seen, `${nation} queries identical`);
      assert.equal(addedQueries(on.seen, off.seen).filter((q) => q.indexOf(DISTRICT_SQL) !== -1).length, 0, nation);
    }
  });
}

test('page wiring: the snapshot flag and assembly key reach the brief, and a vote updates it through onSnapshot', () => {
  const page = read('app/page.tsx');
  const at = (text) => { const i = page.indexOf(text); assert.notEqual(i, -1, text); return i; };
  const set = at('setBriefAssemblyBallotFlag(snapshot.flags?.briefAssemblyBallot === true)');
  assert.ok(set > at('setBriefNotificationsFlag(snapshot.flags?.briefNotifications === true)'), 'read beside the other snapshot flags');
  assert.ok(at("if ('assembly' in snapshot) setAssembly(snapshot.assembly ?? null);") > at("if ('election' in snapshot)setElection(snapshot.election??null);"));
  assert.ok(at('setAssembly(null)') > page.indexOf('setElection(null)'), 'a new citizen does not keep the previous assembly read');
  const use = at('assemblyEnabled: briefAssemblyBallotFlag, assembly }');
  assert.ok(use > at('petitions: collectivePetitions, briefPetitions, election,'), 'the page passes the flag and the snapshot to the one brief call');
  assert.equal(page.split('briefSectionsFor(').length - 1, 1, 'one call site');
  const vote = at('onSnapshot={setAssembly}');
  assert.ok(vote > at('<AssemblyBallot'), 'the panel reports its snapshot, including a vote, the way the presidential ballot does');
  assert.equal(page.indexOf("fetch('/api/assembly'"), -1, 'the brief adds no fetch of its own');
  const panel = read('app/assembly-ballot.tsx');
  const loadReport = 'setSnapshot(null); return; } const data = await response.json() as Snapshot; setSnapshot(data); callback.current?.(data);';
  const voteReport = "if (!response.ok) throw new Error(data.error ?? 'Ballot could not be confirmed.');\n      setSnapshot(data); callback.current?.(data);";
  assert.notEqual(panel.indexOf(loadReport), -1, 'a successful load reports the snapshot');
  assert.notEqual(panel.indexOf(voteReport), -1, 'a successful vote reports the snapshot');
  assert.equal(panel.split('callback.current?.(data)').length - 1, 2, 'dropping either report leaves only one call');
  const route = read('app/api/citizen/route.ts');
  assert.notEqual(route.indexOf("const assemblyBriefOn = briefAssemblyBallotEnabled(env) && profile?.nation_id === 'kindle';"), -1);
  assert.notEqual(route.indexOf('assemblyBriefOn ? readAssembly('), -1);
  assert.notEqual(route.indexOf('...(assemblyRead ? { assembly: { id: assemblyRead.id, status: assemblyRead.status, privacyReady: assemblyRead.privacyReady, voted: assemblyRead.voted } } : {})'), -1);
  assert.notEqual(route.indexOf('...(assemblyBriefOn ? { briefAssemblyBallot: true } : {})'), -1);
});

test('mutants die: each ballot condition, the Kindle gate, the flag gate, the snapshot read and onSnapshot (mutantTree copies only, never lib/)', () => {
  const unit = 'tests/morning-brief-assembly-ballot-1683.test.mjs';
  const lib = 'lib/morning-brief-notifications.ts', route = 'app/api/citizen/route.ts', page = 'app/page.tsx';
  const cases = [
    { file: lib, find: "a.status === 'open' && ", replace: '', pattern: 'assembly ballot item' },
    { file: lib, find: 'a.privacyReady === true && ', replace: '', pattern: 'assembly ballot item' },
    { file: lib, find: 'a.voted === false', replace: 'true', pattern: 'assembly ballot item' },
    { file: lib, find: "input.nationId !== 'kindle'", replace: 'false', pattern: 'assembly ballot item' },
    { file: lib, find: 'input.assemblyEnabled === true', replace: 'true', pattern: 'assembly ballot item' },
    { file: route, find: 'briefAssemblyBallotEnabled(env) && ', replace: '', pattern: 'zero extra DB reads' },
    { file: route, find: "&& profile?.nation_id === 'kindle'; // #1683", replace: '; // #1683', pattern: 'no assembly key' },
    { file: page, find: 'onSnapshot={setAssembly}', replace: '', pattern: 'page wiring' },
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
