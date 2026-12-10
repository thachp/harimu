/** #1671: Kindle Market Bell ceremony on the #1164 clock (docs §7.1 holidays: "Market Bell: stock-exchange opening anniversary").
 *  Window = the real UTC day of each #1164 Market Bell instant (30 real days from the Unix-epoch Varkand anchor), same rule as
 *  #1616 / #1623 / #1626 / #1637 / #1645 / #1663. ARC on #1671: the #209 festival catalog entry `market-bell` (lib/festival-copy.ts) verbatim,
 *  source 'deterministic', no kind, id kindle:market-bell:<at>. A non-finite clock or instant emits nothing (#1643). Rides
 *  HARIMU_KINDLE_MARKET_BELL_ENABLED (no new flag, no migration). Flag off: the Kindle edition is byte-identical and costs the same queries.
 *  Shared day: all three Kindle holidays at one instant, push order Ballot Night, Founders' Forge Day, Market Bell (ARC on #1671).
 *  Also pins the lib/festival-copy.ts header fix (QA3 nit on #1668). Mutants run in mutantTree() copies only. The mutant baseline accepts both
 *  Node 22's "# pass N" and Node 24's "ℹ pass N" (the #1659 fix). */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { nationFestivalCopy } from '../lib/festival-copy.ts';
import { kindleElectionClock } from '../lib/kindle-election.ts';
import { kindleFoundersForgeDayAt } from '../lib/kindle-founders-forge-ceremony.ts';
import { kindleMarketBellAt, kindleMarketBellItem, kindleMarketBellNewsItems } from '../lib/kindle-market-bell-ceremony.ts';
import { KINDLE_MARKET_BELL_MS, kindleNextMarketBellAt } from '../lib/kindle-market-bell.ts';
import { utcDayStartMs } from '../lib/korund-production-drive.ts';
import { VARKAND_CHAIR_ANCHOR_MS } from '../lib/varkand-directorate.ts';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';

const DAY = 86_400_000;
const HOUR = 3_600_000;
const FLAG = 'HARIMU_KINDLE_MARKET_BELL_ENABLED';
const FORGE_FLAG = 'HARIMU_KINDLE_FOUNDERS_FORGE_DAY_ENABLED';
const CYCLE = KINDLE_MARKET_BELL_MS;
/** The first Market Bell is one cycle after the anchor (the Unix epoch); M1 is the next one. */
const M0 = VARKAND_CHAIR_ANCHOR_MS + CYCLE;
const M1 = M0 + CYCLE;
const DAY_START = utcDayStartMs(M1);
const MORNING = DAY_START + 6 * HOUR;
const EVENING = DAY_START + 18 * HOUR;
const NEXT_MORNING = DAY_START + DAY + 6 * HOUR;
const MID_CYCLE = M1 + 15 * DAY;
const TITLE = 'Market Bell';
const TEXT = "The anniversary of the stock exchange's opening. Traders ring in the day.";
const FORGE_TITLE = "Founders' Forge Day";
/** The three Kindle ceremony pushes in lib/national-news.ts, in shipped order (Ballot Night, Founders' Forge Day, Market Bell). */
const BALLOT_PUSH = " if(nationId==='kindle'&&options.ballotNight)items.push(...kindleBallotNightNewsItems(options.ballotNight.cycleStartSeconds,now)); // #1645 kindle-ballot-night Press template on the #1117 Ballot Night UTC day";
const FORGE_PUSH = " if(nationId==='kindle'&&options.foundersForgeDay)items.push(...kindleFoundersForgeNewsItems(now)); // #1663 #209 founders-forge-day festival entry on the #1145 Founders' Forge Day UTC day, after Ballot Night";
const BELL_PUSH = " if(nationId==='kindle'&&options.marketBell)items.push(...kindleMarketBellNewsItems(now)); // #1671 #209 market-bell festival entry on the #1164 Market Bell UTC day, after Founders' Forge Day";
const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];

test('Market Bell window is the UTC day of the 1164 instant, at midnight and not the day after', () => {
  assert.equal(CYCLE, 30 * DAY, 'fixture: 30 real days');
  assert.equal(kindleNextMarketBellAt(M1 - 1), M1, 'fixture: M1 is a real 1164 Market Bell');
  assert.equal(kindleMarketBellAt(DAY_START), M1, 'first millisecond of the UTC day, the instant itself');
  assert.equal(kindleMarketBellAt(MORNING), M1);
  assert.equal(kindleMarketBellAt(EVENING), M1, 'later on the same UTC day');
  assert.equal(kindleMarketBellAt(DAY_START + DAY - 1), M1, 'last millisecond of the UTC day');
  assert.equal(kindleMarketBellAt(DAY_START - 1), null, 'the UTC day before');
  assert.equal(kindleMarketBellAt(DAY_START + DAY), null, 'the UTC day after');
  assert.equal(kindleMarketBellAt(NEXT_MORNING), null);
  assert.equal(kindleMarketBellAt(MID_CYCLE), null);
  assert.equal(kindleMarketBellAt(M0 + 6 * HOUR), M0, 'the first Market Bell works too');
  assert.equal(kindleMarketBellAt(M0 + DAY + 1), null);
});

test("no phantom Market Bell on the anchor's UTC day or before the anchor", () => {
  assert.equal(kindleMarketBellAt(VARKAND_CHAIR_ANCHOR_MS), null, 'the anchor is not a Market Bell');
  assert.equal(kindleMarketBellAt(VARKAND_CHAIR_ANCHOR_MS + 6 * HOUR), null);
  assert.equal(kindleMarketBellAt(VARKAND_CHAIR_ANCHOR_MS + DAY - 1), null);
  assert.equal(kindleMarketBellAt(-5 * DAY), null, 'before the anchor');
  assert.deepEqual(kindleMarketBellNewsItems(VARKAND_CHAIR_ANCHOR_MS + 6 * HOUR), []);
});

test('a non-finite clock or instant emits nothing, as 1643', () => {
  for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    assert.equal(kindleMarketBellAt(bad), null, `clock ${bad}`);
    assert.deepEqual(kindleMarketBellNewsItems(bad), [], `clock ${bad}`);
    assert.deepEqual(kindleMarketBellItem(bad), [], `instant ${bad}`);
  }
  assert.deepEqual(kindleMarketBellItem(null), []);
});

test('the item uses the 209 market-bell festival entry verbatim', () => {
  const row = nationFestivalCopy.kindle.find((item) => item.id === 'market-bell');
  assert.equal(row.name, TITLE);
  assert.equal(row.text, TEXT);
  assert.deepEqual(kindleMarketBellNewsItems(MORNING), [{ id: `kindle:market-bell:${M1}`, title: TITLE, text: TEXT, occurredAt: M1, source: 'deterministic' }]);
  assert.equal('kind' in kindleMarketBellNewsItems(MORNING)[0], false, 'no kind, so no State Media or decree label');
  const src = readFileSync(new URL('../lib/kindle-market-bell-ceremony.ts', import.meta.url), 'utf8');
  assert.equal(src.includes(TEXT), false, 'no copy is duplicated in the ceremony module');
  assert.equal(src.includes("item.id === 'founders-forge-day'"), false, "the founders-forge-day festival entry is not used");
});

test('festival-copy header no longer says it is not read by any screen (QA3 nit on 1668)', () => {
  const src = readFileSync(new URL('../lib/festival-copy.ts', import.meta.url), 'utf8');
  const header = src.slice(0, src.indexOf('import '));
  assert.equal(header.indexOf('not read by any screen yet'), -1);
  assert.notEqual(header.indexOf('#1668'), -1, 'the header names the Founders\' Forge Day reader');
  assert.notEqual(header.indexOf('#1671'), -1, 'the header names the Market Bell reader');
  const forge = readFileSync(new URL('../lib/kindle-founders-forge-ceremony.ts', import.meta.url), 'utf8');
  assert.notEqual(forge.indexOf("from './festival-copy.ts'"), -1, 'fixture: #1668 reads lib/festival-copy.ts');
});

async function seed(t, backend, { flag = true, now = MORNING } = {}) {
  const r = await localRuntime({ backend });
  t.after(() => r.close());
  r.setNow(now);
  if (flag) r.setFixtureEnv(FLAG, 'true');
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
const bellItems = (data) => (data?.items ?? []).filter((item) => String(item.id).startsWith('kindle:market-bell:'));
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
    assert.deepEqual(bellItems(unset.data), []);
    r.setFixtureEnv(FLAG, 'false');
    const off = await counted(r, 'kindle');
    assert.deepEqual(bellItems(off.data), []);
    assert.equal(JSON.stringify(off.data.items), JSON.stringify(unset.data.items));
    r.setFixtureEnv(FLAG, 'true');
    r.setNow(MID_CYCLE);
    const midOn = await counted(r, 'kindle');
    r.setFixtureEnv(FLAG, 'false');
    const midOff = await counted(r, 'kindle');
    assert.equal(JSON.stringify(midOn.data.items), JSON.stringify(midOff.data.items), 'flag on, not Market Bell: edition unchanged');
    assert.deepEqual(midOn.seen, midOff.seen, 'same queries, same order');
    r.setNow(MORNING);
    r.setFixtureEnv(FLAG, 'true');
    const dayOn = await counted(r, 'kindle');
    r.setFixtureEnv(FLAG, 'false');
    const dayOff = await counted(r, 'kindle');
    assert.equal(dayOn.seen.length, dayOff.seen.length, 'the ceremony adds no query on Market Bell either');
    assert.deepEqual(bellItems(dayOff.data), []);
  });

  test(`Market Bell flag on adds one Kindle item on the day only (${backend})`, async (t) => {
    const r = await seed(t, backend);
    r.setFixtureEnv(FLAG, 'false');
    const base = JSON.stringify((await edition(r, 'kindle')).items);
    r.setFixtureEnv(FLAG, 'true');
    const on = await edition(r, 'kindle');
    const items = bellItems(on);
    assert.equal(items.length, 1);
    assert.deepEqual(items[0], { id: `kindle:market-bell:${M1}`, title: TITLE, text: TEXT, occurredAt: M1, source: 'deterministic' });
    assert.equal(JSON.stringify(on.items.filter((item) => !String(item.id).startsWith('kindle:market-bell:'))), JSON.stringify(JSON.parse(base)), 'every other item is unchanged');
    r.setNow(EVENING);
    assert.equal(bellItems(await edition(r, 'kindle')).length, 1, 'later on the same UTC day');
    r.setNow(NEXT_MORNING);
    assert.deepEqual(bellItems(await edition(r, 'kindle')), [], 'the day after');
    r.setNow(DAY_START - 1);
    assert.deepEqual(bellItems(await edition(r, 'kindle')), [], 'the day before');
  });

  test(`Aurelle and Korund editions are unchanged on Market Bell (${backend})`, async (t) => {
    const r = await seed(t, backend);
    for (const nation of ['aurelle', 'korund']) {
      r.setFixtureEnv(FLAG, 'false');
      const off = await edition(r, nation);
      r.setFixtureEnv(FLAG, 'true');
      const on = await edition(r, nation);
      assert.deepEqual(bellItems(on), [], nation);
      assert.equal(JSON.stringify(on.items), JSON.stringify(off.items), `${nation} edition byte-identical flag on vs off`);
    }
  });
}

test('newsEditionOptions passes marketBell only when the Market Bell flag is on', async (t) => {
  const r = await localRuntime();
  t.after(() => r.close());
  const news = await r.importModule('lib/national-news.ts');
  assert.equal('marketBell' in news.newsEditionOptions({}, 'alice'), false);
  assert.equal('marketBell' in news.newsEditionOptions({ [FLAG]: 'false' }, 'alice'), false);
  assert.equal('marketBell' in news.newsEditionOptions({ [FORGE_FLAG]: 'true' }, 'alice'), false);
  assert.equal(news.newsEditionOptions({ [FLAG]: 'true' }, 'alice').marketBell, true);
  for (const nation of ['aurelle', 'korund']) {
    assert.deepEqual(bellItems(await news.readNationalNews(r.db, nation, MORNING, { marketBell: true })), [], nation);
  }
  assert.equal(bellItems(await news.readNationalNews(r.db, 'kindle', MORNING, { marketBell: true })).length, 1);
  assert.deepEqual(bellItems(await news.readNationalNews(r.db, 'kindle', MORNING, {})), []);
});

/** Shared day (ARC on #1671, extends the #1668 shared-day test). Ballot Night = cycle start + 30 d + 72 h = cycle start + 33 d, so with a cycle
 *  start of 27 real days (2,332,800 s, 1970-01-28 00:00 UTC) the first Ballot Night is 60 d after the epoch. Market Bell and Founders' Forge Day
 *  (#1145 / #1164) are both 30 d cycles from the epoch, so the second of each is also 60 d after the epoch (1970-03-02 00:00 UTC). All three
 *  instants coincide, the edition sorts by occurredAt descending, and equal instants keep push order: Ballot Night, Founders' Forge Day, Market Bell. */
const SHARED_START = 27 * 86_400;
const SHARED_AT = M1;
const ELECTION_FLAG = 'HARIMU_KINDLE_ELECTION_CLOCK_ENABLED';
const ANCHOR = 'HARIMU_KINDLE_CYCLE_START_AT';

for (const backend of backends) {
  test(`shared day: Ballot Night, then Founders' Forge Day, then Market Bell (${backend})`, async (t) => {
    const r = await localRuntime({ backend });
    t.after(() => r.close());
    assert.equal(kindleElectionClock(SHARED_START, SHARED_AT - 1).nextBallotNightAt, SHARED_AT, 'fixture: the Ballot Night instant is M1');
    assert.equal(kindleFoundersForgeDayAt(SHARED_AT), SHARED_AT, "fixture: M1 is a Founders' Forge Day instant");
    assert.equal(kindleMarketBellAt(SHARED_AT), SHARED_AT, 'fixture: M1 is a Market Bell instant');
    r.setNow(SHARED_AT + 6 * HOUR);
    for (const flag of [ELECTION_FLAG, FORGE_FLAG, FLAG]) r.setFixtureEnv(flag, 'true');
    r.setFixtureEnv(ANCHOR, String(SHARED_START));
    const data = await edition(r, 'kindle');
    const ids = data.items.map((item) => String(item.id));
    const ballot = ids.indexOf(`kindle:ballot-night:${SHARED_AT}`);
    const forge = ids.indexOf(`kindle:founders-forge-day:${SHARED_AT}`);
    const bell = ids.indexOf(`kindle:market-bell:${SHARED_AT}`);
    assert.notEqual(ballot, -1, 'Ballot Night item present');
    assert.notEqual(forge, -1, "Founders' Forge Day item present");
    assert.notEqual(bell, -1, 'Market Bell item present');
    assert.equal(data.items[ballot].occurredAt, SHARED_AT);
    assert.equal(data.items[forge].occurredAt, SHARED_AT);
    assert.equal(data.items[bell].occurredAt, SHARED_AT, 'same instant, so order is push order');
    assert.equal(forge, ballot + 1, `Ballot Night (indexOf ${ballot}) right before Founders' Forge Day (indexOf ${forge})`);
    assert.equal(bell, forge + 1, `Founders' Forge Day (indexOf ${forge}) right before Market Bell (indexOf ${bell})`);
  });

  test(`Founders' Forge Day and Market Bell share every UTC day: Founders' Forge Day first (${backend})`, async (t) => {
    const r = await seed(t, backend);
    r.setFixtureEnv(FORGE_FLAG, 'true');
    const data = await edition(r, 'kindle');
    const ids = data.items.map((item) => String(item.id));
    const forge = ids.indexOf(`kindle:founders-forge-day:${M1}`);
    const bell = ids.indexOf(`kindle:market-bell:${M1}`);
    assert.notEqual(forge, -1);
    assert.notEqual(bell, -1);
    assert.equal(bell, forge + 1, `Founders' Forge Day (indexOf ${forge}) right before Market Bell (indexOf ${bell})`);
    assert.equal(data.items[forge].title, FORGE_TITLE);
  });
}

test('mutants die: UTC-day window, anchor phantom, finite guard, festival copy, label, Kindle-only edition, flag gate, push order, header (mutantTree copies only, never lib/)', () => {
  const unit = 'tests/kindle-market-bell-1671.test.mjs';
  const cases = [
    { file: 'lib/kindle-market-bell-ceremony.ts', find: 'if (utcDayStartMs(next) === day) return next;', replace: 'if (next >= now) return next;', pattern: 'Market Bell window' },
    { file: 'lib/kindle-market-bell-ceremony.ts', find: 'if (utcDayStartMs(next) === day) return next;', replace: 'if (utcDayStartMs(next - 1) === day) return next;', pattern: 'Market Bell window' },
    { file: 'lib/kindle-market-bell-ceremony.ts', find: 'utcDayStartMs(last) === day) return last;', replace: 'last <= now) return last;', pattern: 'Market Bell window' },
    { file: 'lib/kindle-market-bell-ceremony.ts', find: 'utcDayStartMs(last) === day) return last;', replace: 'false) return last;', pattern: 'Market Bell window' },
    { file: 'lib/kindle-market-bell-ceremony.ts', find: 'last > VARKAND_CHAIR_ANCHOR_MS && ', replace: '', pattern: 'no phantom' },
    { file: 'lib/kindle-market-bell-ceremony.ts', find: '  if (!Number.isFinite(nowMs)) return null; // #1643', replace: '  if (Number.isNaN(nowMs)) return nowMs - nowMs; // #1643', pattern: 'non-finite clock or instant' },
    { file: 'lib/kindle-market-bell-ceremony.ts', find: 'if (at === null || !Number.isFinite(at)) return [];', replace: 'if (at === null) return [];', pattern: 'non-finite clock or instant' },
    { file: 'lib/kindle-market-bell-ceremony.ts', find: "item.id === 'market-bell'", replace: "item.id === 'founders-forge-day'", pattern: 'festival entry verbatim' },
    { file: 'lib/kindle-market-bell-ceremony.ts', find: "source: 'deterministic' as const", replace: "source: 'system' as const", pattern: 'festival entry verbatim' },
    { file: 'lib/kindle-market-bell-ceremony.ts', find: "source: 'deterministic' as const }", replace: "source: 'deterministic' as const, kind: 'template' as const }", pattern: 'festival entry verbatim' },
    { file: 'lib/national-news.ts', find: "nationId==='kindle'&&options.marketBell", replace: 'options.marketBell', pattern: 'Aurelle and Korund editions are unchanged' },
    { file: 'lib/national-news.ts', find: "nationId==='kindle'&&options.marketBell", replace: "nationId==='kindle'", pattern: 'flag off: Kindle edition is byte-identical' },
    { file: 'lib/national-news.ts', find: "flagOn(raw, 'HARIMU_KINDLE_MARKET_BELL_ENABLED') ?", replace: 'true ?', pattern: 'newsEditionOptions passes marketBell' },
    { file: 'lib/national-news.ts', find: 'kindleMarketBellNewsItems(now)', replace: 'kindleMarketBellNewsItems(now+172_800_000)', pattern: 'adds one Kindle item on the day only' },
    // Shared-day order: swap the Founders' Forge Day and Market Bell pushes, and swap the Ballot Night and Market Bell pushes.
    { file: 'lib/national-news.ts', find: `${FORGE_PUSH}\n${BELL_PUSH}`, replace: `${BELL_PUSH}\n${FORGE_PUSH}`, pattern: 'share every UTC day' },
    { file: 'lib/national-news.ts', find: `${BALLOT_PUSH}\n${FORGE_PUSH}\n${BELL_PUSH}`, replace: `${BELL_PUSH}\n${FORGE_PUSH}\n${BALLOT_PUSH}`, pattern: 'shared day: Ballot Night' },
    { file: 'lib/festival-copy.ts', find: 'Content only, except that the Kindle Press edition reads the Kindle\n * entries for its holiday', replace: 'Content only:\n * not read by any screen yet. Holiday', pattern: 'festival-copy header' },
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
