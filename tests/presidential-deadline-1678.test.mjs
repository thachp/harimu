/** #1678 (docs politics/elections §9.1, Voting row "Days 116-119 (72 hours)"): HARIMU_KINDLE_PRESIDENTIAL_DEADLINE_ENABLED (GRAY 124, HARIMU_GRAY_PACK_2).
 *  The Kindle government read gains `presidentialDeadline: { nextAt }` (UTC ms): the next presidential vote open strictly after now (world day 30 + k x 120), from the existing transitionCalendar.
 *  While the 72-hour window is running it is the following cycle's open (ARC ruling on #1678). The civic deadlines list gains one "Presidential vote" row.
 *  Flag off, a non-Kindle citizen, an unset or malformed cycle start, or a clock that gives no date: no key, no row, the same SQL. Display only. SQLite + PGlite for the route. Mutants in mutantTree() copies only. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';
import { FLAG_PACKS, FLAG_PACK_BINDINGS } from '../lib/flag-pack.mjs';
import { governmentDeadlineRows } from '../lib/government-deadlines.ts';
import { presidentialWindow } from '../lib/election-calendars.ts';
import { KINDLE_PRESIDENTIAL_DEADLINE_FLAG, kindlePresidentialDeadlineEnabled, presidentialDeadlineAt as at, withPresidentialDeadline as wrap } from '../lib/kindle-presidential-deadline.ts';

const DAY = 86400, H = 3600, S = 1_792_368_000, FIRST = S + 30 * DAY, EVERY = 120 * DAY, W = 72 * H, LABEL = 'Presidential vote';
const on = { HARIMU_KINDLE_PRESIDENTIAL_DEADLINE_ENABLED: 'true', HARIMU_KINDLE_CYCLE_START_AT: String(S) };
const kindle = { nationId: 'kindle', x: 1 };

test('pure: the founding open before day 30, the next 120-day mark between windows, and never the open that is already here; both sides of every boundary', () => {
  assert.equal(at(on, S), FIRST * 1000); assert.equal(at(on, S + 10 * DAY), FIRST * 1000); assert.equal(at(on, FIRST - 1), FIRST * 1000, 'one second before the founding open');
  assert.equal(at(on, FIRST), (FIRST + EVERY) * 1000, 'at the open instant the next one is the following cycle (strictly after now)');
  assert.equal(at(on, FIRST + W), (FIRST + EVERY) * 1000, 'the close instant'); assert.equal(at(on, FIRST + EVERY - 1), (FIRST + EVERY) * 1000);
  assert.equal(at(on, FIRST + EVERY), (FIRST + 2 * EVERY) * 1000); assert.equal(at(on, FIRST + 7 * EVERY + 5 * DAY), (FIRST + 8 * EVERY) * 1000);
  assert.equal(at(on, S - 5 * DAY), FIRST * 1000, 'before the cycle start');
});

test('window: with now inside the 72-hour vote window the date is the following cycle\'s open (ARC ruling on #1678), for the founding and later cycles', () => {
  for (const k of [0, 1, 4]) {
    const open = FIRST + k * EVERY, w = presidentialWindow(on, open + H);
    assert.deepEqual([w.opensAt, w.closesAt], [open, open + W], `cycle ${k} window`);
    for (const now of [open + 1, open + H, open + 36 * H, open + W - 1]) assert.equal(at(on, now), (open + EVERY) * 1000, `cycle ${k}, now ${now - open} s into the window`);
    assert.equal(at(on, open - 1), open * 1000, 'one second before the window: this open'); assert.equal(at(on, open), (open + EVERY) * 1000, 'the first second of the window: the following cycle');
    assert.equal(at(on, open + W), (open + EVERY) * 1000, 'the second after the window');
  }
  const out = wrap(kindle, on, FIRST + 36 * H); assert.deepEqual(out.presidentialDeadline, { nextAt: (FIRST + EVERY) * 1000 });
  assert.deepEqual(governmentDeadlineRows(out).filter(row => row.label === LABEL), [{ label: LABEL, at: (FIRST + EVERY) * 1000 }], 'the row shows the following cycle');
});

test('pure: unset, malformed or reached-late cycle starts and bad clocks give nothing', () => {
  for (const raw of [undefined, '', 'x', '0', '-5', '1.5', '1234567890123']) assert.equal(at({ HARIMU_KINDLE_CYCLE_START_AT: raw }, FIRST - 5), null, String(raw));
  assert.equal(at({}, FIRST), null);
  for (const bad of [NaN, Infinity, -Infinity, 1.5, undefined, null, '1800000000']) assert.equal(at(on, bad), null, String(bad));
  assert.equal(at(on, Number.MAX_SAFE_INTEGER - 5), null, 'a date whose ms form is not a safe integer');
});

test('pure: the wrapper adds one key for Kindle only; flag off, other nations and null return the same object', () => {
  const now = S + 5 * DAY, out = wrap(kindle, on, now);
  assert.notEqual(out, kindle); assert.deepEqual(out, { nationId: 'kindle', x: 1, presidentialDeadline: { nextAt: FIRST * 1000 } }); assert.equal('presidentialDeadline' in kindle, false, 'input not mutated'); assert.deepEqual(Object.keys(out.presidentialDeadline), ['nextAt']);
  for (const off of [undefined, null, {}, { ...on, HARIMU_KINDLE_PRESIDENTIAL_DEADLINE_ENABLED: 'false' }, { ...on, HARIMU_KINDLE_PRESIDENTIAL_DEADLINE_ENABLED: 'TRUE' }, { HARIMU_KINDLE_CYCLE_START_AT: String(S), HARIMU_GRAY_PACK_2: '{bad' }]) assert.equal(wrap(kindle, off, now), kindle);
  for (const nation of ['korund', 'aurelle', 'ilmar', '']) { const other = { nationId: nation }; assert.equal(wrap(other, on, now), other, nation); }
  assert.equal(wrap(null, on, now), null); assert.equal(wrap(kindle, { ...on, HARIMU_KINDLE_CYCLE_START_AT: undefined }, now), kindle, 'no cycle start'); assert.equal(wrap(kindle, on, NaN), kindle, 'bad clock');
  assert.equal(kindlePresidentialDeadlineEnabled({ HARIMU_GRAY_PACK_2: JSON.stringify({ HARIMU_KINDLE_PRESIDENTIAL_DEADLINE_ENABLED: 'true' }) }), true, 'read out of the second GRAY binding');
});

test('pure: the deadlines list gets one labelled row after the Mid-term Assembly row, deduped, beside Ballot Night and the term end, and none without the key or with an unsafe instant', () => {
  const when = (FIRST + 3) * 1000;
  assert.deepEqual(governmentDeadlineRows({ presidentialDeadline: { nextAt: when } }), [{ label: LABEL, at: when }]);
  const all = governmentDeadlineRows({ electionClock: { nextBallotNightAt: when + 1, termEndsAt: when + 2, termDays: 120, maxConsecutiveTerms: 2 }, assemblyDeadline: { nextAt: when + 3 }, presidentialDeadline: { nextAt: when } }).map(row => row.label);
  assert.deepEqual(all, ['Ballot Night', 'Presidential term end', 'Mid-term Assembly election', LABEL]);
  assert.deepEqual(governmentDeadlineRows({}), []);
  for (const bad of [NaN, Infinity, 1.5, undefined, null]) assert.deepEqual(governmentDeadlineRows({ presidentialDeadline: { nextAt: bad } }), [], String(bad));
});

test('flag: GRAY 124 at index 123, after #1674 (GRAY 123), in the registry and in HARIMU_GRAY_PACK_2; preview on, production off', () => {
  assert.equal(KINDLE_PRESIDENTIAL_DEADLINE_FLAG, 'HARIMU_KINDLE_PRESIDENTIAL_DEADLINE_ENABLED');
  const reg = FLAG_PACKS.HARIMU_GRAY_PACK, f = KINDLE_PRESIDENTIAL_DEADLINE_FLAG;
  assert.equal(reg.indexOf(f), reg.lastIndexOf(f)); assert.ok(reg.indexOf(f) > reg.indexOf('HARIMU_AURELLE_COURT_GAZETTE_EDITION_ENABLED')); assert.equal(reg.indexOf(f), 123, 'GRAY 124 is zero-based index 123 (later flags may append after it)');
  assert.ok(FLAG_PACK_BINDINGS.HARIMU_GRAY_PACK_2.includes(f)); assert.ok(!FLAG_PACK_BINDINGS.HARIMU_GRAY_PACK.includes(f));
  for (const [file, want] of [['wrangler.jsonc', 'true'], ['wrangler.prod.jsonc', 'false']]) {
    const text = readFileSync(file, 'utf8'), i = text.indexOf('"HARIMU_GRAY_PACK_2"');
    assert.ok(i > 0 && text.indexOf(`"${f}": "${want}"`) > i, `${file} has it inside HARIMU_GRAY_PACK_2`);
  }
});

const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];
async function spy(r, fn) { const prepare = r.db.prepare.bind(r.db), sql = []; r.db.prepare = q => { sql.push(q.replace(/\s+/g, ' ')); return prepare(q); }; try { return { sql, result: await fn() }; } finally { r.db.prepare = prepare; } }
for (const backend of backends) {
  test(`government read (${backend}): flag off is no key and the same SQL as on; on, the next open on the read's own clock, before, inside and after the vote window; unset anchor and non-Kindle have no key`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    const nowS = Math.floor(r.now / 1000), s = nowS - 30 * DAY - H; // now is 1 hour into the founding vote window
    const go = (d, h = 0, sec = 0) => r.setNow((s + d * DAY + h * H + sec) * 1000), gov = async () => (await r.call('citizen', 'alice')).data.government, next = async () => (await gov()).presidentialDeadline?.nextAt;
    r.setFixtureEnv('HARIMU_KINDLE_CYCLE_START_AT', String(s));
    const off = await spy(r, gov); assert.equal('presidentialDeadline' in off.result, false, 'flag off');
    r.setFixtureEnv('HARIMU_KINDLE_PRESIDENTIAL_DEADLINE_ENABLED', 'false'); assert.equal('presidentialDeadline' in await gov(), false);
    r.setFixtureEnv('HARIMU_KINDLE_PRESIDENTIAL_DEADLINE_ENABLED', 'true');
    const got = await spy(r, gov); assert.deepEqual(got.result.presidentialDeadline, { nextAt: (s + 150 * DAY) * 1000 }, 'inside the window: the following cycle');
    assert.deepEqual(got.sql, off.sql, 'no extra read: the SQL list is identical with the flag on');
    const rest = { ...got.result }; delete rest.presidentialDeadline; assert.deepEqual(rest, off.result, 'the rest of the payload is unchanged');
    assert.deepEqual(governmentDeadlineRows(got.result).filter(row => row.label === LABEL), [{ label: LABEL, at: (s + 150 * DAY) * 1000 }], 'the real payload yields the row');
    go(0); assert.equal(await next(), (s + 30 * DAY) * 1000, 'before the founding open'); go(29, 23, 3599); assert.equal(await next(), (s + 30 * DAY) * 1000, 'one second before the open');
    go(30); assert.equal(await next(), (s + 150 * DAY) * 1000, 'the open instant: the following cycle'); go(32, 23); assert.equal(await next(), (s + 150 * DAY) * 1000, 'last hour of the window');
    go(33); assert.equal(await next(), (s + 150 * DAY) * 1000, 'the close instant'); go(149, 23); assert.equal(await next(), (s + 150 * DAY) * 1000, 'between windows');
    go(150, 1); assert.equal(await next(), (s + 270 * DAY) * 1000, 'inside the second window');
    go(30, 1);
    r.setFixtureEnv('HARIMU_KINDLE_CYCLE_START_AT', undefined); assert.equal('presidentialDeadline' in await gov(), false, 'no cycle start');
    for (const bad of ['soon', '0']) { r.setFixtureEnv('HARIMU_KINDLE_CYCLE_START_AT', bad); assert.equal('presidentialDeadline' in await gov(), false, `anchor ${bad}`); }
    r.setFixtureEnv('HARIMU_KINDLE_CYCLE_START_AT', String(s));
    await r.db.prepare("UPDATE citizens SET nation_id='korund' WHERE clerk_user_id='alice'").run();
    assert.equal('presidentialDeadline' in await gov(), false, 'Kindle only');
  });

  test(`government read (${backend}): the POST paths that return the government (petition, enroll) carry the key too`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    const s = Math.floor(r.now / 1000) - 10 * DAY;
    r.setFixtureEnv('HARIMU_KINDLE_CYCLE_START_AT', String(s));
    r.setVerification('alice', { userId: 'alice', emailVerified: true, phoneVerified: true, phoneUnique: true, revoked: false, checkedAt: r.now, expiresAt: r.now + 60000 });
    const petition = async () => (await r.call('citizen', 'alice', { action: 'government-petition', topic: 'work', requestId: randomUUID() })).data.government;
    const enroll = async () => (await r.call('citizen', 'alice', { action: 'enroll', nationId: 'kindle', expectedNationId: 'kindle' })).data.government; // already Kindle: the repeat choice returns the read
    assert.equal('presidentialDeadline' in await enroll(), false, 'enroll, flag off');
    r.setFixtureEnv('HARIMU_KINDLE_PRESIDENTIAL_DEADLINE_ENABLED', 'true');
    assert.deepEqual((await petition()).presidentialDeadline, { nextAt: (s + 30 * DAY) * 1000 }, 'petition (one per citizen per day, so filed once, flag on)');
    assert.deepEqual((await enroll()).presidentialDeadline, { nextAt: (s + 30 * DAY) * 1000 }, 'enroll');
  });
}

test('route wiring: the citizen route wraps every government read once, and the panel is untouched', () => {
  const route = readFileSync('app/api/citizen/route.ts', 'utf8');
  assert.equal(route.match(/withPresidentialDeadline\(withAssemblyDeadline\(withCyclePhase\(/g).length, 3); assert.equal(route.match(/withCyclePhase\(/g).length, 3);
  assert.equal(readFileSync('app/government-panel.tsx', 'utf8').includes('presidentialDeadline'), false, 'the deadlines list already renders every row');
  assert.match(readFileSync('lib/government.ts', 'utf8'), /#1662 Kindle-only \(any other nation has no key\)/, 'QA1 nit on #1667: the assemblyDeadline type comment says Kindle-only');
});

test('mutants die: flag, nation, strictly-after rule, held calendar, cycle length, ms conversion, safe-integer guard, payload, row, label and route wiring (mutantTree copies only, never lib/)', () => {
  const L = 'lib/kindle-presidential-deadline.ts', D = 'lib/government-deadlines.ts', R = 'app/api/citizen/route.ts', U = 'pure:|window:|flag:', G = 'government read', A = `${U}|${G}`;
  const cases = [
    { file: L, find: " || !kindlePresidentialDeadlineEnabled(env)", replace: '', pattern: A },
    { file: L, find: "snapshot.nationId !== 'kindle' || ", replace: '', pattern: A },
    { file: L, find: 'const next = at > nowSeconds ? at : at + KINDLE_CALENDAR.cycleDays * 86_400;', replace: 'const next = at;', pattern: A },
    { file: L, find: 'at > nowSeconds ?', replace: 'at >= nowSeconds ?', pattern: A },
    { file: L, find: "if (table.status !== 'scheduled') return null;", replace: '', pattern: A },
    { file: L, find: 'KINDLE_CALENDAR.cycleDays * 86_400', replace: 'KINDLE_CALENDAR.cycleDays * 3_600', pattern: A },
    { file: L, find: 'Number.isSafeInteger(next * 1000) ? next * 1000 : null', replace: 'next * 1000', pattern: A },
    { file: L, find: 'Number.isSafeInteger(next * 1000) ? next * 1000 : null', replace: 'Number.isSafeInteger(next * 1000) ? next : null', pattern: A },
    { file: L, find: '{ ...snapshot, presidentialDeadline: { nextAt } }', replace: '{ ...snapshot, presidentialDeadline: { nextAt: nextAt + 1 } }', pattern: A },
    { file: L, find: 'nextAt === null ? snapshot :', replace: 'nextAt === null ? { ...snapshot, presidentialDeadline: { nextAt: 0 } } :', pattern: A },
    { file: D, find: 'if (snapshot.presidentialDeadline) push(', replace: 'if (false) push(', pattern: 'pure:|window:' },
    { file: D, find: "'Presidential vote', snapshot.presidentialDeadline.nextAt", replace: "'Presidential vote open', snapshot.presidentialDeadline.nextAt", pattern: 'pure:|window:' },
    { file: D, find: 'snapshot.presidentialDeadline.nextAt)', replace: 'Math.floor(snapshot.presidentialDeadline.nextAt / 1000))', pattern: `pure:|window:|${G}` },
    { file: R, find: '    government: withCycleCalendar(await withPartyPlankRanking(database, await withPledgeTracker(database, withPresidentialDeadline(', replace: '    government: withCycleCalendar(await withPartyPlankRanking(database, await withPledgeTracker(database, ((value) => value)(', pattern: G },
    { file: R, find: 'ok:true, government: withCycleCalendar(await withPartyPlankRanking(database, await withPledgeTracker(database, withPresidentialDeadline(', replace: 'ok:true, government: withCycleCalendar(await withPartyPlankRanking(database, await withPledgeTracker(database, ((value) => value)(', pattern: G },
    { file: R, find: 'government:withCycleCalendar(await withPartyPlankRanking(database, await withPledgeTracker(database, withPresidentialDeadline(', replace: 'government:withCycleCalendar(await withPartyPlankRanking(database, await withPledgeTracker(database, ((value) => value)(', pattern: G },
  ];
  const previous = process.env.HARIMU_MUTANT_BACKENDS; process.env.HARIMU_MUTANT_BACKENDS = 'sqlite';
  const tree = mutantTree();
  try {
    for (const c of cases) {
      const restore = tree.mutate(c.file, c.find, c.replace);
      try {
        const result = tree.run(['tests/presidential-deadline-1678.test.mjs'], c.pattern);
        assert.notEqual(result.status, 0, `mutant survived (${c.file}: ${c.replace.slice(0, 70)}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
  } finally { tree.close(); if (previous === undefined) delete process.env.HARIMU_MUTANT_BACKENDS; else process.env.HARIMU_MUTANT_BACKENDS = previous; }
});
