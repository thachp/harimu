/** #1608: Production Drive is the quarterly Quota Rally (docs §11.5, Korund holidays table). Derive on read from #1116 instants.
 *  Window = the real UTC day of each Rally timestamp. Goal = existing weekly quota. Medals/Standing reuse #737/#994.
 *  Rides HARIMU_KORUND_PLAN_CALENDAR_ENABLED (no new flag, no migration). Flag off: no Drive key, no Drive templates, no extra settlements read.
 *  Mutants run in mutantTree() copies only. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { korundWeeklyQuotaFood } from '../lib/korund-coupons.ts';
import { KORUND_QUOTA_RALLY_INTERVAL_MS } from '../lib/korund-plan-calendar.ts';
import {
  korundClosedProductionDriveRallyAt,
  korundProductionDriveRallyAt,
  productionDriveNewsItems,
  readProductionDrive,
  utcDayStartMs,
} from '../lib/korund-production-drive.ts';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';

const DAY = 86_400_000;
const FLAG = 'HARIMU_KORUND_PLAN_CALENDAR_ENABLED';
/** First mid-day Rally after the Unix-epoch Plan Day (37.5 real days = 1970-02-07 12:00 UTC). */
const NOON_RALLY = KORUND_QUOTA_RALLY_INTERVAL_MS;
const DAY_START = utcDayStartMs(NOON_RALLY);
const MORNING = DAY_START + 6 * 3_600_000;
const AFTERNOON = DAY_START + 18 * 3_600_000;
const NEXT_MORNING = DAY_START + DAY + 6 * 3_600_000;
const OPEN_TITLE = 'Production Drive begins';
const OPEN_TEXT = 'A Production Drive opens today. Every city works toward its quota together. Monuments rise fastest when the brigades move as one.';
const CLOSE_TITLE = 'Production Drive closes';
const CLOSE_TEXT = 'The Production Drive has closed. Brigade totals are entered in the plan ledger.';
const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];

test('Drive is the Rally UTC day, including before the exact instant', () => {
  assert.equal(korundProductionDriveRallyAt(MORNING), NOON_RALLY);
  assert.equal(korundProductionDriveRallyAt(NOON_RALLY), NOON_RALLY);
  assert.equal(korundProductionDriveRallyAt(AFTERNOON), NOON_RALLY);
  assert.equal(korundProductionDriveRallyAt(DAY_START), NOON_RALLY);
  assert.equal(korundProductionDriveRallyAt(DAY_START + DAY - 1), NOON_RALLY);
  const view = readProductionDrive(MORNING);
  assert.deepEqual(view, { rallyAt: NOON_RALLY, title: OPEN_TITLE, text: OPEN_TEXT });
  assert.deepEqual(Object.keys(view).sort(), ['rallyAt', 'text', 'title']);
  const items = productionDriveNewsItems(MORNING);
  assert.equal(items.length, 1);
  assert.deepEqual(items[0], { id: `korund:drive-open:${NOON_RALLY}`, title: OPEN_TITLE, text: OPEN_TEXT, occurredAt: NOON_RALLY, source: 'deterministic', kind: 'template' });
  assert.equal(korundClosedProductionDriveRallyAt(AFTERNOON), null);
});

test('after the Rally UTC day the Drive is closed (not a 24-hour window)', () => {
  assert.equal(korundProductionDriveRallyAt(DAY_START + DAY), null);
  assert.equal(korundProductionDriveRallyAt(NEXT_MORNING), null);
  assert.ok(NEXT_MORNING - NOON_RALLY < DAY, 'the next morning is still inside a 24-hour window of the noon Rally');
  assert.equal(korundClosedProductionDriveRallyAt(DAY_START + DAY), NOON_RALLY);
  const items = productionDriveNewsItems(NEXT_MORNING);
  assert.equal(items.length, 1);
  assert.deepEqual(items[0], { id: `korund:drive-close:${NOON_RALLY}`, title: CLOSE_TITLE, text: CLOSE_TEXT, occurredAt: DAY_START + DAY, source: 'deterministic', kind: 'template' });
});

test('the plan panel only shows existing Drive template copy and keeps the planned sentence off-window', () => {
  const src = readFileSync(new URL('../app/korund-plan-panel.tsx', import.meta.url), 'utf8');
  assert.match(src, /plan\.productionDrive \? <section className="korund-production-drive" aria-label=\{plan\.productionDrive\.title\}><p>\{plan\.productionDrive\.title\}<\/p><p>\{plan\.productionDrive\.text\}<\/p><\/section>/);
  assert.match(src, /plan\.bureau \? ' Bureau placement is recorded; shift pay is unchanged\.' : plan\.productionDrive \? '' : ' Job preferences, reassignment and production-drive progression are planned\.'/);
  assert.equal(src.includes('Stability bonus'), false);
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

const driveItems = (body) => (body?.items ?? []).filter((item) => String(item.id).startsWith('korund:drive-'));

for (const backend of backends) {
  test(`flag off: Korund plan and news stay byte-identical (${backend})`, async (t) => {
    const r = await seed(t, backend, { calendar: false });
    const off = await r.call('citizen', 'alice');
    const newsOff = await r.call('news', 'alice');
    assert.equal(off.status, 200);
    assert.equal('productionDrive' in (off.data.korundPlan ?? {}), false);
    assert.deepEqual(driveItems(newsOff.data), []);
    const prepare = r.db.prepare.bind(r.db);
    const seen = [];
    r.db.prepare = (sql) => { seen.push(String(sql)); return prepare(sql); };
    r.setFixtureEnv(FLAG, 'false');
    const again = await r.call('citizen', 'alice');
    const newsAgain = await r.call('news', 'alice');
    r.db.prepare = prepare;
    assert.equal(JSON.stringify(again.data.korundPlan), JSON.stringify(off.data.korundPlan));
    assert.equal(JSON.stringify(newsAgain.data.items), JSON.stringify(newsOff.data.items));
    assert.ok(!seen.some((sql) => /korund_settlements/.test(sql) && /drive/i.test(sql)), 'flag off adds no Drive settlements read');
  });

  test(`calendar flag on attaches the Drive, weekly quota, medals, and State Media templates (${backend})`, async (t) => {
    const r = await seed(t, backend);
    const on = await r.call('citizen', 'alice');
    assert.equal(on.status, 200);
    const plan = on.data.korundPlan;
    assert.deepEqual(plan.productionDrive, { rallyAt: NOON_RALLY, title: OPEN_TITLE, text: OPEN_TEXT });
    assert.equal(plan.quota.targetFood, korundWeeklyQuotaFood);
    const medals = plan.medals;
    const standing = plan.planStanding;
    const news = await r.call('news', 'alice');
    const items = driveItems(news.data);
    assert.equal(items.length, 1);
    assert.equal(items[0].title, OPEN_TITLE);
    assert.equal(items[0].text, OPEN_TEXT);
    assert.equal(items[0].kind, 'template');
    r.setNow(NEXT_MORNING);
    const closed = await r.call('citizen', 'alice');
    assert.equal('productionDrive' in (closed.data.korundPlan ?? {}), false);
    assert.deepEqual(closed.data.korundPlan.medals, medals);
    assert.deepEqual(closed.data.korundPlan.planStanding, standing);
    const closeNews = driveItems((await r.call('news', 'alice')).data);
    assert.equal(closeNews.length, 1);
    assert.equal(closeNews[0].title, CLOSE_TITLE);
    assert.equal(closeNews[0].text, CLOSE_TEXT);
  });
}

test('newsEditionOptions passes productionDrive when the calendar flag is on', async (t) => {
  const r = await localRuntime();
  t.after(() => r.close());
  const news = await r.importModule('lib/national-news.ts');
  assert.equal('productionDrive' in news.newsEditionOptions({}, 'alice'), false);
  assert.equal(news.newsEditionOptions({ [FLAG]: 'false' }, 'alice').productionDrive, undefined);
  assert.equal(news.newsEditionOptions({ [FLAG]: 'true' }, 'alice').productionDrive, true);
  const kindle = await news.readNationalNews(r.db, 'kindle', MORNING, { productionDrive: true });
  assert.deepEqual(driveItems(kindle), []);
});

test('mutants die: UTC-day window, close after the day, flag-off identity (mutantTree copies only, never lib/)', () => {
  const cases = [
    { file: 'lib/korund-production-drive.ts', find: '  if (utcDayStartMs(next) === day) return next;\n', replace: '', pattern: 'Drive is the Rally UTC day' },
    { file: 'lib/korund-production-drive.ts', find: 'if (utcDayStartMs(last) === day) return last;', replace: 'if (now - last < DAY_MS && now >= last) return last;', pattern: 'after the Rally UTC day the Drive is closed' },
    { file: 'lib/korund-production-drive.ts', find: 'return utcDayStartMs(last) + DAY_MS <= now ? last : null;', replace: 'return last <= now ? last : null;', pattern: 'Drive is the Rally UTC day' },
    { file: 'lib/korund.ts', find: 'options.productionDrive&&citizen?.nation_id===\'korund\'', replace: 'citizen?.nation_id===\'korund\'', pattern: 'flag off: Korund plan and news stay byte-identical' },
    { file: 'lib/national-news.ts', find: 'nationId===\'korund\'&&options.productionDrive', replace: 'nationId===\'korund\'', pattern: 'flag off: Korund plan and news stay byte-identical' },
    { file: 'lib/national-news.ts', find: ", ...(flagOn(raw, 'HARIMU_KORUND_PLAN_CALENDAR_ENABLED') ? { productionDrive: true } : {})", replace: '', pattern: 'newsEditionOptions passes productionDrive when the calendar flag is on' },
    { file: 'app/api/citizen/route.ts', find: ", productionDrive: flagOn(env, 'HARIMU_KORUND_PLAN_CALENDAR_ENABLED')", replace: '', pattern: 'calendar flag on attaches the Drive' },
  ];
  const previous = process.env.HARIMU_MUTANT_BACKENDS;
  process.env.HARIMU_MUTANT_BACKENDS = 'sqlite';
  const tree = mutantTree();
  try {
    for (const c of cases) {
      const restore = tree.mutate(c.file, c.find, c.replace);
      try {
        const result = tree.run(['tests/production-drive-1608.test.mjs'], c.pattern);
        assert.notEqual(result.status, 0, `mutant survived (${c.file}: ${c.replace}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
  } finally {
    tree.close();
    if (previous === undefined) delete process.env.HARIMU_MUTANT_BACKENDS;
    else process.env.HARIMU_MUTANT_BACKENDS = previous;
  }
});
