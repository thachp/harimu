/** #1616: Plan Day ceremony on the #1116 Five-Year Plan clock (docs holidays table, §12.11).
 *  Window = the real UTC day of each Plan Day timestamp, same rule as #1608. Wires the existing korund-plan-day template.
 *  Reuses weekly quota / medals / Standing. Rides HARIMU_KORUND_PLAN_CALENDAR_ENABLED (no new flag, no migration).
 *  Flag off: no planDay key, no Plan Day template. Mutants run in mutantTree() copies only. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { korundWeeklyQuotaFood } from '../lib/korund-coupons.ts';
import { KORUND_PLAN_INTERVAL_MS, KORUND_QUOTA_RALLY_INTERVAL_MS } from '../lib/korund-plan-calendar.ts';
import { utcDayStartMs } from '../lib/korund-production-drive.ts';
import { korundPlanDayAt, planDayNewsItems, readPlanDay } from '../lib/korund-plan-day.ts';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';

const DAY = 86_400_000;
const FLAG = 'HARIMU_KORUND_PLAN_CALENDAR_ENABLED';
/** Second Plan Day (150 real days after the Unix-epoch Plan Day), midnight UTC. */
const PLAN_DAY = KORUND_PLAN_INTERVAL_MS;
const DAY_START = utcDayStartMs(PLAN_DAY);
const MORNING = DAY_START + 6 * 3_600_000;
const NEXT_MORNING = DAY_START + DAY + 6 * 3_600_000;
/** Mid-plan noon Quota Rally: a Drive day that is not Plan Day. */
const RALLY_ONLY = KORUND_QUOTA_RALLY_INTERVAL_MS;
const TITLE = 'Plan Day preparations';
const TEXT = 'Halls are swept and banners hung for Plan Day. Brigades will gather in the loudspeaker plazas.';
const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];

test('Plan Day is the Plan clock UTC day, not a mid-plan Quota Rally', () => {
  assert.equal(korundPlanDayAt(MORNING), PLAN_DAY);
  assert.equal(korundPlanDayAt(PLAN_DAY), PLAN_DAY);
  assert.equal(korundPlanDayAt(DAY_START + DAY - 1), PLAN_DAY);
  assert.equal(korundPlanDayAt(RALLY_ONLY), null);
  assert.deepEqual(readPlanDay(MORNING), { planDayAt: PLAN_DAY, title: TITLE, text: TEXT });
  assert.deepEqual(Object.keys(readPlanDay(MORNING)).sort(), ['planDayAt', 'text', 'title']);
  assert.deepEqual(planDayNewsItems(MORNING), [{ id: `korund:plan-day:${PLAN_DAY}`, title: TITLE, text: TEXT, occurredAt: PLAN_DAY, source: 'deterministic', kind: 'template' }]);
});

test('after the Plan Day UTC day the ceremony is closed', () => {
  assert.equal(korundPlanDayAt(DAY_START - 1), null, 'the UTC day before Plan Day is not the ceremony');
  assert.equal(korundPlanDayAt(DAY_START + DAY), null);
  assert.equal(korundPlanDayAt(NEXT_MORNING), null);
  assert.deepEqual(planDayNewsItems(DAY_START - 1), []);
  assert.deepEqual(planDayNewsItems(NEXT_MORNING), []);
  assert.equal(readPlanDay(NEXT_MORNING), null);
});

test('the plan panel only shows existing Plan Day template copy and stays client-safe', () => {
  const src = readFileSync(new URL('../app/korund-plan-panel.tsx', import.meta.url), 'utf8');
  assert.match(src, /plan\.planDay \? <section className="korund-plan-day" aria-label=\{plan\.planDay\.title\}><p>\{plan\.planDay\.title\}<\/p><p>\{plan\.planDay\.text\}<\/p><\/section>/);
  assert.equal(src.includes("from '@/lib/korund-plan-day"), false);
  assert.equal(src.includes("from '@/lib/press-templates"), false);
  assert.equal(src.includes("from '../lib/korund-plan-day"), false);
});

async function seed(t, backend, { calendar = true, now = MORNING } = {}) {
  const r = await localRuntime({ backend });
  t.after(() => r.close());
  r.setNow(now);
  if (calendar) r.setFixtureEnv(FLAG, 'true');
  r.setFixtureEnv('HARIMU_KORUND_MEDALS_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_KORUND_STANDING_ENABLED', 'true');
  await r.db.prepare("UPDATE citizens SET nation_id='korund' WHERE clerk_user_id='alice'").run();
  return r;
}

const planDayItems = (body) => (body?.items ?? []).filter((item) => String(item.id).startsWith('korund:plan-day:'));

for (const backend of backends) {
  test(`flag off: Korund plan and news stay byte-identical (${backend})`, async (t) => {
    const r = await seed(t, backend, { calendar: false });
    const off = await r.call('citizen', 'alice');
    const newsOff = await r.call('news', 'alice');
    assert.equal(off.status, 200);
    assert.equal('planDay' in (off.data.korundPlan ?? {}), false);
    assert.deepEqual(planDayItems(newsOff.data), []);
    r.setFixtureEnv(FLAG, 'false');
    const again = await r.call('citizen', 'alice');
    const newsAgain = await r.call('news', 'alice');
    assert.equal(JSON.stringify(again.data.korundPlan), JSON.stringify(off.data.korundPlan));
    assert.equal(JSON.stringify(newsAgain.data.items), JSON.stringify(newsOff.data.items));
  });

  test(`calendar flag on attaches Plan Day, weekly quota, medals, and the State Media template; non-Korund plan has no planDay key (${backend})`, async (t) => {
    const r = await seed(t, backend);
    const on = await r.call('citizen', 'alice');
    assert.equal(on.status, 200);
    const plan = on.data.korundPlan;
    assert.deepEqual(plan.planDay, { planDayAt: PLAN_DAY, title: TITLE, text: TEXT });
    assert.equal(plan.quota.targetFood, korundWeeklyQuotaFood);
    const medals = plan.medals;
    const standing = plan.planStanding;
    const items = planDayItems((await r.call('news', 'alice')).data);
    assert.equal(items.length, 1);
    assert.equal(items[0].title, TITLE);
    assert.equal(items[0].text, TEXT);
    assert.equal(items[0].kind, 'template');
    r.setNow(NEXT_MORNING);
    const closed = await r.call('citizen', 'alice');
    assert.equal('planDay' in (closed.data.korundPlan ?? {}), false);
    assert.deepEqual(closed.data.korundPlan.medals, medals);
    assert.deepEqual(closed.data.korundPlan.planStanding, standing);
    assert.deepEqual(planDayItems((await r.call('news', 'alice')).data), []);
    r.setNow(MORNING);
    const other = await r.call('citizen', 'bob');
    assert.equal('planDay' in (other.data.korundPlan ?? {}), false, 'non-Korund plan has no planDay key');
    assert.deepEqual(planDayItems((await r.call('news', 'bob')).data), []);
  });
}

test('newsEditionOptions passes planDay when the calendar flag is on', async (t) => {
  const r = await localRuntime();
  t.after(() => r.close());
  const news = await r.importModule('lib/national-news.ts');
  assert.equal('planDay' in news.newsEditionOptions({}, 'alice'), false);
  assert.equal(news.newsEditionOptions({ [FLAG]: 'false' }, 'alice').planDay, undefined);
  assert.equal(news.newsEditionOptions({ [FLAG]: 'true' }, 'alice').planDay, true);
  const kindle = await news.readNationalNews(r.db, 'kindle', MORNING, { planDay: true });
  assert.deepEqual(planDayItems(kindle), []);
});

test('mutants die: UTC-day Plan clock, not a Rally day, flag-off identity (mutantTree copies only, never lib/)', () => {
  const cases = [
    { file: 'lib/korund-plan-day.ts', find: 'korundCurrentPlanStartedAt, korundNextPlanDayAt', replace: 'korundNextQuotaRallyAt as korundNextPlanDayAt, korundNextQuotaRallyAt as korundCurrentPlanStartedAt', pattern: 'Plan Day is the Plan clock UTC day, not a mid-plan Quota Rally' },
    { file: 'lib/korund-plan-day.ts', find: 'if (utcDayStartMs(last) === day) return last;', replace: 'if (last <= now) return last;', pattern: 'after the Plan Day UTC day the ceremony is closed' },
    { file: 'lib/korund-plan-day.ts', find: 'if (utcDayStartMs(next) === day) return next;', replace: 'if (utcDayStartMs(next - 1) === day) return next;', pattern: 'after the Plan Day UTC day the ceremony is closed' },
    { file: 'lib/korund.ts', find: 'options.planDay&&citizen?.nation_id===\'korund\'', replace: 'options.planDay', pattern: 'non-Korund plan has no planDay key' },
    { file: 'lib/korund.ts', find: 'options.planDay&&citizen?.nation_id===\'korund\'', replace: 'citizen?.nation_id===\'korund\'', pattern: 'flag off: Korund plan and news stay byte-identical' },
    { file: 'lib/national-news.ts', find: 'nationId===\'korund\'&&options.planDay', replace: 'nationId===\'korund\'', pattern: 'flag off: Korund plan and news stay byte-identical' },
    { file: 'lib/national-news.ts', find: '{ productionDrive: true, planDay: true }', replace: '{ productionDrive: true }', pattern: 'newsEditionOptions passes planDay when the calendar flag is on' },
    { file: 'app/api/citizen/route.ts', find: ", planDay: flagOn(env, 'HARIMU_KORUND_PLAN_CALENDAR_ENABLED')", replace: '', pattern: 'calendar flag on attaches Plan Day' },
  ];
  const previous = process.env.HARIMU_MUTANT_BACKENDS;
  process.env.HARIMU_MUTANT_BACKENDS = 'sqlite';
  const tree = mutantTree();
  try {
    for (const c of cases) {
      const restore = tree.mutate(c.file, c.find, c.replace);
      try {
        const result = tree.run(['tests/plan-day-1616.test.mjs'], c.pattern);
        assert.notEqual(result.status, 0, `mutant survived (${c.file}: ${c.replace}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
  } finally {
    tree.close();
    if (previous === undefined) delete process.env.HARIMU_MUTANT_BACKENDS;
    else process.env.HARIMU_MUTANT_BACKENDS = previous;
  }
});
