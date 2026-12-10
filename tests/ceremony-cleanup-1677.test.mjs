/** #1677: ceremony module cleanup (QA1 nits on #1647 / #1656 / #1664). No flag, no migration.
 *  1. readNationalNews-level non-finite clock: NaN and ±Infinity give no ceremony item in the Aurelle and Korund editions.
 *  2. Explicit docs §7.5 tie-break (lib/aurelle-ceremony-order.ts): same-instant Aurelle ceremonies read Coronation Day, Hearth Night,
 *     Charter Fair whatever the push order, and every other item keeps its slot.
 *  The guard-first pin and its mutants live in tests/non-finite-clock-1643.test.mjs. Mutants run in mutantTree() copies only. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { AURELLE_CHARTER_FAIR_CYCLE_MS } from '../lib/aurelle-charter-fair.ts';
import { AURELLE_CEREMONY_ID_PREFIXES, orderAurelleCeremonies } from '../lib/aurelle-ceremony-order.ts';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';

const FAIR = AURELLE_CHARTER_FAIR_CYCLE_MS; // shared by Coronation Day, Hearth Night and Charter Fair
const MORNING = FAIR + 6 * 3_600_000;
const NON_FINITE = [NaN, Infinity, -Infinity];
const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];
const CORONATION = (at) => ({ id: `aurelle:coronation-day:${at}`, occurredAt: at });
const HEARTH = (at) => ({ id: `aurelle:hearth-night:${at}`, occurredAt: at });
const FAIR_ITEM = (at) => ({ id: `aurelle:charter-fair:${at}`, occurredAt: at });
const other = (name, at) => ({ id: `aurelle:work:${name}`, occurredAt: at });
const CEREMONY_ID = /^(aurelle:(coronation-day|hearth-night|charter-fair)|korund:(plan-day|drive-open|drive-close|chairman-birthday|peoples-congress)):/;
const ceremonyIds = (edition) => edition.items.map((item) => item.id).filter((id) => CEREMONY_ID.test(id));
const AURELLE_ON = { coronationDay: true, hearthNight: true, charterFair: true };
const KORUND_ON = { chairmanBirthday: true, productionDrive: true, planDay: true, peoplesCongress: true };

function permutations(list) {
  if (list.length <= 1) return [list];
  return list.flatMap((item, i) => permutations([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [item, ...rest]));
}

test('the §7.5 prefixes are Coronation Day, Hearth Night, Charter Fair in that order', () => {
  assert.deepEqual([...AURELLE_CEREMONY_ID_PREFIXES], ['aurelle:coronation-day:', 'aurelle:hearth-night:', 'aurelle:charter-fair:']);
});

test('same-instant ceremonies come out Coronation Day, Hearth Night, Charter Fair for every input order', () => {
  const want = [CORONATION(FAIR), HEARTH(FAIR), FAIR_ITEM(FAIR)];
  for (const input of permutations(want)) assert.deepEqual(orderAurelleCeremonies(input), want, input.map((item) => item.id).join(' | '));
  // Any two of the three keep the §7.5 row order too.
  assert.deepEqual(orderAurelleCeremonies([FAIR_ITEM(FAIR), HEARTH(FAIR)]), [HEARTH(FAIR), FAIR_ITEM(FAIR)]);
  assert.deepEqual(orderAurelleCeremonies([FAIR_ITEM(FAIR), CORONATION(FAIR)]), [CORONATION(FAIR), FAIR_ITEM(FAIR)]);
  assert.deepEqual(orderAurelleCeremonies([HEARTH(FAIR), CORONATION(FAIR)]), [CORONATION(FAIR), HEARTH(FAIR)]);
});

test('only equal instants are reordered: ceremonies at different instants keep their newest-first order', () => {
  const items = [FAIR_ITEM(30), HEARTH(20), CORONATION(10)];
  assert.deepEqual(orderAurelleCeremonies(items), items);
});

test('other items keep their slots and relative order, even when they share the ceremony instant', () => {
  const input = [other('a', 50), FAIR_ITEM(40), other('b', 40), HEARTH(40), other('c', 40), CORONATION(40), other('d', 30)];
  const out = orderAurelleCeremonies(input);
  assert.deepEqual(out.map((item) => item.id), [
    'aurelle:work:a', `aurelle:coronation-day:40`, 'aurelle:work:b', `aurelle:hearth-night:40`, 'aurelle:work:c', `aurelle:charter-fair:40`, 'aurelle:work:d',
  ]);
});

test('items with no ceremony id come back in the identical order, and the input is not mutated (seeded random arrays)', () => {
  let seed = 1677;
  const next = () => { seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648; return seed; };
  for (let round = 0; round < 200; round += 1) {
    const items = Array.from({ length: next() % 14 }, (_, i) => other(`${round}:${i}`, 1 + (next() % 4)));
    const sorted = [...items].sort((a, b) => b.occurredAt - a.occurredAt);
    const snapshot = JSON.stringify(sorted);
    assert.deepEqual(orderAurelleCeremonies(sorted), sorted);
    assert.equal(JSON.stringify(sorted), snapshot);
    // With ceremony items mixed in, every non-ceremony item keeps its exact index.
    const mixed = [...sorted];
    for (const make of [CORONATION, HEARTH, FAIR_ITEM]) mixed.splice(next() % (mixed.length + 1), 0, make(1 + (next() % 4)));
    const mixedSorted = mixed.sort((a, b) => b.occurredAt - a.occurredAt);
    const out = orderAurelleCeremonies(mixedSorted);
    assert.equal(out.length, mixedSorted.length);
    mixedSorted.forEach((item, index) => { if (!/^aurelle:(coronation-day|hearth-night|charter-fair):/.test(item.id)) assert.equal(out[index], item, `slot ${index}`); });
  }
});

for (const backend of backends) {
  test(`readNationalNews: a non-finite clock gives no ceremony item in the Aurelle and Korund editions (${backend})`, async (t) => {
    const r = await localRuntime({ backend });
    t.after(() => r.close());
    const news = await r.importModule('lib/national-news.ts');
    // Positive control: a finite clock on the shared Aurelle day, and the Korund anchor, do emit.
    assert.deepEqual(ceremonyIds(await news.readNationalNews(r.db, 'aurelle', MORNING, AURELLE_ON)), [
      `aurelle:coronation-day:${FAIR}`, `aurelle:hearth-night:${FAIR}`, `aurelle:charter-fair:${FAIR}`,
    ]);
    assert.equal(ceremonyIds(await news.readNationalNews(r.db, 'korund', 0, KORUND_ON)).length > 0, true, 'Korund anchor day emits ceremony items');
    for (const clock of NON_FINITE) {
      const aurelle = await news.readNationalNews(r.db, 'aurelle', clock, AURELLE_ON);
      assert.deepEqual(ceremonyIds(aurelle), [], `Aurelle edition at ${String(clock)}`);
      const korund = await news.readNationalNews(r.db, 'korund', clock, KORUND_ON);
      assert.deepEqual(ceremonyIds(korund), [], `Korund edition at ${String(clock)}`);
      assert.deepEqual(ceremonyIds(await news.readNationalNews(r.db, 'aurelle', clock, { coronationDay: true })), [], `Coronation Day only at ${String(clock)}`);
      assert.deepEqual(ceremonyIds(await news.readNationalNews(r.db, 'aurelle', clock, { hearthNight: true })), [], `Hearth Night only at ${String(clock)}`);
      assert.deepEqual(ceremonyIds(await news.readNationalNews(r.db, 'aurelle', clock, { charterFair: true })), [], `Charter Fair only at ${String(clock)}`);
    }
  });
}

test('edition order on the shared day is Coronation Day, Hearth Night, Charter Fair (edition tie-break)', async (t) => {
  const r = await localRuntime({ backend: backends[0] });
  t.after(() => r.close());
  const news = await r.importModule('lib/national-news.ts');
  const edition = await news.readNationalNews(r.db, 'aurelle', MORNING, AURELLE_ON);
  assert.deepEqual(ceremonyIds(edition), [`aurelle:coronation-day:${FAIR}`, `aurelle:hearth-night:${FAIR}`, `aurelle:charter-fair:${FAIR}`]);
});

test('lib/national-news.ts applies the tie-break once, after the sort and before the slice', () => {
  const src = readFileSync(new URL('../lib/national-news.ts', import.meta.url), 'utf8');
  assert.equal(src.split('orderAurelleCeremonies(items.sort((a,b)=>b.occurredAt-a.occurredAt)).slice(0,12)').length - 1, 1);
});

test('mutants die: tie-break rank, run boundary, prefix order, and the edition call (mutantTree copies only, never lib/)', () => {
  const SORT = 'items:orderAurelleCeremonies(items.sort((a,b)=>b.occurredAt-a.occurredAt)).slice(0,12)';
  const REVERSED = 'items:orderAurelleCeremonies(items.reverse().sort((a,b)=>b.occurredAt-a.occurredAt)).slice(0,12)';
  const REVERSED_NO_ORDER = 'items:items.reverse().sort((a,b)=>b.occurredAt-a.occurredAt).slice(0,12)';
  const unit = 'same-instant ceremonies come out Coronation Day';
  const cases = [
    { file: 'lib/aurelle-ceremony-order.ts', find: 'ceremonyRank(a.id) - ceremonyRank(b.id)', replace: 'ceremonyRank(b.id) - ceremonyRank(a.id)', pattern: unit },
    { file: 'lib/aurelle-ceremony-order.ts', find: 'if (slots.length > 1) {', replace: 'if (slots.length > 9) {', pattern: unit },
    { file: 'lib/aurelle-ceremony-order.ts', find: 'out[end]!.occurredAt === out[start]!.occurredAt', replace: 'out[end] !== undefined', pattern: 'only equal instants are reordered' },
    { file: 'lib/aurelle-ceremony-order.ts', find: "'aurelle:hearth-night:', 'aurelle:charter-fair:'", replace: "'aurelle:charter-fair:', 'aurelle:hearth-night:'", pattern: 'the §7.5 prefixes' },
    { file: 'lib/aurelle-ceremony-order.ts', find: 'if (ceremonyRank(out[i]!.id) >= 0) slots.push(i);', replace: 'slots.push(i);', pattern: 'other items keep their slots' },
    { file: 'lib/national-news.ts', find: SORT, replace: REVERSED_NO_ORDER, pattern: 'edition order on the shared day' },
    { file: 'lib/national-news.ts', find: SORT, replace: 'items:items.sort((a,b)=>b.occurredAt-a.occurredAt).slice(0,12)', pattern: 'applies the tie-break once' },
  ];
  const previous = process.env.HARIMU_MUTANT_BACKENDS;
  process.env.HARIMU_MUTANT_BACKENDS = 'sqlite';
  const tree = mutantTree();
  try {
    for (const c of cases) {
      const restore = tree.mutate(c.file, c.find, c.replace);
      try {
        const result = tree.run(['tests/ceremony-cleanup-1677.test.mjs'], c.pattern);
        assert.notEqual(result.status, 0, `mutant survived (${c.file}: ${c.replace}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
    // Reversing push order alone must not change the edition: the order no longer depends on push order.
    const restore = tree.mutate('lib/national-news.ts', SORT, REVERSED);
    try {
      const result = tree.run(['tests/ceremony-cleanup-1677.test.mjs'], 'edition order on the shared day');
      assert.equal(result.status, 0, `edition order depends on push order:\n${result.stdout}\n${result.stderr}`);
    } finally { restore(); }
  } finally {
    tree.close();
    if (previous === undefined) delete process.env.HARIMU_MUTANT_BACKENDS;
    else process.env.HARIMU_MUTANT_BACKENDS = previous;
  }
});
