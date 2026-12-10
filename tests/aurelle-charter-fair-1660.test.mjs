/** #1660: Aurelle Charter Fair ceremony on the #1197 clock (docs §7.5).
 *  Window = the real UTC day of each #1197 charterFair.nextAt timestamp, same rule as #1637 / #1654. Wires the existing aurelle-charter-fair
 *  Court Gazette template unchanged (ARC on #1660). On a shared day the §7.5 row order applies: Coronation Day, then Hearth Night, then
 *  Charter Fair, each with its own id, nothing merged. kind 'decree', source 'deterministic'. Keeps the #1643 non-finite-clock guard.
 *  Rides HARIMU_AURELLE_CHARTER_FAIR_ENABLED (no new flag, no migration, no panel). Mutants run in mutantTree() copies only. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { AURELLE_CHARTER_FAIR_CYCLE_MS } from '../lib/aurelle-charter-fair.ts';
import { aurelleCharterFairAt, aurelleCharterFairNewsItems } from '../lib/aurelle-charter-fair-ceremony.ts';
import { utcDayStartMs } from '../lib/korund-production-drive.ts';
import { pressPack } from '../lib/press-templates.ts';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';
import { orderAurelleCeremonies } from '../lib/aurelle-ceremony-order.ts';

const DAY = 86_400_000;
const FLAG = 'HARIMU_AURELLE_CHARTER_FAIR_ENABLED';
const HEARTH_FLAG = 'HARIMU_AURELLE_HEARTH_NIGHT_ENABLED';
const CORONATION_FLAG = 'HARIMU_AURELLE_CORONATION_DAY_ENABLED';
/** Second Charter Fair (30 real days after the Unix-epoch one), midnight UTC. Shared with Coronation Day and Hearth Night. */
const FAIR = AURELLE_CHARTER_FAIR_CYCLE_MS;
const DAY_START = utcDayStartMs(FAIR);
const MORNING = DAY_START + 6 * 3_600_000;
const NEXT_MORNING = DAY_START + DAY + 6 * 3_600_000;
const MID_CYCLE = FAIR + 15 * DAY;
const TITLE = 'Charter Fair opens';
const TEXT = 'Royal charters will be granted at the Charter Fair. Guilds may present their petitions to trade.';
const ITEM = { id: `aurelle:charter-fair:${FAIR}`, title: TITLE, text: TEXT, occurredAt: FAIR, source: 'deterministic', kind: 'decree' };
const NON_FINITE = [NaN, Infinity, -Infinity];
const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];

test('Charter Fair is the #1197 clock UTC day, not a mid-cycle day', () => {
  assert.equal(aurelleCharterFairAt(MORNING), FAIR);
  assert.equal(aurelleCharterFairAt(FAIR), FAIR);
  assert.equal(aurelleCharterFairAt(DAY_START + DAY - 1), FAIR);
  assert.equal(aurelleCharterFairAt(MID_CYCLE), null);
  assert.deepEqual(aurelleCharterFairNewsItems(MORNING), [ITEM]);
});

test('the item uses the existing aurelle-charter-fair template verbatim', () => {
  const row = pressPack('aurelle').templates.find((item) => item.id === 'aurelle-charter-fair');
  assert.equal(row.headline, TITLE);
  assert.equal(row.body.join(' '), TEXT);
  const [item] = aurelleCharterFairNewsItems(MORNING);
  assert.equal(item.title, row.headline);
  assert.equal(item.text, row.body.join(' '));
  const src = readFileSync(new URL('../lib/aurelle-charter-fair-ceremony.ts', import.meta.url), 'utf8');
  assert.equal(src.includes(TITLE), false, 'no copy is duplicated in the ceremony module');
  assert.equal(src.includes('petitions'), false);
});

test('after the Charter Fair UTC day the ceremony is closed', () => {
  assert.equal(aurelleCharterFairAt(DAY_START - 1), null, 'the UTC day before Charter Fair is not the ceremony');
  assert.equal(aurelleCharterFairAt(DAY_START + DAY), null);
  assert.equal(aurelleCharterFairAt(NEXT_MORNING), null);
  assert.deepEqual(aurelleCharterFairNewsItems(DAY_START - 1), []);
  assert.deepEqual(aurelleCharterFairNewsItems(NEXT_MORNING), []);
});

test('a non-finite clock gives no Charter Fair ceremony (#1643 guard), a finite 0 still counts', () => {
  for (const v of NON_FINITE) {
    assert.equal(aurelleCharterFairAt(v), null, String(v));
    assert.deepEqual(aurelleCharterFairNewsItems(v), [], String(v));
  }
  assert.equal(aurelleCharterFairAt(0), 0);
  assert.equal(aurelleCharterFairNewsItems(0).length, 1);
});

async function seed(t, backend, { fair = true, coronation = false, hearth = false, now = MORNING } = {}) {
  const r = await localRuntime({ backend });
  t.after(() => r.close());
  r.setNow(now);
  if (fair) r.setFixtureEnv(FLAG, 'true');
  if (coronation) r.setFixtureEnv(CORONATION_FLAG, 'true');
  if (hearth) r.setFixtureEnv(HEARTH_FLAG, 'true');
  await r.db.prepare("UPDATE citizens SET nation_id='aurelle' WHERE clerk_user_id='alice'").run();
  await r.db.prepare("UPDATE citizens SET nation_id='korund' WHERE clerk_user_id='cara'").run();
  return r;
}

const fairItems = (body) => (body?.items ?? []).filter((item) => String(item.id).startsWith('aurelle:charter-fair:'));
const ceremonyIds = (body) => (body?.items ?? []).map((item) => String(item.id)).filter((id) => /^aurelle:(charter-fair|hearth-night|coronation-day):/.test(id));

for (const backend of backends) {
  test(`flag off: Aurelle edition stays byte-identical (${backend})`, async (t) => {
    const r = await seed(t, backend, { fair: false, coronation: true, hearth: true });
    const off = await r.call('news', 'alice');
    assert.equal(off.status, 200);
    assert.deepEqual(fairItems(off.data), []);
    r.setFixtureEnv(FLAG, 'false');
    const again = await r.call('news', 'alice');
    assert.equal(JSON.stringify(again.data.items), JSON.stringify(off.data.items));
    r.setNow(MID_CYCLE);
    r.setFixtureEnv(FLAG, 'true');
    const midOn = await r.call('news', 'alice');
    r.setFixtureEnv(FLAG, 'false');
    const midOff = await r.call('news', 'alice');
    assert.equal(JSON.stringify(midOn.data.items), JSON.stringify(midOff.data.items), 'flag on, off Charter Fair: edition unchanged');
  });

  test(`charter flag on adds one Gazette item on the day; Kindle and Korund editions have none (${backend})`, async (t) => {
    const r = await seed(t, backend);
    r.setFixtureEnv(FLAG, 'false');
    const offBase = JSON.stringify((await r.call('news', 'alice')).data.items);
    r.setFixtureEnv(FLAG, 'true');
    const on = await r.call('news', 'alice');
    assert.equal(on.status, 200);
    assert.equal(on.data.nationId, 'aurelle');
    const items = fairItems(on.data);
    assert.equal(items.length, 1);
    assert.deepEqual(items[0], ITEM);
    assert.equal(JSON.stringify(on.data.items.filter((item) => !String(item.id).startsWith('aurelle:charter-fair:'))), offBase, 'every other item is unchanged');
    r.setNow(NEXT_MORNING);
    assert.deepEqual(fairItems((await r.call('news', 'alice')).data), []);
    r.setNow(MORNING);
    assert.deepEqual(fairItems((await r.call('news', 'bob')).data), [], 'Kindle edition');
    assert.deepEqual(fairItems((await r.call('news', 'cara')).data), [], 'Korund edition');
  });

  test(`shared day: Coronation Day, then Hearth Night, then Charter Fair, separate ids, nothing merged (${backend})`, async (t) => {
    const r = await seed(t, backend, { fair: true, coronation: true, hearth: true });
    const on = await r.call('news', 'alice');
    assert.equal(on.status, 200);
    assert.deepEqual(ceremonyIds(on.data), [`aurelle:coronation-day:${FAIR}`, `aurelle:hearth-night:${FAIR}`, `aurelle:charter-fair:${FAIR}`]);
    assert.deepEqual(fairItems(on.data), [ITEM]);
    // Only Hearth Night and Charter Fair: Hearth Night first.
    r.setFixtureEnv(CORONATION_FLAG, 'false');
    assert.deepEqual(ceremonyIds((await r.call('news', 'alice')).data), [`aurelle:hearth-night:${FAIR}`, `aurelle:charter-fair:${FAIR}`]);
    // Only Coronation Day and Charter Fair: Coronation Day first.
    r.setFixtureEnv(CORONATION_FLAG, 'true');
    r.setFixtureEnv(HEARTH_FLAG, 'false');
    assert.deepEqual(ceremonyIds((await r.call('news', 'alice')).data), [`aurelle:coronation-day:${FAIR}`, `aurelle:charter-fair:${FAIR}`]);
  });
}

test('newsEditionOptions passes charterFair when the Charter Fair flag is on', async (t) => {
  const r = await localRuntime();
  t.after(() => r.close());
  const news = await r.importModule('lib/national-news.ts');
  assert.equal('charterFair' in news.newsEditionOptions({}, 'alice'), false);
  assert.equal(news.newsEditionOptions({ [FLAG]: 'false' }, 'alice').charterFair, undefined);
  assert.equal(news.newsEditionOptions({ [CORONATION_FLAG]: 'true', [HEARTH_FLAG]: 'true' }, 'alice').charterFair, undefined);
  assert.equal(news.newsEditionOptions({ [FLAG]: 'true' }, 'alice').charterFair, true);
  const kindle = await news.readNationalNews(r.db, 'kindle', MORNING, { charterFair: true });
  assert.deepEqual(fairItems(kindle), []);
  const korund = await news.readNationalNews(r.db, 'korund', MORNING, { charterFair: true });
  assert.deepEqual(fairItems(korund), []);
});


test('§7.5 comparator, Charter Fair vs Hearth Night: same instant reads Hearth Night then Charter Fair; different instants stay newest first (#1677)', () => {
  const C = (at) => ({ id: `aurelle:coronation-day:${at}`, occurredAt: at });
  const H = (at) => ({ id: `aurelle:hearth-night:${at}`, occurredAt: at });
  const F = (at) => ({ id: `aurelle:charter-fair:${at}`, occurredAt: at });
  assert.deepEqual(orderAurelleCeremonies([F(FAIR), H(FAIR)]), [H(FAIR), F(FAIR)]);
  assert.deepEqual(orderAurelleCeremonies([H(FAIR), F(FAIR)]), [H(FAIR), F(FAIR)]);
  // All three at one instant: Coronation Day, Hearth Night, Charter Fair.
  assert.deepEqual(orderAurelleCeremonies([F(FAIR), H(FAIR), C(FAIR)]), [C(FAIR), H(FAIR), F(FAIR)]);
  // Different instants (newest first): the ceremony order must not be re-ranked across instants.
  assert.deepEqual(orderAurelleCeremonies([F(30), H(10)]), [F(30), H(10)]);
  assert.deepEqual(orderAurelleCeremonies([F(40), H(30), C(10)]), [F(40), H(30), C(10)]);
});


test('mutants die: UTC-day Charter Fair clock, verbatim copy, Aurelle-only, flag-off, non-finite guard, §7.5 comparator rank swaps and equal-instant run (mutantTree copies only, never lib/)', () => {
  const cases = [
    { file: 'lib/aurelle-charter-fair-ceremony.ts', find: 'if (utcDayStartMs(last) === day) return last;', replace: 'if (last <= now) return last;', pattern: 'after the Charter Fair UTC day the ceremony is closed' },
    { file: 'lib/aurelle-charter-fair-ceremony.ts', find: 'if (utcDayStartMs(next) === day) return next;', replace: 'if (utcDayStartMs(next - 1) === day) return next;', pattern: 'after the Charter Fair UTC day the ceremony is closed' },
    { file: 'lib/aurelle-charter-fair-ceremony.ts', find: "item.id === 'aurelle-charter-fair'", replace: "item.id === 'aurelle-hearth-night'", pattern: 'existing aurelle-charter-fair template verbatim' },
    { file: 'lib/aurelle-charter-fair-ceremony.ts', find: "kind: 'decree' as const", replace: "kind: 'template' as const", pattern: 'Charter Fair is the #1197 clock UTC day' },
    { file: 'lib/aurelle-charter-fair-ceremony.ts', find: '  if (!Number.isFinite(nowMs)) return null; // #1643 non-finite clock: no ceremony\n', replace: '', pattern: 'a non-finite clock gives no Charter Fair ceremony' },
    { file: 'lib/national-news.ts', find: "nationId==='aurelle'&&options.charterFair", replace: "nationId==='aurelle'", pattern: 'flag off: Aurelle edition stays byte-identical' },
    { file: 'lib/national-news.ts', find: "nationId==='aurelle'&&options.charterFair", replace: 'options.charterFair', pattern: 'Kindle and Korund editions have none' },
    { file: 'lib/national-news.ts', find: '{ charterFair: true }', replace: '{ }', pattern: 'newsEditionOptions passes charterFair' },
    // #1677 comparator mutants, replacing the removed Hearth / Fair and three-way push-swap mutants (ARC OK on #1677).
    { file: 'lib/aurelle-ceremony-order.ts', find: "'aurelle:hearth-night:', 'aurelle:charter-fair:'", replace: "'aurelle:charter-fair:', 'aurelle:hearth-night:'", pattern: '§7.5 comparator, Charter Fair vs Hearth Night' },
    { file: 'lib/aurelle-ceremony-order.ts', find: "'aurelle:coronation-day:', 'aurelle:hearth-night:',", replace: "'aurelle:hearth-night:', 'aurelle:coronation-day:',", pattern: '§7.5 comparator, Charter Fair vs Hearth Night' },
    { file: 'lib/aurelle-ceremony-order.ts', find: 'out[end]!.occurredAt === out[start]!.occurredAt', replace: 'out[end] !== undefined', pattern: '§7.5 comparator, Charter Fair vs Hearth Night' },
  ];
  const previous = process.env.HARIMU_MUTANT_BACKENDS;
  process.env.HARIMU_MUTANT_BACKENDS = 'sqlite';
  const tree = mutantTree();
  try {
    for (const c of cases) {
      const restore = tree.mutate(c.file, c.find, c.replace);
      try {
        const result = tree.run(['tests/aurelle-charter-fair-1660.test.mjs'], c.pattern);
        assert.notEqual(result.status, 0, `mutant survived (${c.file}: ${c.replace}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
  } finally {
    tree.close();
    if (previous === undefined) delete process.env.HARIMU_MUTANT_BACKENDS;
    else process.env.HARIMU_MUTANT_BACKENDS = previous;
  }
});
