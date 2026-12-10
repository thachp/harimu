/** #1720 (docs politics/elections §9.1: Candidacy days 90-97, Primaries days 97-101, Campaign days 101-116): HARIMU_KINDLE_CYCLE_CALENDAR_ENABLED (GRAY 130, HARIMU_GRAY_PACK_2).
 *  The Kindle government read gains `cycleCalendar: { phases: [{ key, name, at }] }` (UTC ms): the next Candidacy, Primaries and Campaign starts strictly after now, from the #1639 phase table,
 *  and the civic deadlines list gains "Candidacy opens", "Primaries open" and "Campaign begins". Flag off, a non-Kindle citizen, a held or malformed anchor or a bad clock: no key, no row, the same SQL.
 *  Display only, no read and no write. Tier S: no mutants. SQLite + PGlite for the route. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { localRuntime } from './helpers/local-runtime.mjs';
import { FLAG_PACKS, FLAG_PACK_BINDINGS } from '../lib/flag-pack.mjs';
import { governmentDeadlineRows } from '../lib/government-deadlines.ts';
import { kindleCyclePhase } from '../lib/kindle-cycle-phase.ts';
import { KINDLE_CYCLE_CALENDAR_FLAG, kindleCycleCalendarEnabled, cycleCalendarPhases as phases, withCycleCalendar as wrap } from '../lib/kindle-cycle-calendar.ts';

const DAY = 86400, S = 1_792_368_000, EVERY = 120 * DAY, LABELS = ['Candidacy opens', 'Primaries open', 'Campaign begins'];
const on = { HARIMU_KINDLE_CYCLE_CALENDAR_ENABLED: 'true', HARIMU_KINDLE_CYCLE_START_AT: String(S) };
const kindle = { nationId: 'kindle', x: 1 };
// The founding cycle's day 0 is S - 86 days (Voting is cycle day 116 = world day 30), so Candidacy (day 90) is S + 4 d, Primaries (day 97) S + 11 d, Campaign (day 101) S + 15 d, then every 120 days.
const at = (now, anchor = S) => phases(anchor, now * 1000)?.map(p => p.at / 1000);
const want = (c, p, g) => [S + c * DAY, S + p * DAY, S + g * DAY];

test('pure: the three next starts, in cycle order, on both sides of every boundary and in every phase', () => {
  assert.deepEqual(phases(S, S * 1000).map(p => [p.key, p.name]), [['candidacy', 'Candidacy'], ['primaries', 'Primaries'], ['campaign', 'Campaign']]);
  assert.deepEqual(at(S), want(4, 11, 15), 'at the anchor (Governing)');
  assert.deepEqual(at(S + 4 * DAY - 1), want(4, 11, 15), 'one second before Candidacy');
  assert.deepEqual(at(S + 4 * DAY), want(124, 11, 15), 'the Candidacy instant: its own row is the following cycle (strictly after now)');
  assert.deepEqual(at(S + 11 * DAY - 1), want(124, 11, 15), 'last second of Candidacy');
  assert.deepEqual(at(S + 11 * DAY), want(124, 131, 15), 'the Primaries instant');
  assert.deepEqual(at(S + 15 * DAY - 1), want(124, 131, 15), 'last second of Primaries');
  assert.deepEqual(at(S + 15 * DAY), want(124, 131, 135), 'the Campaign instant');
  assert.deepEqual(at(S + 30 * DAY - 1), want(124, 131, 135), 'last second of Campaign');
  for (const now of [S + 30 * DAY, S + 32 * DAY, S + 33 * DAY, S + 34 * DAY, S + 40 * DAY, S + 123 * DAY]) assert.deepEqual(at(now), want(124, 131, 135), `Voting, Certification, Transition and Governing: ${(now - S) / DAY} d`);
  assert.deepEqual(at(S + 130 * DAY), want(244, 131, 135), 'inside the second cycle\'s Candidacy');
  assert.deepEqual(at(S + 7 * EVERY + 20 * DAY), [S + 7 * EVERY + 124 * DAY, S + 7 * EVERY + 131 * DAY, S + 7 * EVERY + 135 * DAY], 'a late cycle (seven wraps)');
});

test('pure: every row is strictly after now, within one cycle, and matches the #1639 next phase wherever that phase has a row', () => {
  const labelOf = { Candidacy: 'candidacy', Primaries: 'primaries', Campaign: 'campaign' };
  for (let now = S; now < S + 2 * EVERY + 3 * DAY; now += 17 * 3600 + 5) {
    const rows = phases(S, now * 1000); assert.equal(rows.length, 3, `${now}`);
    for (const row of rows) assert.ok(row.at > now * 1000 && row.at <= (now + EVERY) * 1000, `${row.key} at ${now}`);
    const phase = kindleCyclePhase(S, now * 1000), key = labelOf[phase.nextPhase];
    if (key) assert.equal(rows.find(row => row.key === key).at, phase.nextPhaseAt, `agrees with cyclePhase.nextPhaseAt at ${now}`);
  }
});

test('pure: a held, malformed or not-yet-reached anchor and a bad clock give nothing', () => {
  for (const bad of [null, undefined, 0, -5, 1.5, NaN, Infinity]) assert.equal(phases(bad, S * 1000), null, String(bad));
  assert.equal(phases(S, (S - 1) * 1000), null, 'one second before the anchor');
  for (const bad of [NaN, Infinity, 1.5, undefined, null]) assert.equal(phases(S, bad), null, String(bad));
  assert.equal(phases(S, Number.MAX_SAFE_INTEGER - 5), null, 'an instant whose next start is not a safe integer');
});

test('pure: the wrapper adds one key for Kindle only; flag off, other nations, null and a bad anchor or clock return the same object', () => {
  const now = S + 12 * DAY, out = wrap(kindle, on, now);
  assert.notEqual(out, kindle); assert.deepEqual(out, { nationId: 'kindle', x: 1, cycleCalendar: { phases: phases(S, now * 1000) } }); assert.equal('cycleCalendar' in kindle, false, 'input not mutated');
  for (const off of [undefined, null, {}, { ...on, HARIMU_KINDLE_CYCLE_CALENDAR_ENABLED: 'false' }, { ...on, HARIMU_KINDLE_CYCLE_CALENDAR_ENABLED: 'TRUE' }, { HARIMU_KINDLE_CYCLE_START_AT: String(S) }]) assert.equal(wrap(kindle, off, now), kindle, JSON.stringify(off));
  for (const nation of ['korund', 'aurelle', 'ilmar', '']) { const other = { nationId: nation }; assert.equal(wrap(other, on, now), other, nation); }
  assert.equal(wrap(null, on, now), null);
  for (const raw of [undefined, '', 'soon', '0', '-5', '1.5', '1234567890123']) assert.equal(wrap(kindle, { ...on, HARIMU_KINDLE_CYCLE_START_AT: raw }, now), kindle, `anchor ${raw}`);
  assert.equal(wrap(kindle, on, S - 1), kindle, 'before the anchor'); assert.equal(wrap(kindle, on, NaN), kindle, 'bad clock');
  assert.equal(kindleCycleCalendarEnabled({ HARIMU_GRAY_PACK_2: JSON.stringify({ HARIMU_KINDLE_CYCLE_CALENDAR_ENABLED: 'true' }) }), true, 'read out of the second GRAY binding');
});

test('pure: the deadlines list gets the three labelled rows after the Presidential vote row, deduped, and none without the key or with an unsafe instant', () => {
  const t = (S + 4 * DAY) * 1000, cycleCalendar = { phases: [{ key: 'candidacy', name: 'Candidacy', at: t }, { key: 'primaries', name: 'Primaries', at: t + 1 }, { key: 'campaign', name: 'Campaign', at: t + 2 }] };
  assert.deepEqual(governmentDeadlineRows({ cycleCalendar }), LABELS.map((label, i) => ({ label, at: t + i })));
  const all = governmentDeadlineRows({ electionClock: { nextBallotNightAt: t + 3, termEndsAt: t + 4, termDays: 120, maxConsecutiveTerms: 2 }, assemblyDeadline: { nextAt: t + 5 }, presidentialDeadline: { nextAt: t + 6 }, cycleCalendar }).map(row => row.label);
  assert.deepEqual(all, ['Ballot Night', 'Presidential term end', 'Mid-term Assembly election', 'Presidential vote', ...LABELS]);
  assert.deepEqual(governmentDeadlineRows({}), []); assert.deepEqual(governmentDeadlineRows({ cycleCalendar: { phases: [] } }), []);
  assert.deepEqual(governmentDeadlineRows({ cycleCalendar: { phases: [{ ...cycleCalendar.phases[0], at: NaN }, { ...cycleCalendar.phases[1], at: undefined }, cycleCalendar.phases[2]] } }), [{ label: 'Campaign begins', at: t + 2 }]);
  assert.deepEqual(governmentDeadlineRows({ cycleCalendar: { phases: [cycleCalendar.phases[0], cycleCalendar.phases[0]] } }), [{ label: 'Candidacy opens', at: t }], 'a repeated phase is listed once');
});

test('flag: GRAY 130 at dense index 128, after #1700, in the registry and in HARIMU_GRAY_PACK_2; preview on, production off', () => {
  assert.equal(KINDLE_CYCLE_CALENDAR_FLAG, 'HARIMU_KINDLE_CYCLE_CALENDAR_ENABLED');
  const reg = FLAG_PACKS.HARIMU_GRAY_PACK, f = KINDLE_CYCLE_CALENDAR_FLAG;
  assert.equal(reg.indexOf(f), reg.lastIndexOf(f)); assert.ok(reg.indexOf(f) > reg.indexOf('HARIMU_CROWN_CONFIDENCE_SANCTIONS_ENABLED')); assert.ok(reg.indexOf(f) > reg.indexOf('HARIMU_KINDLE_PARTY_PLANK_RANKING_ENABLED'));
  assert.ok(FLAG_PACK_BINDINGS.HARIMU_GRAY_PACK_2.includes(f)); assert.ok(!FLAG_PACK_BINDINGS.HARIMU_GRAY_PACK.includes(f));
  for (const [file, value] of [['wrangler.jsonc', 'true'], ['wrangler.prod.jsonc', 'false']]) {
    const text = readFileSync(file, 'utf8'), i = text.indexOf('"HARIMU_GRAY_PACK_2"');
    assert.ok(i > 0 && text.indexOf(`"${f}": "${value}"`) > i, `${file} has it inside HARIMU_GRAY_PACK_2`);
  }
});

const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];
async function spy(r, fn) { const prepare = r.db.prepare.bind(r.db), sql = []; r.db.prepare = q => { sql.push(q.replace(/\s+/g, ' ')); return prepare(q); }; try { return { sql, result: await fn() }; } finally { r.db.prepare = prepare; } }
for (const backend of backends) {
  test(`government read (${backend}): flag off is no key and the same SQL as on; on, the three next starts on the read's own clock in every phase; unset or bad anchor and non-Kindle have no key`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    const s = Math.floor(r.now / 1000) - 12 * DAY; // now is 12 days after the anchor: Primaries
    const go = d => r.setNow((s + d * DAY) * 1000), gov = async () => (await r.call('citizen', 'alice')).data.government, got = async () => (await gov()).cycleCalendar?.phases.map(p => p.at / 1000 - s);
    r.setFixtureEnv('HARIMU_KINDLE_CYCLE_START_AT', String(s));
    const off = await spy(r, gov); assert.equal('cycleCalendar' in off.result, false, 'flag off');
    r.setFixtureEnv('HARIMU_KINDLE_CYCLE_CALENDAR_ENABLED', 'false'); assert.equal('cycleCalendar' in await gov(), false);
    r.setFixtureEnv('HARIMU_KINDLE_CYCLE_CALENDAR_ENABLED', 'true');
    go(12); const on1 = await spy(r, gov); assert.deepEqual(on1.result.cycleCalendar.phases.map(p => [p.key, p.at / 1000 - s]), [['candidacy', 124 * DAY], ['primaries', 131 * DAY], ['campaign', 15 * DAY]], 'inside Primaries');
    assert.deepEqual(on1.sql, off.sql, 'no extra read: the SQL list is identical with the flag on (zero reads added)');
    const rest = { ...on1.result }; delete rest.cycleCalendar; assert.deepEqual(rest, off.result, 'the rest of the payload is unchanged');
    assert.deepEqual(governmentDeadlineRows(on1.result).filter(row => LABELS.includes(row.label)).map(row => row.label), LABELS, 'the real payload yields the three rows');
    go(0); assert.deepEqual(await got(), [4 * DAY, 11 * DAY, 15 * DAY], 'at the anchor'); go(4); assert.deepEqual(await got(), [124 * DAY, 11 * DAY, 15 * DAY], 'the Candidacy instant');
    go(15); assert.deepEqual(await got(), [124 * DAY, 131 * DAY, 135 * DAY], 'the Campaign instant'); go(31); assert.deepEqual(await got(), [124 * DAY, 131 * DAY, 135 * DAY], 'Voting');
    go(130); assert.deepEqual(await got(), [244 * DAY, 131 * DAY, 135 * DAY], 'the second cycle');
    go(12);
    r.setFixtureEnv('HARIMU_KINDLE_CYCLE_START_AT', undefined); assert.equal('cycleCalendar' in await gov(), false, 'no cycle start');
    for (const bad of ['soon', '0', '-5']) { r.setFixtureEnv('HARIMU_KINDLE_CYCLE_START_AT', bad); assert.equal('cycleCalendar' in await gov(), false, `anchor ${bad}`); }
    r.setFixtureEnv('HARIMU_KINDLE_CYCLE_START_AT', String(Math.floor(r.now / 1000) + 5 * DAY)); assert.equal('cycleCalendar' in await gov(), false, 'an anchor in the future');
    r.setFixtureEnv('HARIMU_KINDLE_CYCLE_START_AT', String(s));
    await r.db.prepare("UPDATE citizens SET nation_id='korund' WHERE clerk_user_id='alice'").run();
    assert.equal('cycleCalendar' in await gov(), false, 'Kindle only');
  });

  test(`government read (${backend}): the POST paths that return the government (petition, enroll) carry the key too, only with the flag on`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    const s = Math.floor(r.now / 1000) - 10 * DAY; // 10 days after the anchor: Candidacy
    r.setFixtureEnv('HARIMU_KINDLE_CYCLE_START_AT', String(s));
    r.setVerification('alice', { userId: 'alice', emailVerified: true, phoneVerified: true, phoneUnique: true, revoked: false, checkedAt: r.now, expiresAt: r.now + 60000 });
    const petition = async () => (await r.call('citizen', 'alice', { action: 'government-petition', topic: 'work', requestId: randomUUID() })).data.government;
    const enroll = async () => (await r.call('citizen', 'alice', { action: 'enroll', nationId: 'kindle', expectedNationId: 'kindle' })).data.government; // already Kindle: the repeat choice returns the read
    assert.equal('cycleCalendar' in await enroll(), false, 'enroll, flag off');
    r.setFixtureEnv('HARIMU_KINDLE_CYCLE_CALENDAR_ENABLED', 'true');
    const expected = [['candidacy', 4], ['primaries', 11], ['campaign', 15]].map(([key, d]) => [key, (s + d * DAY) * 1000]);
    assert.deepEqual((await petition()).cycleCalendar.phases.map(p => [p.key, p.at]), expected.map(([k, a]) => [k, a <= r.now ? a + EVERY * 1000 : a]), 'petition (one per citizen per day, so filed once, flag on)');
    assert.deepEqual((await enroll()).cycleCalendar.phases.map(p => p.key), ['candidacy', 'primaries', 'campaign'], 'enroll');
  });
}

test('route wiring: the citizen route wraps every government read once, outermost, and the panel is untouched', () => {
  const route = readFileSync('app/api/citizen/route.ts', 'utf8');
  assert.equal(route.match(/government: ?withCycleCalendar\(await withPartyPlankRanking\(/g).length, 3); assert.equal(route.match(/withCycleCalendar\(/g).length, 3);
  assert.equal(readFileSync('app/government-panel.tsx', 'utf8').includes('cycleCalendar'), false, 'the deadlines list already renders every row');
  assert.match(readFileSync('lib/kindle-cycle-calendar.ts', 'utf8'), /from '\.\/flag-pack\.mjs'[\s\S]*from '\.\/election-calendars\.ts'[\s\S]*from '\.\/kindle-cycle-phase\.ts'/, 'relative imports carry .ts (#1459)');
});
