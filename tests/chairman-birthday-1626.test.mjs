/** #1626: Chairman's Birthday ceremony on the #1147 clock (docs §7.4 holidays).
 *  Window = the real UTC day of each #1147 timestamp, same rule as #1616 / #1608.
 *  ARC ruling: title is the docs holiday name "Chairman's Birthday" with no body sentence (do not reuse lib/festival-copy.ts).
 *  Ceremony only. Rides HARIMU_KORUND_CHAIRMAN_BIRTHDAY_ENABLED (no new flag, no migration).
 *  Flag off: no chairmanBirthday key, no Birthday news item. Mutants run in mutantTree() copies only. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { KORUND_QUOTA_RALLY_INTERVAL_MS } from '../lib/korund-plan-calendar.ts';
import { KORUND_CHAIRMAN_BIRTHDAY_CYCLE_MS } from '../lib/korund-chairman-birthday.ts';
import { utcDayStartMs } from '../lib/korund-production-drive.ts';
import { CHAIRMAN_BIRTHDAY_TITLE, chairmanBirthdayNewsItems, korundChairmanBirthdayDayAt, readChairmanBirthday } from '../lib/korund-chairman-birthday-day.ts';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';

const DAY = 86_400_000;
const FLAG = 'HARIMU_KORUND_CHAIRMAN_BIRTHDAY_ENABLED';
/** Second Birthday (30 real days after the Unix-epoch anchor), midnight UTC. */
const BIRTHDAY = KORUND_CHAIRMAN_BIRTHDAY_CYCLE_MS;
const DAY_START = utcDayStartMs(BIRTHDAY);
const MORNING = DAY_START + 6 * 3_600_000;
const NEXT_MORNING = DAY_START + DAY + 6 * 3_600_000;
/** Mid-cycle Quota Rally (37.5 real days): a Drive day that is not a Birthday. */
const RALLY_ONLY = KORUND_QUOTA_RALLY_INTERVAL_MS;
const TITLE = "Chairman's Birthday";
const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];

test("Chairman's Birthday is the #1147 clock UTC day, not a mid-cycle Quota Rally", () => {
  assert.equal(CHAIRMAN_BIRTHDAY_TITLE, TITLE);
  assert.equal(korundChairmanBirthdayDayAt(MORNING), BIRTHDAY);
  assert.equal(korundChairmanBirthdayDayAt(BIRTHDAY), BIRTHDAY);
  assert.equal(korundChairmanBirthdayDayAt(DAY_START + DAY - 1), BIRTHDAY);
  assert.equal(korundChairmanBirthdayDayAt(RALLY_ONLY), null);
  assert.notEqual(BIRTHDAY, RALLY_ONLY);
  assert.deepEqual(readChairmanBirthday(MORNING), { birthdayAt: BIRTHDAY, title: TITLE });
  assert.deepEqual(Object.keys(readChairmanBirthday(MORNING)).sort(), ['birthdayAt', 'title']);
  assert.equal('text' in readChairmanBirthday(MORNING), false);
  const items = chairmanBirthdayNewsItems(MORNING);
  assert.deepEqual(items, [{ id: `korund:chairman-birthday:${BIRTHDAY}`, title: TITLE, text: '', occurredAt: BIRTHDAY, source: 'system' }]);
  assert.equal('kind' in items[0], false, 'not labeled a State Media template');
});

test('after the Birthday UTC day the ceremony is closed', () => {
  assert.equal(korundChairmanBirthdayDayAt(DAY_START - 1), null, 'the UTC day before the Birthday is not the ceremony');
  assert.equal(korundChairmanBirthdayDayAt(DAY_START + DAY), null);
  assert.equal(korundChairmanBirthdayDayAt(NEXT_MORNING), null);
  assert.deepEqual(chairmanBirthdayNewsItems(DAY_START - 1), []);
  assert.deepEqual(chairmanBirthdayNewsItems(NEXT_MORNING), []);
  assert.equal(readChairmanBirthday(NEXT_MORNING), null);
});

test('the plan panel shows only the Birthday title and stays client-safe', () => {
  const src = readFileSync(new URL('../app/korund-plan-panel.tsx', import.meta.url), 'utf8');
  assert.match(src, /plan\.chairmanBirthday \? <section className="korund-chairman-birthday" aria-label=\{plan\.chairmanBirthday\.title\}><p>\{plan\.chairmanBirthday\.title\}<\/p><\/section>/);
  assert.equal(src.includes('plan.chairmanBirthday.text'), false);
  assert.equal(src.includes("from '@/lib/korund-chairman-birthday"), false);
  assert.equal(src.includes("from '@/lib/festival-copy"), false);
  assert.equal(src.includes('A national holiday in honor of the Chairman'), false);
  const ceremony = readFileSync(new URL('../lib/korund-chairman-birthday-day.ts', import.meta.url), 'utf8');
  assert.equal(ceremony.includes('festival-copy'), false);
  assert.equal(ceremony.includes('A national holiday in honor of the Chairman'), false);
});

async function seed(t, backend, { birthday = true, now = MORNING } = {}) {
  const r = await localRuntime({ backend });
  t.after(() => r.close());
  r.setNow(now);
  if (birthday) r.setFixtureEnv(FLAG, 'true');
  r.setFixtureEnv('HARIMU_KORUND_MEDALS_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_KORUND_STANDING_ENABLED', 'true');
  await r.db.prepare("UPDATE citizens SET nation_id='korund' WHERE clerk_user_id='alice'").run();
  return r;
}

const birthdayItems = (body) => (body?.items ?? []).filter((item) => String(item.id).startsWith('korund:chairman-birthday:'));

for (const backend of backends) {
  test(`flag off: Korund plan and news stay byte-identical (${backend})`, async (t) => {
    const r = await seed(t, backend, { birthday: false });
    const off = await r.call('citizen', 'alice');
    const newsOff = await r.call('news', 'alice');
    assert.equal(off.status, 200);
    assert.equal('chairmanBirthday' in (off.data.korundPlan ?? {}), false);
    assert.deepEqual(birthdayItems(newsOff.data), []);
    r.setFixtureEnv(FLAG, 'false');
    const again = await r.call('citizen', 'alice');
    const newsAgain = await r.call('news', 'alice');
    assert.equal(JSON.stringify(again.data.korundPlan), JSON.stringify(off.data.korundPlan));
    assert.equal(JSON.stringify(newsAgain.data.items), JSON.stringify(newsOff.data.items));
  });

  test(`birthday flag on attaches the title-only ceremony; non-Korund plan has no chairmanBirthday key (${backend})`, async (t) => {
    const r = await seed(t, backend);
    const on = await r.call('citizen', 'alice');
    assert.equal(on.status, 200);
    const plan = on.data.korundPlan;
    assert.deepEqual(plan.chairmanBirthday, { birthdayAt: BIRTHDAY, title: TITLE });
    const medals = plan.medals;
    const standing = plan.planStanding;
    const quotaFood = [plan.quota?.targetFood, plan.quota?.unitFood, plan.quota?.ownFood];
    const items = birthdayItems((await r.call('news', 'alice')).data);
    assert.equal(items.length, 1);
    assert.equal(items[0].title, TITLE);
    assert.equal(items[0].text, '');
    assert.equal(items[0].source, 'system');
    assert.equal(items[0].kind, undefined);
    r.setNow(NEXT_MORNING);
    const closed = await r.call('citizen', 'alice');
    assert.equal('chairmanBirthday' in (closed.data.korundPlan ?? {}), false);
    assert.deepEqual(closed.data.korundPlan.medals, medals);
    assert.deepEqual(closed.data.korundPlan.planStanding, standing);
    assert.deepEqual([closed.data.korundPlan.quota?.targetFood, closed.data.korundPlan.quota?.unitFood, closed.data.korundPlan.quota?.ownFood], quotaFood);
    assert.deepEqual(birthdayItems((await r.call('news', 'alice')).data), []);
    r.setNow(MORNING);
    const other = await r.call('citizen', 'bob');
    assert.equal('chairmanBirthday' in (other.data.korundPlan ?? {}), false, 'non-Korund plan has no chairmanBirthday key');
    assert.deepEqual(birthdayItems((await r.call('news', 'bob')).data), []);
  });
}

test('newsEditionOptions passes chairmanBirthday when the Birthday flag is on', async (t) => {
  const r = await localRuntime();
  t.after(() => r.close());
  const news = await r.importModule('lib/national-news.ts');
  assert.equal('chairmanBirthday' in news.newsEditionOptions({}, 'alice'), false);
  assert.equal(news.newsEditionOptions({ [FLAG]: 'false' }, 'alice').chairmanBirthday, undefined);
  assert.equal(news.newsEditionOptions({ HARIMU_KORUND_PLAN_CALENDAR_ENABLED: 'true' }, 'alice').chairmanBirthday, undefined);
  assert.equal(news.newsEditionOptions({ [FLAG]: 'true' }, 'alice').chairmanBirthday, true);
  const kindle = await news.readNationalNews(r.db, 'kindle', MORNING, { chairmanBirthday: true });
  assert.deepEqual(birthdayItems(kindle), []);
});

test('mutants die: UTC-day Birthday clock, not a Rally day, flag-off identity (mutantTree copies only, never lib/)', () => {
  const cases = [
    { file: 'lib/korund-chairman-birthday-day.ts', find: "import { KORUND_CHAIRMAN_BIRTHDAY_CYCLE_MS, korundNextChairmanBirthdayAt } from './korund-chairman-birthday.ts';", replace: "import { KORUND_QUOTA_RALLY_INTERVAL_MS as KORUND_CHAIRMAN_BIRTHDAY_CYCLE_MS, korundNextQuotaRallyAt as korundNextChairmanBirthdayAt } from './korund-plan-calendar.ts';", pattern: "Chairman's Birthday is the #1147 clock UTC day, not a mid-cycle Quota Rally" },
    { file: 'lib/korund-chairman-birthday-day.ts', find: 'if (utcDayStartMs(last) === day) return last;', replace: 'if (last <= now) return last;', pattern: 'after the Birthday UTC day the ceremony is closed' },
    { file: 'lib/korund-chairman-birthday-day.ts', find: 'if (utcDayStartMs(next) === day) return next;', replace: 'if (utcDayStartMs(next - 1) === day) return next;', pattern: 'after the Birthday UTC day the ceremony is closed' },
    { file: 'lib/korund.ts', find: "options.chairmanBirthday&&citizen?.nation_id==='korund'", replace: 'options.chairmanBirthday', pattern: 'non-Korund plan has no chairmanBirthday key' },
    { file: 'lib/korund.ts', find: "options.chairmanBirthday&&citizen?.nation_id==='korund'", replace: "citizen?.nation_id==='korund'", pattern: 'flag off: Korund plan and news stay byte-identical' },
    { file: 'lib/national-news.ts', find: "nationId==='korund'&&options.chairmanBirthday", replace: "nationId==='korund'", pattern: 'flag off: Korund plan and news stay byte-identical' },
    { file: 'lib/national-news.ts', find: '{ chairmanBirthday: true }', replace: '{ }', pattern: 'newsEditionOptions passes chairmanBirthday when the Birthday flag is on' },
    { file: 'app/api/citizen/route.ts', find: "chairmanBirthday: flagOn(env, 'HARIMU_KORUND_CHAIRMAN_BIRTHDAY_ENABLED'), ", replace: '', pattern: 'birthday flag on attaches the title-only ceremony' },
    { file: 'app/national-news.tsx', find: "{item.text!==''?<p>{item.text}</p>:null}", replace: '<p>{item.text}</p>', pattern: 'news UI skips the text <p> when an item text is empty' },
  ];
  const previous = process.env.HARIMU_MUTANT_BACKENDS;
  process.env.HARIMU_MUTANT_BACKENDS = 'sqlite';
  const tree = mutantTree();
  try {
    for (const c of cases) {
      const restore = tree.mutate(c.file, c.find, c.replace);
      try {
        const result = tree.run(['tests/chairman-birthday-1626.test.mjs'], c.pattern);
        assert.notEqual(result.status, 0, `mutant survived (${c.file}: ${c.replace}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
  } finally {
    tree.close();
    if (previous === undefined) delete process.env.HARIMU_MUTANT_BACKENDS;
    else process.env.HARIMU_MUTANT_BACKENDS = previous;
  }
});

test('news UI skips the text <p> when an item text is empty and leaves non-empty items byte-identical', async () => {
  const ts = (await import('typescript')).default;
  const React = (await import('react')).default;
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);
  const compile = async (file) => ts.transpileModule(await (await import('node:fs/promises')).readFile(new URL(`../app/${file}`, import.meta.url), 'utf8'), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS } }).outputText;
  const tags = {};
  new Function('exports', 'require', await compile('ai-disclosure.tsx'))(tags, require);
  const documents = {};
  new Function('exports', 'require', await compile('nation-document.tsx'))(documents, (name) => name === '../lib/nation-themes' ? require('../lib/nation-themes.ts') : require(name));
  const real = {};
  new Function('exports', 'require', await compile('national-news.tsx'))(real, (name) => name === './wire-stories' ? { WireStories: () => null } : name === '../lib/wire-bylines' ? require('../lib/wire-bylines.ts') : name === '../lib/press-templates' ? require('../lib/press-templates.ts') : name === '../lib/kindle-newspapers' ? { PRESS_HEADLINE_MAX: require('../lib/press-templates.ts').PRESS_HEADLINE_MAX, PRESS_PARAGRAPH_MAX: require('../lib/press-templates.ts').PRESS_PARAGRAPH_MAX, kindleNewspaperExistsError: 'You already founded a newspaper.' } : name === '../lib/news-intro-copy' ? require('../lib/news-intro-copy.ts') : name === '../lib/kill-switch-copy' ? require('../lib/kill-switch-copy.ts') : name === '../lib/morning-brief' ? require('../lib/morning-brief.ts') : name === './nation-document' ? documents : name === './display-preferences' ? { useDisplayTimestamp: () => require('../lib/display-preferences.ts').displayTimestamp } : name === './weekly-addresses' ? { WeeklyAddresses: () => null } : name === './ai-disclosure' ? tags : name === './report-button' ? { ReportButton: () => null } : require(name));
  const at = 1768489200000;
  const base = { nationId: 'korund', title: 'Korund State Media', style: 'state', fetchedAt: at, statistics: { citizens: 2, completedShifts: 1, food: 4 } };
  const render = (items) => renderToStaticMarkup(React.createElement(real.NewsEdition, { news: { ...base, items } }));
  const nonempty = { id: 'record', title: 'Work recorded', text: '4 food recorded', source: 'system', occurredAt: at };
  const birthday = { id: 'korund:chairman-birthday:1', title: "Chairman's Birthday", text: '', source: 'system', occurredAt: at };
  const emptyHtml = render([birthday]);
  assert.match(emptyHtml, /Chairman(?:'|&#x27;)s Birthday/);
  assert.equal(emptyHtml.includes('<p></p>'), false, 'empty text renders no <p>');
  const filled = render([nonempty]);
  assert.match(filled, /<p>4 food recorded<\/p>/);
  // Non-empty item markup is unchanged by the guard: the same item beside an empty one keeps its own <p>.
  const both = render([nonempty, birthday]);
  assert.equal(both.includes('<p>4 food recorded</p>'), true);
  assert.equal(both.includes('<p></p>'), false);
  const src = readFileSync(new URL('../app/national-news.tsx', import.meta.url), 'utf8');
  assert.match(src, /\{item\.text!==''\?<p>\{item\.text\}<\/p>:null\}/);
});
