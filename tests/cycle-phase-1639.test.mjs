/** #1639 (docs politics/elections §9.1 Cycle and calendar): HARIMU_KINDLE_CYCLE_PHASE_ENABLED (GRAY 119, HARIMU_GRAY_PACK_2). The Kindle government read gains `cyclePhase` (Transition, Governing,
 *  Candidacy, Primaries, Campaign, Voting, Certification), derived on read from HARIMU_KINDLE_CYCLE_START_AT with Voting on cycle day 116 = the existing presidential vote open (world day 30 + k x 120).
 *  A label only: no write, no gate. Flag off, no or malformed anchor, before the anchor, or a non-Kindle citizen: no key and no panel line. SQLite + PGlite for the route. Mutants in mutantTree() copies only. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { localRuntime } from './helpers/local-runtime.mjs';
import { componentModule } from './helpers/component-module.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';
import { FLAG_PACKS, FLAG_PACK_BINDINGS } from '../lib/flag-pack.mjs';
import { simulateGovernment } from '../lib/government.ts';
import { KINDLE_CALENDAR, presidentialWindow } from '../lib/election-calendars.ts';
import { KINDLE_CYCLE_PHASE_FLAG, KINDLE_CYCLE_PHASES, cyclePhaseLine, kindleCyclePhase, kindleCyclePhaseEnabled, withCyclePhase } from '../lib/kindle-cycle-phase.ts';

const DAY = 86_400_000, S = 1_760_000_000; // anchor, epoch seconds
const ORIGIN = S * 1000 - 86 * DAY; // cycle day 0 of cycle 0 = voting open (world day 30) minus 116 days
const at = (k, day, ms = 0) => ORIGIN + k * 120 * DAY + day * DAY + ms;
const names = ['Transition', 'Governing', 'Candidacy', 'Primaries', 'Campaign', 'Voting', 'Certification'];

test('pure: every phase boundary, both sides, in a later cycle (day 0-7 Transition, 7-90 Governing, 90-97 Candidacy, 97-101 Primaries, 101-116 Campaign, 116-119 Voting, 119-120 Certification)', () => {
  assert.deepEqual(KINDLE_CYCLE_PHASES.map(p => [p.name, p.from]), [['Transition', 0], ['Governing', 7], ['Candidacy', 90], ['Primaries', 97], ['Campaign', 101], ['Voting', 116], ['Certification', 119]]);
  for (const k of [1, 2, 5]) {
    for (const [i, [name, from]] of KINDLE_CYCLE_PHASES.map(p => [p.name, p.from]).entries()) {
      const prev = names[(i + 6) % 7], nextName = names[(i + 1) % 7], end = i === 6 ? 120 : KINDLE_CYCLE_PHASES[i + 1].from;
      const first = kindleCyclePhase(S, at(k, from)), last = kindleCyclePhase(S, at(k, end, -1));
      assert.equal(first.name, name, `${name} starts at day ${from}`); assert.equal(first.cycleDay, from); assert.equal(first.startedAt, at(k, from));
      assert.equal(first.nextPhase, nextName); assert.equal(first.nextPhaseAt, at(k, end));
      assert.equal(last.name, name, `${name} lasts until day ${end}`); assert.equal(last.cycleDay, end - 1);
      assert.equal(kindleCyclePhase(S, at(k, from, -1)).name, prev, `the ms before ${name} is ${prev}`);
      assert.equal(kindleCyclePhase(S, at(k, end)).name, nextName, `day ${end} is ${nextName}`);
    }
  }
  const mid = kindleCyclePhase(S, at(1, 100, 5000));
  assert.deepEqual(mid, { phase: 'primaries', name: 'Primaries', cycleDay: 100, cycleDays: 120, startedAt: at(1, 97), nextPhase: 'Campaign', nextPhaseAt: at(1, 101) });
});

test('pure: Voting is exactly the presidential vote window (world day 30 + k x 120, 72 hours); Certification is the 24 hours after', () => {
  const cfg = { HARIMU_KINDLE_CYCLE_START_AT: String(S) };
  for (const k of [0, 1, 2]) {
    const w = presidentialWindow(cfg, S + (30 + k * 120) * 86400 + 5);
    assert.ok(w); const opens = w.opensAt * 1000, closes = w.closesAt * 1000;
    assert.equal(kindleCyclePhase(S, opens).name, 'Voting'); assert.equal(kindleCyclePhase(S, opens - 1).name, 'Campaign');
    assert.equal(kindleCyclePhase(S, closes - 1).name, 'Voting'); assert.equal(kindleCyclePhase(S, closes).name, 'Certification');
    assert.equal(kindleCyclePhase(S, closes + DAY - 1).name, 'Certification'); assert.equal(kindleCyclePhase(S, closes + DAY).name, 'Transition');
    assert.equal(kindleCyclePhase(S, opens).cycleDay, 116);
  }
  assert.equal(KINDLE_CALENDAR.voteHours, 72);
});

test('pure: the founding cycle is derived the same way; no, malformed or reached-late anchors give nothing', () => {
  assert.equal(kindleCyclePhase(S, S * 1000 - 1), null, 'before the anchor');
  assert.equal(kindleCyclePhase(S, 0), null);
  const first = kindleCyclePhase(S, S * 1000);
  assert.deepEqual([first.name, first.cycleDay, first.nextPhase, first.nextPhaseAt], ['Governing', 86, 'Candidacy', at(0, 90)], 'the anchor itself is cycle day 86');
  assert.equal(kindleCyclePhase(S, at(0, 90)).name, 'Candidacy'); assert.equal(kindleCyclePhase(S, at(0, 97)).name, 'Primaries'); assert.equal(kindleCyclePhase(S, at(0, 101)).name, 'Campaign');
  assert.equal(kindleCyclePhase(S, at(0, 116)).name, 'Voting');
  for (const bad of [null, 0, -5, 1.5, NaN, Number.MAX_SAFE_INTEGER]) assert.equal(kindleCyclePhase(bad, at(1, 10)), null, String(bad));
  for (const now of [NaN, 1.5, Infinity, null, undefined]) assert.equal(kindleCyclePhase(S, now), null, String(now));
});

test('copy: phase names are the docs\' own; one new proposal sentence with the derived day, the 120-day cycle and the next phase date', () => {
  assert.equal(cyclePhaseLine(kindleCyclePhase(S, at(1, 100))), 'Election cycle: Primaries, cycle day 100 of 120. Campaign begins ' + new Date(at(1, 101)).toISOString().slice(0, 16).replace('T', ' ') + ' UTC.');
  for (const day of [0, 7, 90, 97, 101, 116, 119]) assert.match(cyclePhaseLine(kindleCyclePhase(S, at(1, day))), new RegExp(`^Election cycle: ${names[[0, 7, 90, 97, 101, 116, 119].indexOf(day)]}, cycle day ${day} of 120\\. `));
});

test('wrapper: flag off, non-Kindle or no phase returns the same object; on adds one key with the proposal line', () => {
  const kindle = { nationId: 'kindle', x: 1 }, now = at(1, 100) / 1000;
  const on = { HARIMU_KINDLE_CYCLE_PHASE_ENABLED: 'true', HARIMU_KINDLE_CYCLE_START_AT: String(S) };
  assert.equal(withCyclePhase(kindle, {}, now), kindle); assert.equal(withCyclePhase(kindle, { ...on, HARIMU_KINDLE_CYCLE_PHASE_ENABLED: 'false' }, now), kindle);
  assert.equal(withCyclePhase({ nationId: 'korund' }, on, now).cyclePhase, undefined); assert.equal(withCyclePhase(null, on, now), null);
  for (const anchor of [undefined, '', 'abc', '0', '-1', '1.5', '1'.repeat(13)]) assert.equal(withCyclePhase(kindle, { ...on, HARIMU_KINDLE_CYCLE_START_AT: anchor }, now), kindle, String(anchor));
  assert.equal(withCyclePhase(kindle, on, S - 1), kindle, 'before the anchor');
  const out = withCyclePhase(kindle, on, now);
  assert.notEqual(out, kindle); assert.equal(kindle.cyclePhase, undefined, 'the input is not mutated'); assert.equal(out.x, 1);
  assert.deepEqual(out.cyclePhase, { ...kindleCyclePhase(S, now * 1000), line: cyclePhaseLine(kindleCyclePhase(S, now * 1000)), proposal: true });
  assert.equal(kindleCyclePhaseEnabled({ HARIMU_GRAY_PACK_2: JSON.stringify({ HARIMU_KINDLE_CYCLE_PHASE_ENABLED: 'true' }) }), true, 'read out of the second GRAY binding');
  for (const off of [undefined, null, {}, { HARIMU_KINDLE_CYCLE_PHASE_ENABLED: 'TRUE' }, { HARIMU_GRAY_PACK_2: '{bad' }]) assert.equal(kindleCyclePhaseEnabled(off), false);
});

test('flag: GRAY 119 appended at the tip of the registry and of HARIMU_GRAY_PACK_2; preview on, production off', () => {
  assert.equal(KINDLE_CYCLE_PHASE_FLAG, 'HARIMU_KINDLE_CYCLE_PHASE_ENABLED');
  const reg = FLAG_PACKS.HARIMU_GRAY_PACK;
  assert.equal(reg.indexOf(KINDLE_CYCLE_PHASE_FLAG), reg.lastIndexOf(KINDLE_CYCLE_PHASE_FLAG)); assert.ok(reg.indexOf(KINDLE_CYCLE_PHASE_FLAG) > reg.indexOf('HARIMU_KINDLE_TERM_LIMIT_ENABLED'));
  assert.ok(FLAG_PACK_BINDINGS.HARIMU_GRAY_PACK_2.includes(KINDLE_CYCLE_PHASE_FLAG)); assert.ok(!FLAG_PACK_BINDINGS.HARIMU_GRAY_PACK.includes(KINDLE_CYCLE_PHASE_FLAG));
  for (const [file, want] of [['wrangler.jsonc', 'true'], ['wrangler.prod.jsonc', 'false']]) {
    const text = readFileSync(file, 'utf8'), i = text.indexOf('"HARIMU_GRAY_PACK_2"');
    assert.ok(i > 0 && text.indexOf(`"${KINDLE_CYCLE_PHASE_FLAG}": "${want}"`) > i, `${file} has it inside HARIMU_GRAY_PACK_2`);
  }
});

const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];
for (const backend of backends) {
  test(`government read (${backend}): flag off is no key; on, the phase from the anchor on the read's own clock; no anchor, before the anchor and non-Kindle have no key`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    const gov = async () => (await r.call('citizen', 'alice')).data.government;
    const nowS = Math.floor(r.now / 1000), anchor = nowS - 10 * 86400; // read time = cycle day 96 (anchor is day 86)
    r.setFixtureEnv('HARIMU_KINDLE_CYCLE_START_AT', String(anchor));
    assert.equal('cyclePhase' in await gov(), false, 'flag off');
    r.setFixtureEnv('HARIMU_KINDLE_CYCLE_PHASE_ENABLED', 'false'); assert.equal('cyclePhase' in await gov(), false);
    r.setFixtureEnv('HARIMU_KINDLE_CYCLE_PHASE_ENABLED', 'true');
    const g = await gov(); const p = g.cyclePhase;
    assert.deepEqual([p.name, p.cycleDay, p.cycleDays, p.nextPhase, p.proposal], ['Candidacy', 96, 120, 'Primaries', true]);
    assert.equal(p.nextPhaseAt, anchor * 1000 + 11 * DAY); assert.equal(p.startedAt, anchor * 1000 + 4 * DAY);
    assert.match(p.line, /^Election cycle: Candidacy, cycle day 96 of 120\. Primaries begins \d{4}-\d\d-\d\d \d\d:\d\d UTC\.$/);
    assert.deepEqual(Object.keys(g.cyclePhase).sort(), ['cycleDay', 'cycleDays', 'line', 'name', 'nextPhase', 'nextPhaseAt', 'phase', 'proposal', 'startedAt']);
    r.setFixtureEnv('HARIMU_KINDLE_CYCLE_START_AT', String(nowS + 5)); assert.equal('cyclePhase' in await gov(), false, 'before the anchor');
    for (const bad of [undefined, 'soon', '0']) { r.setFixtureEnv('HARIMU_KINDLE_CYCLE_START_AT', bad); assert.equal('cyclePhase' in await gov(), false, `anchor ${bad}`); }
    r.setFixtureEnv('HARIMU_KINDLE_CYCLE_START_AT', String(anchor));
    r.setNow(r.now + 20 * DAY); const later = (await gov()).cyclePhase; assert.deepEqual([later.name, later.cycleDay], ['Voting', 116], 'the read clock moves the phase');
    await r.db.prepare("UPDATE citizens SET nation_id='korund' WHERE clerk_user_id='alice'").run();
    assert.equal('cyclePhase' in await gov(), false, 'Kindle only');
  });
}

test('flag off the rest of the payload is byte-identical (key absent); panel: the phase line only with the key, Kindle only', async () => {
  const { LeaderPanel } = await import(await componentModule(fileURLToPath(new URL('../app/leader-panel.tsx', import.meta.url))));
  const snap = nationId => simulateGovernment({ nationId, availableBudgetMinor: 0, foodSecurity: 35, petitionCounts: {} });
  const html = (nationId, extra) => renderToStaticMarkup(React.createElement(LeaderPanel, { snapshot: { ...snap(nationId), ...extra } }));
  const none = html('kindle', {});
  assert.doesNotMatch(none, /Election cycle phase|Election cycle:/);
  const cyclePhase = { ...kindleCyclePhase(S, at(1, 116)), line: cyclePhaseLine(kindleCyclePhase(S, at(1, 116))), proposal: true };
  const withKey = html('kindle', { cyclePhase });
  assert.match(withKey, /aria-label="Election cycle phase"[^>]*>Election cycle: Voting, cycle day 116 of 120\. Certification begins /);
  assert.equal(withKey.replace(/<p role="status" aria-label="Election cycle phase">.*?<\/p>/, ''), none, 'the line is the only difference');
  assert.doesNotMatch(html('korund', { cyclePhase }), /Election cycle:/, 'Kindle only');
  assert.equal(readFileSync('app/api/citizen/route.ts', 'utf8').match(/withCyclePhase\(await withPresidentialTerms\(database/g).length, 3, 'all three government responses');
});

test('mutants die: flag, nation, anchor offset, every boundary, cycle length, before-anchor, next-phase, payload and panel (mutantTree copies only, never lib/)', () => {
  const L = 'lib/kindle-cycle-phase.ts', P = 'app/leader-panel.tsx', R = 'app/api/citizen/route.ts', U = 'pure:|copy:|wrapper:', G = 'government read|flag off the rest';
  const cases = [
    { file: L, find: '!kindleCyclePhaseEnabled(env)', replace: 'false', pattern: U + '|' + G },
    { file: L, find: "snapshot.nationId !== 'kindle' || ", replace: '', pattern: U + '|' + G },
    { file: L, find: '(KINDLE_CALENDAR.foundingElectionDay - VOTING_DAY)', replace: '(KINDLE_CALENDAR.foundingElectionDay - VOTING_DAY + 1)', pattern: 'pure:' },
    { file: L, find: "name: 'Governing', from: 7", replace: "name: 'Governing', from: 8", pattern: 'pure:' },
    { file: L, find: "name: 'Candidacy', from: 90", replace: "name: 'Candidacy', from: 89", pattern: 'pure:' },
    { file: L, find: "name: 'Primaries', from: 97", replace: "name: 'Primaries', from: 98", pattern: 'pure:' },
    { file: L, find: "name: 'Campaign', from: 101", replace: "name: 'Campaign', from: 100", pattern: 'pure:' },
    { file: L, find: 'const VOTING_DAY = CYCLE_DAYS - KINDLE_CALENDAR.voteHours / 24 - 1;', replace: 'const VOTING_DAY = CYCLE_DAYS - KINDLE_CALENDAR.voteHours / 24;', pattern: 'pure:' },
    { file: L, find: "from: VOTING_DAY + KINDLE_CALENDAR.voteHours / 24 }", replace: "from: VOTING_DAY + KINDLE_CALENDAR.voteHours / 24 + 1 }", pattern: 'pure:' },
    { file: L, find: 'nowMs < startMs', replace: 'nowMs < startMs - 1', pattern: 'pure:' },
    { file: L, find: 'nowMs < startMs', replace: 'false', pattern: 'pure:|wrapper:' },
    { file: L, find: 'KINDLE_CYCLE_PHASES[i].from * DAY_MS > at', replace: 'KINDLE_CYCLE_PHASES[i].from * DAY_MS >= at', pattern: 'pure:' },
    { file: L, find: '(next.from === 0 ? CYCLE_DAYS : next.from)', replace: 'next.from', pattern: 'pure:' },
    { file: L, find: 'const at = (nowMs - originMs) % cycleMs;', replace: 'const at = (nowMs - originMs) % (cycleMs + DAY_MS);', pattern: 'pure:' },    { file: L, find: 'cycleDay: Math.floor(at / DAY_MS)', replace: 'cycleDay: Math.round(at / DAY_MS)', pattern: 'pure:' },
    { file: L, find: 'kindleCycleStartAt(env as', replace: 'kindleCycleStartAt({ HARIMU_KINDLE_CYCLE_START_AT: "1760000000" } as', pattern: U + '|' + G },
    { file: L, find: 'proposal: true as const', replace: 'proposal: false as never', pattern: U + '|' + G },
    { file: L, find: 'nowSeconds * 1000', replace: 'nowSeconds', pattern: U + '|' + G },
    { file: P, find: "{snapshot.cyclePhase && snapshot.nationId==='kindle' &&", replace: '{snapshot.cyclePhase &&', pattern: 'flag off the rest' },
    { file: R, find: 'withCyclePhase(await withPresidentialTerms(database, await withHoarvaleBills(database, await withPolicyLedger(database, governmentRead', replace: '(await withPresidentialTerms(database, await withHoarvaleBills(database, await withPolicyLedger(database, governmentRead', pattern: 'flag off the rest' },
  ];
  const previous = process.env.HARIMU_MUTANT_BACKENDS; process.env.HARIMU_MUTANT_BACKENDS = 'sqlite';
  const tree = mutantTree();
  try {
    for (const c of cases) {
      const restore = tree.mutate(c.file, c.find, c.replace);
      try {
        const result = tree.run(['tests/cycle-phase-1639.test.mjs'], c.pattern);
        assert.notEqual(result.status, 0, `mutant survived (${c.file}: ${c.replace.slice(0, 70)}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
  } finally { tree.close(); if (previous === undefined) delete process.env.HARIMU_MUTANT_BACKENDS; else process.env.HARIMU_MUTANT_BACKENDS = previous; }
});
