/** #1623: People's Congress approval ceremony on the #1170 clock (docs §7.4).
 *  Window = the real UTC day of each #1170 timestamp, same rule as #1616 / #1608. Wires the existing korund-congress template.
 *  Ceremony only: no §9 ballots or Unrest. Rides HARIMU_KORUND_PEOPLES_CONGRESS_ENABLED (no new flag, no migration).
 *  Flag off: no peoplesCongress key, no Congress template. Mutants run in mutantTree() copies only. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { KORUND_PLAN_INTERVAL_MS, KORUND_QUOTA_RALLY_INTERVAL_MS } from '../lib/korund-plan-calendar.ts';
import { KORUND_PEOPLES_CONGRESS_CYCLE_MS } from '../lib/korund-peoples-congress.ts';
import { utcDayStartMs } from '../lib/korund-production-drive.ts';
import { korundPeoplesCongressDayAt, peoplesCongressNewsItems, readPeoplesCongress } from '../lib/korund-peoples-congress-day.ts';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';

const DAY = 86_400_000;
const FLAG = 'HARIMU_KORUND_PEOPLES_CONGRESS_ENABLED';
/** Second Congress (30 real days after the Unix-epoch Congress), midnight UTC. Not a Plan Day. */
const CONGRESS = KORUND_PEOPLES_CONGRESS_CYCLE_MS;
const DAY_START = utcDayStartMs(CONGRESS);
const MORNING = DAY_START + 6 * 3_600_000;
const NEXT_MORNING = DAY_START + DAY + 6 * 3_600_000;
/** Mid-cycle noon Quota Rally: a Drive day that is not a Congress day. */
const RALLY_ONLY = KORUND_QUOTA_RALLY_INTERVAL_MS;
const TITLE = 'People\'s Congress approves the plan';
const TEXT = 'The People\'s Congress met and approved the plan, as is its duty.';
const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];

test('People\'s Congress is the #1170 clock UTC day, not a mid-cycle Quota Rally', () => {
  assert.equal(korundPeoplesCongressDayAt(MORNING), CONGRESS);
  assert.equal(korundPeoplesCongressDayAt(CONGRESS), CONGRESS);
  assert.equal(korundPeoplesCongressDayAt(DAY_START + DAY - 1), CONGRESS);
  assert.equal(korundPeoplesCongressDayAt(RALLY_ONLY), null);
  assert.notEqual(CONGRESS, KORUND_PLAN_INTERVAL_MS, 'this Congress is not also Plan Day');
  assert.deepEqual(readPeoplesCongress(MORNING), { congressAt: CONGRESS, title: TITLE, text: TEXT });
  assert.deepEqual(Object.keys(readPeoplesCongress(MORNING)).sort(), ['congressAt', 'text', 'title']);
  assert.deepEqual(peoplesCongressNewsItems(MORNING), [{ id: `korund:peoples-congress:${CONGRESS}`, title: TITLE, text: TEXT, occurredAt: CONGRESS, source: 'deterministic', kind: 'template' }]);
});

test('after the Congress UTC day the ceremony is closed', () => {
  assert.equal(korundPeoplesCongressDayAt(DAY_START - 1), null, 'the UTC day before Congress is not the ceremony');
  assert.equal(korundPeoplesCongressDayAt(DAY_START + DAY), null);
  assert.equal(korundPeoplesCongressDayAt(NEXT_MORNING), null);
  assert.deepEqual(peoplesCongressNewsItems(DAY_START - 1), []);
  assert.deepEqual(peoplesCongressNewsItems(NEXT_MORNING), []);
  assert.equal(readPeoplesCongress(NEXT_MORNING), null);
});

test('the plan panel only shows existing Congress template copy and stays client-safe', () => {
  const src = readFileSync(new URL('../app/korund-plan-panel.tsx', import.meta.url), 'utf8');
  assert.match(src, /plan\.peoplesCongress \? <section className="korund-peoples-congress" aria-label=\{plan\.peoplesCongress\.title\}><p>\{plan\.peoplesCongress\.title\}<\/p><p>\{plan\.peoplesCongress\.text\}<\/p><\/section>/);
  assert.equal(src.includes("from '@/lib/korund-peoples-congress"), false);
  assert.equal(src.includes("from '@/lib/press-templates"), false);
  assert.equal(src.includes("from '../lib/korund-peoples-congress"), false);
});

async function seed(t, backend, { congress = true, now = MORNING } = {}) {
  const r = await localRuntime({ backend });
  t.after(() => r.close());
  r.setNow(now);
  if (congress) r.setFixtureEnv(FLAG, 'true');
  r.setFixtureEnv('HARIMU_KORUND_MEDALS_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_KORUND_STANDING_ENABLED', 'true');
  await r.db.prepare("UPDATE citizens SET nation_id='korund' WHERE clerk_user_id='alice'").run();
  return r;
}

const congressItems = (body) => (body?.items ?? []).filter((item) => String(item.id).startsWith('korund:peoples-congress:'));

for (const backend of backends) {
  test(`flag off: Korund plan and news stay byte-identical (${backend})`, async (t) => {
    const r = await seed(t, backend, { congress: false });
    const off = await r.call('citizen', 'alice');
    const newsOff = await r.call('news', 'alice');
    assert.equal(off.status, 200);
    assert.equal('peoplesCongress' in (off.data.korundPlan ?? {}), false);
    assert.deepEqual(congressItems(newsOff.data), []);
    r.setFixtureEnv(FLAG, 'false');
    const again = await r.call('citizen', 'alice');
    const newsAgain = await r.call('news', 'alice');
    assert.equal(JSON.stringify(again.data.korundPlan), JSON.stringify(off.data.korundPlan));
    assert.equal(JSON.stringify(newsAgain.data.items), JSON.stringify(newsOff.data.items));
  });

  test(`congress flag on attaches the ceremony and the State Media template; non-Korund plan has no peoplesCongress key (${backend})`, async (t) => {
    const r = await seed(t, backend);
    const on = await r.call('citizen', 'alice');
    assert.equal(on.status, 200);
    const plan = on.data.korundPlan;
    assert.deepEqual(plan.peoplesCongress, { congressAt: CONGRESS, title: TITLE, text: TEXT });
    const medals = plan.medals;
    const standing = plan.planStanding;
    const quotaFood = [plan.quota?.targetFood, plan.quota?.unitFood, plan.quota?.ownFood];
    const items = congressItems((await r.call('news', 'alice')).data);
    assert.equal(items.length, 1);
    assert.equal(items[0].title, TITLE);
    assert.equal(items[0].text, TEXT);
    assert.equal(items[0].kind, 'template');
    r.setNow(NEXT_MORNING);
    const closed = await r.call('citizen', 'alice');
    assert.equal('peoplesCongress' in (closed.data.korundPlan ?? {}), false);
    assert.deepEqual(closed.data.korundPlan.medals, medals);
    assert.deepEqual(closed.data.korundPlan.planStanding, standing);
    assert.deepEqual([closed.data.korundPlan.quota?.targetFood, closed.data.korundPlan.quota?.unitFood, closed.data.korundPlan.quota?.ownFood], quotaFood);
    assert.deepEqual(congressItems((await r.call('news', 'alice')).data), []);
    r.setNow(MORNING);
    const other = await r.call('citizen', 'bob');
    assert.equal('peoplesCongress' in (other.data.korundPlan ?? {}), false, 'non-Korund plan has no peoplesCongress key');
    assert.deepEqual(congressItems((await r.call('news', 'bob')).data), []);
  });
}

test('newsEditionOptions passes peoplesCongress when the Congress flag is on', async (t) => {
  const r = await localRuntime();
  t.after(() => r.close());
  const news = await r.importModule('lib/national-news.ts');
  assert.equal('peoplesCongress' in news.newsEditionOptions({}, 'alice'), false);
  assert.equal(news.newsEditionOptions({ [FLAG]: 'false' }, 'alice').peoplesCongress, undefined);
  assert.equal(news.newsEditionOptions({ HARIMU_KORUND_PLAN_CALENDAR_ENABLED: 'true' }, 'alice').peoplesCongress, undefined);
  assert.equal(news.newsEditionOptions({ [FLAG]: 'true' }, 'alice').peoplesCongress, true);
  const kindle = await news.readNationalNews(r.db, 'kindle', MORNING, { peoplesCongress: true });
  assert.deepEqual(congressItems(kindle), []);
});

test('mutants die: UTC-day Congress clock, not a Rally day, flag-off identity (mutantTree copies only, never lib/)', () => {
  const cases = [
    { file: 'lib/korund-peoples-congress-day.ts', find: "import { KORUND_PEOPLES_CONGRESS_CYCLE_MS, korundNextPeoplesCongressAt } from './korund-peoples-congress.ts';", replace: "import { KORUND_QUOTA_RALLY_INTERVAL_MS as KORUND_PEOPLES_CONGRESS_CYCLE_MS, korundNextQuotaRallyAt as korundNextPeoplesCongressAt } from './korund-plan-calendar.ts';", pattern: 'People\'s Congress is the #1170 clock UTC day, not a mid-cycle Quota Rally' },
    { file: 'lib/korund-peoples-congress-day.ts', find: 'if (utcDayStartMs(last) === day) return last;', replace: 'if (last <= now) return last;', pattern: 'after the Congress UTC day the ceremony is closed' },
    { file: 'lib/korund-peoples-congress-day.ts', find: 'if (utcDayStartMs(next) === day) return next;', replace: 'if (utcDayStartMs(next - 1) === day) return next;', pattern: 'after the Congress UTC day the ceremony is closed' },
    { file: 'lib/korund.ts', find: 'options.peoplesCongress&&citizen?.nation_id===\'korund\'', replace: 'options.peoplesCongress', pattern: 'non-Korund plan has no peoplesCongress key' },
    { file: 'lib/korund.ts', find: 'options.peoplesCongress&&citizen?.nation_id===\'korund\'', replace: 'citizen?.nation_id===\'korund\'', pattern: 'flag off: Korund plan and news stay byte-identical' },
    { file: 'lib/national-news.ts', find: 'nationId===\'korund\'&&options.peoplesCongress', replace: 'nationId===\'korund\'', pattern: 'flag off: Korund plan and news stay byte-identical' },
    { file: 'lib/national-news.ts', find: "{ peoplesCongress: true }", replace: '{ }', pattern: 'newsEditionOptions passes peoplesCongress when the Congress flag is on' },
    { file: 'app/api/citizen/route.ts', find: ", peoplesCongress: flagOn(env, 'HARIMU_KORUND_PEOPLES_CONGRESS_ENABLED')", replace: '', pattern: 'congress flag on attaches the ceremony' },
  ];
  const previous = process.env.HARIMU_MUTANT_BACKENDS;
  process.env.HARIMU_MUTANT_BACKENDS = 'sqlite';
  const tree = mutantTree();
  try {
    for (const c of cases) {
      const restore = tree.mutate(c.file, c.find, c.replace);
      try {
        const result = tree.run(['tests/peoples-congress-1623.test.mjs'], c.pattern);
        assert.notEqual(result.status, 0, `mutant survived (${c.file}: ${c.replace}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
  } finally {
    tree.close();
    if (previous === undefined) delete process.env.HARIMU_MUTANT_BACKENDS;
    else process.env.HARIMU_MUTANT_BACKENDS = previous;
  }
});
