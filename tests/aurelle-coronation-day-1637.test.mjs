/** #1637: Aurelle Coronation Day ceremony on the #1191 clock (docs §7.5).
 *  Window = the real UTC day of each #1191 coronationDay.nextAt timestamp, same rule as #1616 / #1623 / #1626. Wires the existing
 *  aurelle-coronation Court Gazette template unchanged (ARC on #1637). Ceremony only. Rides HARIMU_AURELLE_CORONATION_DAY_ENABLED
 *  (no new flag, no migration, no new panel). Flag off: no Coronation Day item. Mutants run in mutantTree() copies only. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { AURELLE_CORONATION_DAY_CYCLE_MS } from '../lib/aurelle-coronation-day.ts';
import { aurelleCoronationDayAt, aurelleCoronationDayNewsItems } from '../lib/aurelle-coronation-day-ceremony.ts';
import { utcDayStartMs } from '../lib/korund-production-drive.ts';
import { pressPack } from '../lib/press-templates.ts';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';

const DAY = 86_400_000;
const FLAG = 'HARIMU_AURELLE_CORONATION_DAY_ENABLED';
/** Second Coronation Day (30 real days after the Unix-epoch one), midnight UTC. */
const CORONATION = AURELLE_CORONATION_DAY_CYCLE_MS;
const DAY_START = utcDayStartMs(CORONATION);
const MORNING = DAY_START + 6 * 3_600_000;
const NEXT_MORNING = DAY_START + DAY + 6 * 3_600_000;
const MID_CYCLE = CORONATION + 15 * DAY;
const TITLE = 'Coronation Day is proclaimed';
const TEXT = 'The realm shall keep Coronation Day. Banners will hang from every bridge of Highspire.';
const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];

test('Coronation Day is the #1191 clock UTC day, not a mid-cycle day', () => {
  assert.equal(aurelleCoronationDayAt(MORNING), CORONATION);
  assert.equal(aurelleCoronationDayAt(CORONATION), CORONATION);
  assert.equal(aurelleCoronationDayAt(DAY_START + DAY - 1), CORONATION);
  assert.equal(aurelleCoronationDayAt(MID_CYCLE), null);
  assert.deepEqual(aurelleCoronationDayNewsItems(MORNING), [{ id: `aurelle:coronation-day:${CORONATION}`, title: TITLE, text: TEXT, occurredAt: CORONATION, source: 'deterministic', kind: 'decree' }]);
});

test('the item uses the existing aurelle-coronation template verbatim', () => {
  const row = pressPack('aurelle').templates.find((item) => item.id === 'aurelle-coronation');
  assert.equal(row.headline, TITLE);
  assert.equal(row.body.join(' '), TEXT);
  const [item] = aurelleCoronationDayNewsItems(MORNING);
  assert.equal(item.title, row.headline);
  assert.equal(item.text, row.body.join(' '));
  const src = readFileSync(new URL('../lib/aurelle-coronation-day-ceremony.ts', import.meta.url), 'utf8');
  assert.equal(src.includes(TITLE), false, 'no copy is duplicated in the ceremony module');
  assert.equal(src.includes('Banners'), false);
});

test('after the Coronation Day UTC day the ceremony is closed', () => {
  assert.equal(aurelleCoronationDayAt(DAY_START - 1), null, 'the UTC day before Coronation Day is not the ceremony');
  assert.equal(aurelleCoronationDayAt(DAY_START + DAY), null);
  assert.equal(aurelleCoronationDayAt(NEXT_MORNING), null);
  assert.deepEqual(aurelleCoronationDayNewsItems(DAY_START - 1), []);
  assert.deepEqual(aurelleCoronationDayNewsItems(NEXT_MORNING), []);
});

async function seed(t, backend, { coronation = true, now = MORNING } = {}) {
  const r = await localRuntime({ backend });
  t.after(() => r.close());
  r.setNow(now);
  if (coronation) r.setFixtureEnv(FLAG, 'true');
  await r.db.prepare("UPDATE citizens SET nation_id='aurelle' WHERE clerk_user_id='alice'").run();
  await r.db.prepare("UPDATE citizens SET nation_id='korund' WHERE clerk_user_id='cara'").run();
  return r;
}

const coronationItems = (body) => (body?.items ?? []).filter((item) => String(item.id).startsWith('aurelle:coronation-day:'));

for (const backend of backends) {
  test(`flag off: Aurelle edition stays byte-identical (${backend})`, async (t) => {
    const r = await seed(t, backend, { coronation: false });
    const off = await r.call('news', 'alice');
    assert.equal(off.status, 200);
    assert.deepEqual(coronationItems(off.data), []);
    r.setFixtureEnv(FLAG, 'false');
    const again = await r.call('news', 'alice');
    assert.equal(JSON.stringify(again.data.items), JSON.stringify(off.data.items));
    r.setNow(MID_CYCLE);
    r.setFixtureEnv(FLAG, 'true');
    const midOn = await r.call('news', 'alice');
    r.setFixtureEnv(FLAG, 'false');
    const midOff = await r.call('news', 'alice');
    assert.equal(JSON.stringify(midOn.data.items), JSON.stringify(midOff.data.items), 'flag on, off Coronation Day: edition unchanged');
  });

  test(`coronation flag on adds one Gazette item on the day; Kindle and Korund editions have none (${backend})`, async (t) => {
    const r = await seed(t, backend);
    const offBase = JSON.stringify((await (async () => { r.setFixtureEnv(FLAG, 'false'); const x = await r.call('news', 'alice'); r.setFixtureEnv(FLAG, 'true'); return x; })()).data.items.filter((item) => !String(item.id).startsWith('aurelle:coronation-day:')));
    const on = await r.call('news', 'alice');
    assert.equal(on.status, 200);
    assert.equal(on.data.nationId, 'aurelle');
    const items = coronationItems(on.data);
    assert.equal(items.length, 1);
    assert.deepEqual(items[0], { id: `aurelle:coronation-day:${CORONATION}`, title: TITLE, text: TEXT, occurredAt: CORONATION, source: 'deterministic', kind: 'decree' });
    assert.equal(JSON.stringify(on.data.items.filter((item) => !String(item.id).startsWith('aurelle:coronation-day:'))), offBase, 'every other item is unchanged');
    r.setNow(NEXT_MORNING);
    assert.deepEqual(coronationItems((await r.call('news', 'alice')).data), []);
    r.setNow(MORNING);
    assert.deepEqual(coronationItems((await r.call('news', 'bob')).data), [], 'Kindle edition');
    assert.deepEqual(coronationItems((await r.call('news', 'cara')).data), [], 'Korund edition');
  });
}

test('newsEditionOptions passes coronationDay when the Coronation Day flag is on', async (t) => {
  const r = await localRuntime();
  t.after(() => r.close());
  const news = await r.importModule('lib/national-news.ts');
  assert.equal('coronationDay' in news.newsEditionOptions({}, 'alice'), false);
  assert.equal(news.newsEditionOptions({ [FLAG]: 'false' }, 'alice').coronationDay, undefined);
  assert.equal(news.newsEditionOptions({ HARIMU_KORUND_PEOPLES_CONGRESS_ENABLED: 'true' }, 'alice').coronationDay, undefined);
  assert.equal(news.newsEditionOptions({ [FLAG]: 'true' }, 'alice').coronationDay, true);
  const kindle = await news.readNationalNews(r.db, 'kindle', MORNING, { coronationDay: true });
  assert.deepEqual(coronationItems(kindle), []);
  const korund = await news.readNationalNews(r.db, 'korund', MORNING, { coronationDay: true });
  assert.deepEqual(coronationItems(korund), []);
});

test('mutants die: UTC-day Coronation clock, Aurelle-only edition, flag-off identity (mutantTree copies only, never lib/)', () => {
  const cases = [
    { file: 'lib/aurelle-coronation-day-ceremony.ts', find: 'if (utcDayStartMs(last) === day) return last;', replace: 'if (last <= now) return last;', pattern: 'after the Coronation Day UTC day the ceremony is closed' },
    { file: 'lib/aurelle-coronation-day-ceremony.ts', find: 'if (utcDayStartMs(next) === day) return next;', replace: 'if (utcDayStartMs(next - 1) === day) return next;', pattern: 'after the Coronation Day UTC day the ceremony is closed' },
    { file: 'lib/aurelle-coronation-day-ceremony.ts', find: "item.id === 'aurelle-coronation'", replace: "item.id === 'aurelle-hearth-night'", pattern: 'existing aurelle-coronation template verbatim' },
    { file: 'lib/aurelle-coronation-day-ceremony.ts', find: "kind: 'decree' as const", replace: "kind: 'template' as const", pattern: 'Coronation Day is the #1191 clock UTC day' },
    { file: 'lib/national-news.ts', find: "nationId==='aurelle'&&options.coronationDay", replace: "nationId==='aurelle'", pattern: 'flag off: Aurelle edition stays byte-identical' },
    { file: 'lib/national-news.ts', find: "nationId==='aurelle'&&options.coronationDay", replace: 'options.coronationDay', pattern: 'Kindle and Korund editions have none' },
    { file: 'lib/national-news.ts', find: '{ coronationDay: true }', replace: '{ }', pattern: 'newsEditionOptions passes coronationDay' },
  ];
  const previous = process.env.HARIMU_MUTANT_BACKENDS;
  process.env.HARIMU_MUTANT_BACKENDS = 'sqlite';
  const tree = mutantTree();
  try {
    for (const c of cases) {
      const restore = tree.mutate(c.file, c.find, c.replace);
      try {
        const result = tree.run(['tests/aurelle-coronation-day-1637.test.mjs'], c.pattern);
        assert.notEqual(result.status, 0, `mutant survived (${c.file}: ${c.replace}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
  } finally {
    tree.close();
    if (previous === undefined) delete process.env.HARIMU_MUTANT_BACKENDS;
    else process.env.HARIMU_MUTANT_BACKENDS = previous;
  }
});
