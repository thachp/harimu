/** #1663: Kindle Founders' Forge Day ceremony on the #1145 clock (docs §7.1 holidays: "Founders' Forge Day: anniversary of the Republic; open-market fair").
 *  Window = the real UTC day of each #1145 Founders' Forge Day instant (30 real days from the Unix-epoch Varkand anchor), same rule as
 *  #1616 / #1623 / #1626 / #1637 / #1645. ARC on #1663 (copy option two): the #209 festival catalog entry `founders-forge-day`
 *  (lib/festival-copy.ts) verbatim, source 'deterministic', no kind. A non-finite clock or instant emits nothing (#1643). Rides
 *  HARIMU_KINDLE_FOUNDERS_FORGE_DAY_ENABLED (no new flag, no migration). Flag off: the Kindle edition is byte-identical and costs the same queries.
 *  Mutants run in mutantTree() copies only. The mutant baseline accepts both Node 22's "# pass N" and Node 24's "ℹ pass N" (the #1659 fix). */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { nationFestivalCopy } from '../lib/festival-copy.ts';
import { kindleFoundersForgeDayAt, kindleFoundersForgeItem, kindleFoundersForgeNewsItems } from '../lib/kindle-founders-forge-ceremony.ts';
import { KINDLE_FOUNDERS_FORGE_MS, kindleNextFoundersForgeDayAt } from '../lib/kindle-founders-forge-day.ts';
import { utcDayStartMs } from '../lib/korund-production-drive.ts';
import { VARKAND_CHAIR_ANCHOR_MS } from '../lib/varkand-directorate.ts';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';

const DAY = 86_400_000;
const HOUR = 3_600_000;
const FLAG = 'HARIMU_KINDLE_FOUNDERS_FORGE_DAY_ENABLED';
const CYCLE = KINDLE_FOUNDERS_FORGE_MS;
/** The first Founders' Forge Day is one cycle after the anchor (the Unix epoch); F1 is the next one. */
const F0 = VARKAND_CHAIR_ANCHOR_MS + CYCLE;
const F1 = F0 + CYCLE;
const DAY_START = utcDayStartMs(F1);
const MORNING = DAY_START + 6 * HOUR;
const EVENING = DAY_START + 18 * HOUR;
const NEXT_MORNING = DAY_START + DAY + 6 * HOUR;
const MID_CYCLE = F1 + 15 * DAY;
const TITLE = "Founders' Forge Day";
const TEXT = "The Republic's anniversary, celebrated with an open-market fair.";
const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];

test("Founders' Forge Day window is the UTC day of the 1145 instant, at midnight and not the day after", () => {
  assert.equal(CYCLE, 30 * DAY, 'fixture: 30 real days');
  assert.equal(kindleNextFoundersForgeDayAt(F1 - 1), F1, 'fixture: F1 is a real 1145 Founders\' Forge Day');
  assert.equal(kindleFoundersForgeDayAt(DAY_START), F1, 'first millisecond of the UTC day, the instant itself');
  assert.equal(kindleFoundersForgeDayAt(MORNING), F1);
  assert.equal(kindleFoundersForgeDayAt(EVENING), F1, 'later on the same UTC day');
  assert.equal(kindleFoundersForgeDayAt(DAY_START + DAY - 1), F1, 'last millisecond of the UTC day');
  assert.equal(kindleFoundersForgeDayAt(DAY_START - 1), null, 'the UTC day before');
  assert.equal(kindleFoundersForgeDayAt(DAY_START + DAY), null, 'the UTC day after');
  assert.equal(kindleFoundersForgeDayAt(NEXT_MORNING), null);
  assert.equal(kindleFoundersForgeDayAt(MID_CYCLE), null);
  assert.equal(kindleFoundersForgeDayAt(F0 + 6 * HOUR), F0, 'the first Founders\' Forge Day works too');
  assert.equal(kindleFoundersForgeDayAt(F0 + DAY + 1), null);
});

test("no phantom Founders' Forge Day on the anchor's UTC day or before the anchor", () => {
  assert.equal(kindleFoundersForgeDayAt(VARKAND_CHAIR_ANCHOR_MS), null, 'the anchor is not a Founders\' Forge Day');
  assert.equal(kindleFoundersForgeDayAt(VARKAND_CHAIR_ANCHOR_MS + 6 * HOUR), null);
  assert.equal(kindleFoundersForgeDayAt(VARKAND_CHAIR_ANCHOR_MS + DAY - 1), null);
  assert.equal(kindleFoundersForgeDayAt(-5 * DAY), null, 'before the anchor');
  assert.deepEqual(kindleFoundersForgeNewsItems(VARKAND_CHAIR_ANCHOR_MS + 6 * HOUR), []);
});

test('a non-finite clock or instant emits nothing, as 1643', () => {
  for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    assert.equal(kindleFoundersForgeDayAt(bad), null, `clock ${bad}`);
    assert.deepEqual(kindleFoundersForgeNewsItems(bad), [], `clock ${bad}`);
    assert.deepEqual(kindleFoundersForgeItem(bad), [], `instant ${bad}`);
  }
  assert.deepEqual(kindleFoundersForgeItem(null), []);
});

test("the item uses the 209 founders-forge-day festival entry verbatim", () => {
  const row = nationFestivalCopy.kindle.find((item) => item.id === 'founders-forge-day');
  assert.equal(row.name, TITLE);
  assert.equal(row.text, TEXT);
  assert.deepEqual(kindleFoundersForgeNewsItems(MORNING), [{ id: `kindle:founders-forge-day:${F1}`, title: TITLE, text: TEXT, occurredAt: F1, source: 'deterministic' }]);
  assert.equal('kind' in kindleFoundersForgeNewsItems(MORNING)[0], false, 'no kind, so no State Media or decree label');
  const src = readFileSync(new URL('../lib/kindle-founders-forge-ceremony.ts', import.meta.url), 'utf8');
  assert.equal(src.includes(TEXT), false, 'no copy is duplicated in the ceremony module');
  assert.equal(src.includes("item.id === 'market-bell'"), false, 'the market-bell festival entry is not used');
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
const forgeItems = (data) => (data?.items ?? []).filter((item) => String(item.id).startsWith('kindle:founders-forge-day:'));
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
    assert.deepEqual(forgeItems(unset.data), []);
    r.setFixtureEnv(FLAG, 'false');
    const off = await counted(r, 'kindle');
    assert.deepEqual(forgeItems(off.data), []);
    assert.equal(JSON.stringify(off.data.items), JSON.stringify(unset.data.items));
    r.setFixtureEnv(FLAG, 'true');
    r.setNow(MID_CYCLE);
    const midOn = await counted(r, 'kindle');
    r.setFixtureEnv(FLAG, 'false');
    const midOff = await counted(r, 'kindle');
    assert.equal(JSON.stringify(midOn.data.items), JSON.stringify(midOff.data.items), "flag on, not Founders' Forge Day: edition unchanged");
    assert.deepEqual(midOn.seen, midOff.seen, 'same queries, same order');
    r.setNow(MORNING);
    r.setFixtureEnv(FLAG, 'true');
    const dayOn = await counted(r, 'kindle');
    r.setFixtureEnv(FLAG, 'false');
    const dayOff = await counted(r, 'kindle');
    assert.equal(dayOn.seen.length, dayOff.seen.length, "the ceremony adds no query on Founders' Forge Day either");
    assert.deepEqual(forgeItems(dayOff.data), []);
  });

  test(`Founders' Forge flag on adds one Kindle item on the day only (${backend})`, async (t) => {
    const r = await seed(t, backend);
    r.setFixtureEnv(FLAG, 'false');
    const base = JSON.stringify((await edition(r, 'kindle')).items);
    r.setFixtureEnv(FLAG, 'true');
    const on = await edition(r, 'kindle');
    const items = forgeItems(on);
    assert.equal(items.length, 1);
    assert.deepEqual(items[0], { id: `kindle:founders-forge-day:${F1}`, title: TITLE, text: TEXT, occurredAt: F1, source: 'deterministic' });
    assert.equal(JSON.stringify(on.items.filter((item) => !String(item.id).startsWith('kindle:founders-forge-day:'))), JSON.stringify(JSON.parse(base)), 'every other item is unchanged');
    r.setNow(EVENING);
    assert.equal(forgeItems(await edition(r, 'kindle')).length, 1, 'later on the same UTC day');
    r.setNow(NEXT_MORNING);
    assert.deepEqual(forgeItems(await edition(r, 'kindle')), [], 'the day after');
    r.setNow(DAY_START - 1);
    assert.deepEqual(forgeItems(await edition(r, 'kindle')), [], 'the day before');
  });

  test(`Aurelle and Korund editions are unchanged on Founders' Forge Day (${backend})`, async (t) => {
    const r = await seed(t, backend);
    for (const nation of ['aurelle', 'korund']) {
      r.setFixtureEnv(FLAG, 'false');
      const off = await edition(r, nation);
      r.setFixtureEnv(FLAG, 'true');
      const on = await edition(r, nation);
      assert.deepEqual(forgeItems(on), [], nation);
      assert.equal(JSON.stringify(on.items), JSON.stringify(off.items), `${nation} edition byte-identical flag on vs off`);
    }
  });
}

test("newsEditionOptions passes foundersForgeDay only when the Founders' Forge flag is on", async (t) => {
  const r = await localRuntime();
  t.after(() => r.close());
  const news = await r.importModule('lib/national-news.ts');
  assert.equal('foundersForgeDay' in news.newsEditionOptions({}, 'alice'), false);
  assert.equal('foundersForgeDay' in news.newsEditionOptions({ [FLAG]: 'false' }, 'alice'), false);
  assert.equal('foundersForgeDay' in news.newsEditionOptions({ HARIMU_KINDLE_ELECTION_CLOCK_ENABLED: 'true' }, 'alice'), false);
  assert.equal(news.newsEditionOptions({ [FLAG]: 'true' }, 'alice').foundersForgeDay, true);
  for (const nation of ['aurelle', 'korund']) {
    assert.deepEqual(forgeItems(await news.readNationalNews(r.db, nation, MORNING, { foundersForgeDay: true })), [], nation);
  }
  assert.equal(forgeItems(await news.readNationalNews(r.db, 'kindle', MORNING, { foundersForgeDay: true })).length, 1);
  assert.deepEqual(forgeItems(await news.readNationalNews(r.db, 'kindle', MORNING, {})), []);
});

test('mutants die: UTC-day window, anchor phantom, finite guard, festival copy, label, Kindle-only edition, flag gate (mutantTree copies only, never lib/)', () => {
  const unit = 'tests/kindle-founders-forge-day-1663.test.mjs';
  const cases = [
    { file: 'lib/kindle-founders-forge-ceremony.ts', find: 'if (utcDayStartMs(next) === day) return next;', replace: 'if (next >= now) return next;', pattern: "Founders' Forge Day window" },
    { file: 'lib/kindle-founders-forge-ceremony.ts', find: 'if (utcDayStartMs(next) === day) return next;', replace: 'if (utcDayStartMs(next - 1) === day) return next;', pattern: "Founders' Forge Day window" },
    { file: 'lib/kindle-founders-forge-ceremony.ts', find: 'utcDayStartMs(last) === day) return last;', replace: 'last <= now) return last;', pattern: "Founders' Forge Day window" },
    { file: 'lib/kindle-founders-forge-ceremony.ts', find: 'utcDayStartMs(last) === day) return last;', replace: 'false) return last;', pattern: "Founders' Forge Day window" },
    { file: 'lib/kindle-founders-forge-ceremony.ts', find: 'last > VARKAND_CHAIR_ANCHOR_MS && ', replace: '', pattern: 'no phantom' },
    { file: 'lib/kindle-founders-forge-ceremony.ts', find: '  if (!Number.isFinite(nowMs)) return null; // #1643', replace: '  if (Number.isNaN(nowMs)) return nowMs - nowMs; // #1643', pattern: 'non-finite clock or instant' },
    { file: 'lib/kindle-founders-forge-ceremony.ts', find: 'if (at === null || !Number.isFinite(at)) return [];', replace: 'if (at === null) return [];', pattern: 'non-finite clock or instant' },
    { file: 'lib/kindle-founders-forge-ceremony.ts', find: "item.id === 'founders-forge-day'", replace: "item.id === 'market-bell'", pattern: 'festival entry verbatim' },
    { file: 'lib/kindle-founders-forge-ceremony.ts', find: "source: 'deterministic' as const", replace: "source: 'system' as const", pattern: 'festival entry verbatim' },
    { file: 'lib/kindle-founders-forge-ceremony.ts', find: "source: 'deterministic' as const }", replace: "source: 'deterministic' as const, kind: 'template' as const }", pattern: 'festival entry verbatim' },
    { file: 'lib/national-news.ts', find: "nationId==='kindle'&&options.foundersForgeDay", replace: 'options.foundersForgeDay', pattern: 'Aurelle and Korund editions are unchanged' },
    { file: 'lib/national-news.ts', find: "nationId==='kindle'&&options.foundersForgeDay", replace: "nationId==='kindle'", pattern: 'flag off: Kindle edition is byte-identical' },
    { file: 'lib/national-news.ts', find: "flagOn(raw, 'HARIMU_KINDLE_FOUNDERS_FORGE_DAY_ENABLED') ?", replace: 'true ?', pattern: 'newsEditionOptions passes foundersForgeDay' },
    { file: 'lib/national-news.ts', find: 'kindleFoundersForgeNewsItems(now)', replace: 'kindleFoundersForgeNewsItems(now+172_800_000)', pattern: 'adds one Kindle item on the day only' },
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
