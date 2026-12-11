/** #1662 (docs politics/elections §9.1, Governing row "Mid-term Assembly election at day 60"): HARIMU_KINDLE_ASSEMBLY_DEADLINE_ENABLED (GRAY 122, HARIMU_GRAY_PACK_2).
 *  The Kindle government read gains `assemblyDeadline: { nextAt }` (UTC ms), the existing nextAssemblyOpen() (cycle start + 60 days, then every 120 days; or a future manual open time when no cycle start is set),
 *  and the civic deadlines list gains one "Mid-term Assembly election" row. Flag off, a non-Kindle citizen, the Assembly feature off, no date, or a clock that gives no date: no key, no row, the same SQL.
 *  Display only. SQLite + PGlite for the route. Mutants in mutantTree() copies only. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';
import { FLAG_PACKS, FLAG_PACK_BINDINGS } from '../lib/flag-pack.mjs';
import { governmentDeadlineRows } from '../lib/government-deadlines.ts';

const DAY = 86400, S = 1_792_368_000, FIRST = S + 60 * DAY, EVERY = 120 * DAY, LABEL = 'Mid-term Assembly election';
const on = { HARIMU_KINDLE_ASSEMBLY_DEADLINE_ENABLED: 'true', HARIMU_KINDLE_ASSEMBLY_ENABLED: 'true', HARIMU_KINDLE_CYCLE_START_AT: String(S) };
const kindle = { nationId: 'kindle', x: 1 };
const loadLib = async t => { const r = await localRuntime({ backend: 'sqlite' }); t.after(() => r.close()); return r.importModule('lib/kindle-assembly-deadline.ts'); };

test('pure: the deadline is the day-60 open before it, the next 120-day mark after it, and never the open already running; both sides of the boundary', async t => {
  const { assemblyDeadlineAt: at } = await loadLib(t);
  assert.equal(at(on, S), FIRST * 1000); assert.equal(at(on, FIRST - 1), FIRST * 1000, 'one second before day 60');
  assert.equal(at(on, FIRST), (FIRST + EVERY) * 1000, 'at the open instant the next one is the following cycle (strictly after now)'); assert.equal(at(on, FIRST + 1), (FIRST + EVERY) * 1000);
  assert.equal(at(on, FIRST + EVERY - 1), (FIRST + EVERY) * 1000); assert.equal(at(on, FIRST + EVERY), (FIRST + 2 * EVERY) * 1000); assert.equal(at(on, FIRST + 7 * EVERY + 3 * DAY), (FIRST + 8 * EVERY) * 1000);
  assert.equal(at(on, S - 5 * DAY), FIRST * 1000, 'before the cycle start');
  for (const bad of [NaN, Infinity]) assert.equal(at(on, bad), null, String(bad));
});

test('pure: manual open time (no cycle start) counts only in the future; the cycle start wins when both are set; malformed values give nothing', async t => {
  const { assemblyDeadlineAt: at } = await loadLib(t), manual = { HARIMU_KINDLE_ASSEMBLY_DEADLINE_ENABLED: 'true', HARIMU_KINDLE_ASSEMBLY_ENABLED: 'true' }, open = S + 500;
  assert.equal(at({ ...manual, HARIMU_KINDLE_ASSEMBLY_OPEN_AT: String(open) }, open - 1), open * 1000, 'future manual open');
  assert.equal(at({ ...manual, HARIMU_KINDLE_ASSEMBLY_OPEN_AT: String(open) }, open), null, 'the open instant itself is not in the future');
  assert.equal(at({ ...manual, HARIMU_KINDLE_ASSEMBLY_OPEN_AT: String(open) }, open + 1), null, 'past manual open');
  assert.equal(at({ ...on, HARIMU_KINDLE_ASSEMBLY_OPEN_AT: String(S + 5) }, S), FIRST * 1000, 'the cycle start wins');
  for (const raw of [undefined, '', 'soon', '-5', '1.5', '1234567890123']) assert.equal(at({ ...manual, HARIMU_KINDLE_ASSEMBLY_OPEN_AT: raw }, open - 1), null, String(raw));
  for (const raw of ['', 'abc', '0', '-1', '1.5', '1234567890123']) assert.equal(at({ ...manual, HARIMU_KINDLE_CYCLE_START_AT: raw }, S), null, `cycle start ${raw}`);
  assert.equal(at({}, S), null);
});

test('pure: the wrapper adds one key for Kindle only; flag off, Assembly feature off, other nations, null and no date return the same object', async t => {
  const { withAssemblyDeadline: wrap, kindleAssemblyDeadlineEnabled: enabled } = await loadLib(t);
  const out = wrap(kindle, on, S + 5 * DAY);
  assert.notEqual(out, kindle); assert.deepEqual(out, { nationId: 'kindle', x: 1, assemblyDeadline: { nextAt: FIRST * 1000 } }); assert.equal('assemblyDeadline' in kindle, false, 'input not mutated');
  assert.deepEqual(Object.keys(out.assemblyDeadline), ['nextAt']);
  for (const off of [undefined, null, {}, { ...on, HARIMU_KINDLE_ASSEMBLY_DEADLINE_ENABLED: 'false' }, { ...on, HARIMU_KINDLE_ASSEMBLY_DEADLINE_ENABLED: 'TRUE' }, { ...on, HARIMU_GRAY_PACK_2: '{bad', HARIMU_KINDLE_ASSEMBLY_DEADLINE_ENABLED: undefined }]) assert.equal(wrap(kindle, off, S + 5 * DAY), kindle);
  for (const featureOff of [undefined, 'false', 'TRUE', '1']) assert.equal(wrap(kindle, { ...on, HARIMU_KINDLE_ASSEMBLY_ENABLED: featureOff }, S + 5 * DAY), kindle, `Assembly feature ${featureOff}`);
  for (const nation of ['korund', 'aurelle', 'ilmar', '']) { const other = { nationId: nation }; assert.equal(wrap(other, on, S + 5 * DAY), other, nation); }
  assert.equal(wrap(null, on, S + 5 * DAY), null);
  assert.equal(wrap(kindle, { ...on, HARIMU_KINDLE_CYCLE_START_AT: undefined }, S), kindle, 'no date'); assert.equal(wrap(kindle, on, NaN), kindle, 'bad clock');
  assert.equal(enabled({ HARIMU_GRAY_PACK_2: JSON.stringify({ HARIMU_KINDLE_ASSEMBLY_DEADLINE_ENABLED: 'true' }) }), true, 'read out of the second GRAY binding');
});

test('pure: the deadlines list gets one labelled row at the end, deduped, and none without the key or with an unsafe instant', () => {
  const at = (FIRST + 3) * 1000, rows = governmentDeadlineRows({ assemblyDeadline: { nextAt: at } });
  assert.deepEqual(rows, [{ label: LABEL, at }]);
  const two = governmentDeadlineRows({ partyState: undefined, assemblyDeadline: { nextAt: at }, electionClock: { nextOpensAt: 1_800_000_000 } });
  assert.equal(two.at(-1).label, LABEL); assert.equal(two.filter(row => row.label === LABEL).length, 1);
  assert.deepEqual(governmentDeadlineRows({}), []);
  for (const bad of [NaN, Infinity, 1.5, undefined, null]) assert.deepEqual(governmentDeadlineRows({ assemblyDeadline: { nextAt: bad } }), [], String(bad));
});

test('flag: GRAY 122 appended after the #1655 flag in the registry and in HARIMU_GRAY_PACK_2; preview on, production off', () => {
  const reg = FLAG_PACKS.HARIMU_GRAY_PACK, f = 'HARIMU_KINDLE_ASSEMBLY_DEADLINE_ENABLED';
  assert.equal(reg.indexOf(f), reg.lastIndexOf(f)); assert.ok(reg.indexOf(f) > reg.indexOf('HARIMU_KINDLE_PRESIDENTIAL_NEXT_OPEN_ENABLED'));
  assert.ok(FLAG_PACK_BINDINGS.HARIMU_GRAY_PACK_2.includes(f)); assert.ok(!FLAG_PACK_BINDINGS.HARIMU_GRAY_PACK.includes(f));
  for (const [file, want] of [['wrangler.jsonc', 'true'], ['wrangler.prod.jsonc', 'false']]) {
    const text = readFileSync(file, 'utf8'), i = text.indexOf('"HARIMU_GRAY_PACK_2"');
    assert.ok(i > 0 && text.indexOf(`"${f}": "${want}"`) > i, `${file} has it inside HARIMU_GRAY_PACK_2`);
  }
});

const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];
async function spy(r, fn) { const prepare = r.db.prepare.bind(r.db), sql = []; r.db.prepare = q => { sql.push(q.replace(/\s+/g, ' ')); return prepare(q); }; try { return { sql, result: await fn() }; } finally { r.db.prepare = prepare; } }
for (const backend of backends) {
  test(`government read (${backend}): flag off is no key and the same SQL as on; on, the next open on the read's own clock, both sides of day 60; Assembly feature off, no date and non-Kindle have no key`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    const gov = async () => (await r.call('citizen', 'alice')).data.government, nowS = Math.floor(r.now / 1000), open = nowS + 100, start = open - 60 * DAY; // day 60 opens 100 s from now
    r.setFixtureEnv('HARIMU_KINDLE_CYCLE_START_AT', String(start)); r.setFixtureEnv('HARIMU_KINDLE_ASSEMBLY_ENABLED', 'true');
    const off = await spy(r, gov); assert.equal('assemblyDeadline' in off.result, false, 'flag off');
    r.setFixtureEnv('HARIMU_KINDLE_ASSEMBLY_DEADLINE_ENABLED', 'false'); assert.equal('assemblyDeadline' in await gov(), false);
    r.setFixtureEnv('HARIMU_KINDLE_ASSEMBLY_DEADLINE_ENABLED', 'true');
    const got = await spy(r, gov); assert.deepEqual(got.result.assemblyDeadline, { nextAt: open * 1000 });
    assert.deepEqual(got.sql, off.sql, 'no extra read: the SQL list is identical with the flag on');
    const rest = { ...got.result }; delete rest.assemblyDeadline; assert.deepEqual(rest, off.result, 'the rest of the payload is unchanged');
    assert.deepEqual(governmentDeadlineRows(got.result).filter(row => row.label === LABEL), [{ label: LABEL, at: open * 1000 }], 'the real payload yields the row');
    r.setNow((open - 1) * 1000); assert.equal((await gov()).assemblyDeadline.nextAt, open * 1000, 'one second before day 60');
    r.setNow(open * 1000); assert.equal((await gov()).assemblyDeadline.nextAt, (open + EVERY) * 1000, 'at day 60 the next election is the following cycle');
    r.setNow(r.now + 3 * 1000); assert.equal((await gov()).assemblyDeadline.nextAt, (open + EVERY) * 1000);
    r.setNow((open - 1) * 1000);
    r.setFixtureEnv('HARIMU_KINDLE_ASSEMBLY_ENABLED', 'false'); assert.equal('assemblyDeadline' in await gov(), false, 'Assembly feature off'); r.setFixtureEnv('HARIMU_KINDLE_ASSEMBLY_ENABLED', undefined); assert.equal('assemblyDeadline' in await gov(), false);
    r.setFixtureEnv('HARIMU_KINDLE_ASSEMBLY_ENABLED', 'true');
    r.setFixtureEnv('HARIMU_KINDLE_CYCLE_START_AT', undefined); assert.equal('assemblyDeadline' in await gov(), false, 'no cycle start and no manual time');
    r.setFixtureEnv('HARIMU_KINDLE_ASSEMBLY_OPEN_AT', String(open)); assert.equal((await gov()).assemblyDeadline.nextAt, open * 1000, 'future manual open time');
    r.setFixtureEnv('HARIMU_KINDLE_ASSEMBLY_OPEN_AT', String(open - 10)); assert.equal('assemblyDeadline' in await gov(), false, 'past manual open time');
    r.setFixtureEnv('HARIMU_KINDLE_ASSEMBLY_OPEN_AT', undefined); r.setFixtureEnv('HARIMU_KINDLE_CYCLE_START_AT', String(start));
    await r.db.prepare("UPDATE citizens SET nation_id='korund' WHERE clerk_user_id='alice'").run();
    assert.equal('assemblyDeadline' in await gov(), false, 'Kindle only');
  });

  test(`government read (${backend}): the POST paths that return the government (petition, enroll) carry the key too`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    const nowS = Math.floor(r.now / 1000), open = nowS + 100;
    r.setFixtureEnv('HARIMU_KINDLE_CYCLE_START_AT', String(open - 60 * DAY)); r.setFixtureEnv('HARIMU_KINDLE_ASSEMBLY_ENABLED', 'true');
    r.setVerification('alice', { userId: 'alice', emailVerified: true, phoneVerified: true, phoneUnique: true, revoked: false, checkedAt: r.now, expiresAt: r.now + 60000 });
    const petition = async () => (await r.call('citizen', 'alice', { action: 'government-petition', topic: 'work', requestId: randomUUID() })).data.government;
    const enroll = async user => (await r.call('citizen', user, { action: 'enroll', nationId: 'kindle', expectedNationId: 'kindle' })).data.government; // already Kindle: the repeat choice returns the read
    assert.equal('assemblyDeadline' in await enroll('alice'), false, 'enroll, flag off');
    r.setFixtureEnv('HARIMU_KINDLE_ASSEMBLY_DEADLINE_ENABLED', 'true');
    assert.deepEqual((await petition()).assemblyDeadline, { nextAt: open * 1000 }, 'petition (one per citizen per day, so only filed once, flag on)');
    assert.deepEqual((await enroll('alice')).assemblyDeadline, { nextAt: open * 1000 }, 'enroll');
  });
}

test('route wiring: the citizen route wraps every government read once, and the panel is untouched', () => {
  const route = readFileSync('app/api/citizen/route.ts', 'utf8');
  assert.equal(route.match(/withAssemblyDeadline\(withCyclePhase\(/g).length, 3); assert.equal(route.match(/withCyclePhase\(/g).length, 3);
  assert.equal(readFileSync('app/government-panel.tsx', 'utf8').includes('assemblyDeadline'), false, 'the deadlines list already renders every row');
});

test('mutants die: flag, nation, feature gate, date source, safe-integer guard, ms conversion, payload, row, label and route wiring (mutantTree copies only, never lib/)', () => {
  const L = 'lib/kindle-assembly-deadline.ts', D = 'lib/government-deadlines.ts', R = 'app/api/citizen/route.ts', U = 'pure:', G = 'government read', A = `${U}|${G}`;
  const cases = [
    { file: L, find: " || !kindleAssemblyDeadlineEnabled(env)", replace: '', pattern: A },
    { file: L, find: "snapshot.nationId !== 'kindle' || ", replace: '', pattern: A },
    { file: L, find: 'if (!assemblyEnabled(bindings)) return null;', replace: '', pattern: A },
    { file: L, find: 'seconds !== null && Number.isSafeInteger(seconds) ?', replace: 'seconds !== null ?', pattern: A },
    { file: L, find: 'nextAssemblyOpen(assemblyTiming(bindings), nowSeconds)', replace: 'nextAssemblyOpen(assemblyTiming(bindings), nowSeconds - 1)', pattern: A },
    { file: L, find: '? seconds * 1000 : null', replace: '? seconds : null', pattern: A },
    { file: L, find: '{ ...snapshot, assemblyDeadline: { nextAt } }', replace: '{ ...snapshot, assemblyDeadline: { nextAt: nextAt + 1 } }', pattern: A },
    { file: L, find: 'nextAt === null ? snapshot :', replace: 'nextAt === null ? { ...snapshot, assemblyDeadline: { nextAt: 0 } } :', pattern: A },
    { file: D, find: 'if (snapshot.assemblyDeadline) push(', replace: 'if (false) push(', pattern: 'pure:' },
    { file: D, find: "'Mid-term Assembly election', snapshot.assemblyDeadline.nextAt", replace: "'Assembly election', snapshot.assemblyDeadline.nextAt", pattern: 'pure:' },
    { file: D, find: 'snapshot.assemblyDeadline.nextAt)', replace: 'Math.floor(snapshot.assemblyDeadline.nextAt / 1000))', pattern: `pure:|${G}` },
    { file: R, find: '    government: withCycleCalendar(await withPartyPlankRanking(database, await withPledgeTracker(database, withPresidentialDeadline(withAssemblyDeadline(withCyclePhase(', replace: '    government: withCycleCalendar(await withPartyPlankRanking(database, await withPledgeTracker(database, withPresidentialDeadline(((value) => value)(withCyclePhase(', pattern: G }, // #1678 wraps the #1662 wrapper
    { file: R, find: 'government:withCycleCalendar(await withPartyPlankRanking(database, await withPledgeTracker(database, withPresidentialDeadline(withAssemblyDeadline(withCyclePhase(', replace: 'government:withCycleCalendar(await withPartyPlankRanking(database, await withPledgeTracker(database, withPresidentialDeadline(((value) => value)(withCyclePhase(', pattern: G },
  ];
  const previous = process.env.HARIMU_MUTANT_BACKENDS; process.env.HARIMU_MUTANT_BACKENDS = 'sqlite';
  const tree = mutantTree();
  try {
    for (const c of cases) {
      const restore = tree.mutate(c.file, c.find, c.replace);
      try {
        const result = tree.run(['tests/assembly-deadline-1662.test.mjs'], c.pattern);
        assert.notEqual(result.status, 0, `mutant survived (${c.file}: ${c.replace.slice(0, 70)}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
  } finally { tree.close(); if (previous === undefined) delete process.env.HARIMU_MUTANT_BACKENDS; else process.env.HARIMU_MUTANT_BACKENDS = previous; }
});
