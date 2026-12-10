/** #1645: Kindle Ballot Night ceremony on the #1117 election clock (docs §7.1: "Ballot Night"). Window = the real UTC day of each #1117 Ballot Night
 *  instant (presidential open + 72 h), same rule as #1616 / #1623 / #1626 / #1637. Wires the existing kindle-ballot-night Kindle Press template unchanged,
 *  source 'deterministic', no kind (ARC on #1645). A non-finite clock or instant emits nothing (#1643). Rides HARIMU_KINDLE_ELECTION_CLOCK_ENABLED (no new
 *  flag, no migration). Flag off: the Kindle edition is byte-identical and costs the same queries. Mutants run in mutantTree() copies only. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { kindleBallotNightAt, kindleBallotNightItem, kindleBallotNightNewsItems } from '../lib/kindle-ballot-night-ceremony.ts';
import { KINDLE_PRESIDENTIAL_TERM_MS, kindleElectionClock } from '../lib/kindle-election.ts';
import { utcDayStartMs } from '../lib/korund-production-drive.ts';
import { pressPack } from '../lib/press-templates.ts';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';

const DAY = 86_400_000;
const FLAG = 'HARIMU_KINDLE_ELECTION_CLOCK_ENABLED';
const ANCHOR = 'HARIMU_KINDLE_CYCLE_START_AT';
/** Cycle start (epoch seconds) chosen so every Ballot Night instant falls at 12:00 UTC. */
const START = 1_760_000_000 - (1_760_000_000 % 86_400) + 43_200;
const FIRST = START * 1000 + 30 * DAY + 72 * 3_600_000;
/** The first Ballot Night, and the second one a 120-day term later. */
const B0 = FIRST;
const B1 = FIRST + KINDLE_PRESIDENTIAL_TERM_MS;
const DAY_START = utcDayStartMs(B1);
const MORNING = DAY_START + 6 * 3_600_000;
const EVENING = DAY_START + 18 * 3_600_000;
const NEXT_MORNING = DAY_START + DAY + 6 * 3_600_000;
const MID_TERM = B1 + 60 * DAY;
const TITLE = 'Ballot Night: the dome lights up';
const TEXT = 'Results were projected onto the Assembly dome as the grills fired up on the plaza. Winners celebrated. Losers asked hard questions. The count is public, and anyone can check it.';
const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];

test('Ballot Night window is the UTC day of the 1117 instant, both sides of the close and not the day after', () => {
  assert.equal(kindleElectionClock(START, B1 - 1).nextBallotNightAt, B1, 'fixture: B1 is a real 1117 Ballot Night');
  assert.equal(kindleBallotNightAt(START, MORNING), B1, 'before the close instant, same UTC day');
  assert.equal(kindleBallotNightAt(START, B1 - 1), B1);
  assert.equal(kindleBallotNightAt(START, B1), B1, 'at the close instant');
  assert.equal(kindleBallotNightAt(START, EVENING), B1, 'after the close instant, same UTC day');
  assert.equal(kindleBallotNightAt(START, DAY_START + DAY - 1), B1, 'last millisecond of the UTC day');
  assert.equal(kindleBallotNightAt(START, DAY_START), B1, 'first millisecond of the UTC day');
  assert.equal(kindleBallotNightAt(START, DAY_START - 1), null, 'the UTC day before');
  assert.equal(kindleBallotNightAt(START, DAY_START + DAY), null, 'the UTC day after');
  assert.equal(kindleBallotNightAt(START, NEXT_MORNING), null);
  assert.equal(kindleBallotNightAt(START, MID_TERM), null, 'mid-term is not Ballot Night');
  assert.equal(kindleBallotNightAt(START, B0 + 6 * 3_600_000), B0, 'the first Ballot Night works too');
  assert.equal(kindleBallotNightAt(START, utcDayStartMs(B0) + DAY + 1), null);
});

test('Ballot Night window edges when the instant is exactly UTC midnight', () => {
  const start = START - 43_200;
  const at = B1 - 43_200_000;
  assert.equal(at, DAY_START, 'fixture: a Ballot Night at 00:00 UTC');
  assert.equal(kindleElectionClock(start, at - 1).nextBallotNightAt, at);
  assert.equal(kindleBallotNightAt(start, at - 1), null, 'the last millisecond of the day before is not Ballot Night');
  assert.equal(kindleBallotNightAt(start, at), at);
  assert.equal(kindleBallotNightAt(start, at + DAY - 1), at);
  assert.equal(kindleBallotNightAt(start, at + DAY), null);
});

test('no phantom Ballot Night before the first one or at the founding open', () => {
  assert.equal(kindleBallotNightAt(START, START * 1000 + 1_000), null);
  assert.equal(kindleBallotNightAt(START, START * 1000 + 30 * DAY), null, 'the presidential open is not Ballot Night');
  assert.equal(kindleBallotNightAt(START, B0 - KINDLE_PRESIDENTIAL_TERM_MS + 3_600_000), null, 'one term before the first Ballot Night there is none');
  assert.equal(kindleBallotNightAt(START, B0 - 3_600_000 - DAY), null);
});

test('no item for an unset, malformed or held cycle anchor', () => {
  for (const start of [null, 0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER]) {
    assert.equal(kindleBallotNightAt(start, MORNING), null, `anchor ${start}`);
    assert.deepEqual(kindleBallotNightNewsItems(start, MORNING), [], `anchor ${start}`);
  }
});

test('a non-finite clock or instant emits nothing, as 1643', () => {
  for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    assert.equal(kindleBallotNightAt(START, bad), null, `clock ${bad}`);
    assert.deepEqual(kindleBallotNightNewsItems(START, bad), [], `clock ${bad}`);
    assert.deepEqual(kindleBallotNightItem(bad), [], `instant ${bad}`);
  }
  assert.deepEqual(kindleBallotNightItem(null), []);
  assert.equal(kindleBallotNightItem(0).length, 1, 'a finite instant, even 0, is not guarded away');
});

test('the item uses the existing kindle-ballot-night template verbatim', () => {
  const row = pressPack('kindle').templates.find((item) => item.id === 'kindle-ballot-night');
  assert.equal(row.headline, TITLE);
  assert.equal(row.body.join(' '), TEXT);
  assert.deepEqual(kindleBallotNightNewsItems(START, MORNING), [{ id: `kindle:ballot-night:${B1}`, title: TITLE, text: TEXT, occurredAt: B1, source: 'deterministic' }]);
  assert.equal('kind' in kindleBallotNightNewsItems(START, MORNING)[0], false, 'no kind, so no State Media or decree label');
  const src = readFileSync(new URL('../lib/kindle-ballot-night-ceremony.ts', import.meta.url), 'utf8');
  assert.equal(src.includes(TITLE), false, 'no copy is duplicated in the ceremony module');
  assert.equal(src.includes('grills'), false);
  assert.equal(src.includes('kindle-first-ballot'), false, 'the second Ballot template is not used');
});

async function seed(t, backend, { flag = true, anchor = String(START), now = MORNING } = {}) {
  const r = await localRuntime({ backend });
  t.after(() => r.close());
  r.setNow(now);
  if (flag) r.setFixtureEnv(FLAG, 'true');
  if (anchor !== null) r.setFixtureEnv(ANCHOR, anchor);
  return r;
}

const NATIONS = { kindle: 'Kindle Press', aurelle: 'Aurelle Court Gazette', korund: 'Korund State Media' };
async function edition(r, nation) {
  await r.db.prepare('UPDATE citizens SET nation_id=? WHERE clerk_user_id=?').bind(nation, 'alice').run();
  const res = await r.call('news', 'alice');
  assert.equal(res.status, 200);
  assert.equal(res.data.nationId, nation);
  assert.equal(res.data.title, NATIONS[nation]);
  return res.data;
}
const ballotItems = (data) => (data?.items ?? []).filter((item) => String(item.id).startsWith('kindle:ballot-night:'));
const counted = async (r, nation) => {
  const prepare = r.db.prepare.bind(r.db);
  const seen = [];
  r.db.prepare = (q) => { seen.push(q); return prepare(q); };
  try { return { data: await edition(r, nation), seen }; } finally { r.db.prepare = prepare; }
};

for (const backend of backends) {
  test(`flag off: Kindle edition is byte-identical and costs the same queries (${backend})`, async (t) => {
    const r = await seed(t, backend, { flag: false });
    const unset = await counted(r, 'kindle');
    assert.deepEqual(ballotItems(unset.data), []);
    r.setFixtureEnv(FLAG, 'false');
    const off = await counted(r, 'kindle');
    assert.deepEqual(ballotItems(off.data), []);
    assert.equal(JSON.stringify(off.data.items), JSON.stringify(unset.data.items));
    r.setFixtureEnv(FLAG, 'true');
    r.setNow(MID_TERM);
    const midOn = await counted(r, 'kindle');
    r.setFixtureEnv(FLAG, 'false');
    const midOff = await counted(r, 'kindle');
    assert.equal(JSON.stringify(midOn.data.items), JSON.stringify(midOff.data.items), 'flag on, not Ballot Night: edition unchanged');
    assert.deepEqual(midOn.seen, midOff.seen, 'same queries, same order');
    r.setNow(MORNING);
    r.setFixtureEnv(FLAG, 'true');
    const dayOn = await counted(r, 'kindle');
    r.setFixtureEnv(FLAG, 'false');
    const dayOff = await counted(r, 'kindle');
    assert.equal(dayOn.seen.length, dayOff.seen.length, 'the ceremony adds no query on Ballot Night either');
    assert.deepEqual(ballotItems(dayOff.data), []);
  });

  test(`Ballot Night flag on adds one Kindle item on the day only (${backend})`, async (t) => {
    const r = await seed(t, backend);
    r.setFixtureEnv(FLAG, 'false');
    const base = JSON.stringify((await edition(r, 'kindle')).items);
    r.setFixtureEnv(FLAG, 'true');
    const on = await edition(r, 'kindle');
    const items = ballotItems(on);
    assert.equal(items.length, 1);
    assert.deepEqual(items[0], { id: `kindle:ballot-night:${B1}`, title: TITLE, text: TEXT, occurredAt: B1, source: 'deterministic' });
    assert.equal(JSON.stringify(on.items.filter((item) => !String(item.id).startsWith('kindle:ballot-night:'))), JSON.stringify(JSON.parse(base).filter((item) => !String(item.id).startsWith('kindle:ballot-night:'))), 'every other item is unchanged');
    r.setNow(EVENING);
    assert.equal(ballotItems(await edition(r, 'kindle')).length, 1, 'after the close instant on the same UTC day');
    r.setNow(NEXT_MORNING);
    assert.deepEqual(ballotItems(await edition(r, 'kindle')), [], 'the day after');
    r.setNow(DAY_START - 1);
    assert.deepEqual(ballotItems(await edition(r, 'kindle')), [], 'the day before');
  });

  test(`no item for an unset or malformed anchor on the route (${backend})`, async (t) => {
    for (const anchor of [null, '', 'abc', '-5', '1.5', '0', '1760000000000000']) {
      const r = await seed(t, backend, { anchor });
      assert.deepEqual(ballotItems(await edition(r, 'kindle')), [], `anchor ${JSON.stringify(anchor)}`);
    }
  });

  test(`Aurelle and Korund editions are unchanged on Ballot Night (${backend})`, async (t) => {
    const r = await seed(t, backend);
    for (const nation of ['aurelle', 'korund']) {
      r.setFixtureEnv(FLAG, 'false');
      const off = await edition(r, nation);
      r.setFixtureEnv(FLAG, 'true');
      const on = await edition(r, nation);
      assert.deepEqual(ballotItems(on), [], nation);
      assert.equal(JSON.stringify(on.items), JSON.stringify(off.items), `${nation} edition byte-identical flag on vs off`);
    }
  });
}

test('newsEditionOptions passes ballotNight only when the election-clock flag is on', async (t) => {
  const r = await localRuntime();
  t.after(() => r.close());
  const news = await r.importModule('lib/national-news.ts');
  assert.equal('ballotNight' in news.newsEditionOptions({}, 'alice'), false);
  assert.equal('ballotNight' in news.newsEditionOptions({ [FLAG]: 'false', [ANCHOR]: String(START) }, 'alice'), false);
  assert.equal('ballotNight' in news.newsEditionOptions({ HARIMU_AURELLE_CORONATION_DAY_ENABLED: 'true', [ANCHOR]: String(START) }, 'alice'), false);
  assert.deepEqual(news.newsEditionOptions({ [FLAG]: 'true', [ANCHOR]: String(START) }, 'alice').ballotNight, { cycleStartSeconds: START });
  assert.deepEqual(news.newsEditionOptions({ [FLAG]: 'true' }, 'alice').ballotNight, { cycleStartSeconds: null });
  assert.deepEqual(news.newsEditionOptions({ [FLAG]: 'true', [ANCHOR]: 'abc' }, 'alice').ballotNight, { cycleStartSeconds: null });
  for (const nation of ['aurelle', 'korund']) {
    const data = await news.readNationalNews(r.db, nation, MORNING, { ballotNight: { cycleStartSeconds: START } });
    assert.deepEqual(ballotItems(data), [], nation);
  }
  assert.equal(ballotItems(await news.readNationalNews(r.db, 'kindle', MORNING, { ballotNight: { cycleStartSeconds: START } })).length, 1);
  assert.deepEqual(ballotItems(await news.readNationalNews(r.db, 'kindle', MORNING, {})), []);
  assert.deepEqual(ballotItems(await news.readNationalNews(r.db, 'kindle', MORNING, { ballotNight: { cycleStartSeconds: null } })), []);
});

test('mutants die: UTC-day window, genuine instants, finite guard, template, Kindle-only edition, flag-off identity (mutantTree copies only, never lib/)', () => {
  const unit = 'tests/kindle-ballot-night-1645.test.mjs';
  const cases = [
    { file: 'lib/kindle-ballot-night-ceremony.ts', find: 'if (utcDayStartMs(next) === day) return next;', replace: 'if (next >= now) return next;', pattern: 'Ballot Night window' },
    { file: 'lib/kindle-ballot-night-ceremony.ts', find: 'if (utcDayStartMs(next) === day) return next;', replace: 'if (utcDayStartMs(next - 1) === day) return next;', pattern: 'Ballot Night window' },
    { file: 'lib/kindle-ballot-night-ceremony.ts', find: 'utcDayStartMs(last) === day) return last;', replace: 'last <= now) return last;', pattern: 'Ballot Night window' },
    { file: 'lib/kindle-ballot-night-ceremony.ts', find: 'utcDayStartMs(last) === day) return last;', replace: 'false) return last;', pattern: 'Ballot Night window' },
    { file: 'lib/kindle-ballot-night-ceremony.ts', find: 'kindleElectionClock(cycleStartSeconds, last - 1)?.nextBallotNightAt === last && ', replace: '', pattern: 'no phantom Ballot Night' },
    { file: 'lib/kindle-ballot-night-ceremony.ts', find: 'if (at === null || !Number.isFinite(at)) return [];', replace: 'if (at === null) return [];', pattern: 'non-finite clock or instant' },
    { file: 'lib/kindle-ballot-night-ceremony.ts', find: "item.id === 'kindle-ballot-night'", replace: "item.id === 'kindle-first-ballot'", pattern: 'existing kindle-ballot-night template verbatim' },
    { file: 'lib/kindle-ballot-night-ceremony.ts', find: "source: 'deterministic' as const", replace: "source: 'system' as const", pattern: 'existing kindle-ballot-night template verbatim' },
    { file: 'lib/kindle-ballot-night-ceremony.ts', find: "source: 'deterministic' as const }", replace: "source: 'deterministic' as const, kind: 'template' as const }", pattern: 'existing kindle-ballot-night template verbatim' },
    { file: 'lib/national-news.ts', find: "nationId==='kindle'&&options.ballotNight", replace: 'options.ballotNight', pattern: 'Aurelle and Korund editions are unchanged' },
    { file: 'lib/national-news.ts', find: "nationId==='kindle'&&options.ballotNight", replace: "nationId==='kindle'", pattern: 'flag off: Kindle edition is byte-identical' },
    { file: 'lib/national-news.ts', find: "flagOn(raw, 'HARIMU_KINDLE_ELECTION_CLOCK_ENABLED') ?", replace: 'true ?', pattern: 'newsEditionOptions passes ballotNight' },
    { file: 'lib/national-news.ts', find: "kindleCycleStartAt(raw as { HARIMU_KINDLE_CYCLE_START_AT?: string })", replace: 'null', pattern: 'adds one Kindle item on the day only' },
    { file: 'lib/national-news.ts', find: 'kindleBallotNightNewsItems(options.ballotNight.cycleStartSeconds,now)', replace: 'kindleBallotNightNewsItems(options.ballotNight.cycleStartSeconds,now+172_800_000)', pattern: 'adds one Kindle item on the day only' },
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
