/** #1654: Aurelle Hearth Night ceremony on the #1146 clock (docs §7.5).
 *  Window = the real UTC day of each #1146 hearthNight.nextAt timestamp, same rule as #1637. Wires the existing aurelle-hearth-night
 *  Court Gazette template unchanged (ARC on #1654). On a day shared with Coronation Day, both items appear with separate ids,
 *  Coronation Day first. kind 'decree', source 'deterministic'. Keeps the #1643 non-finite-clock guard.
 *  Rides HARIMU_AURELLE_HEARTH_NIGHT_ENABLED (no new flag, no migration, no panel). Mutants run in mutantTree() copies only. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { AURELLE_HEARTH_NIGHT_CYCLE_MS } from '../lib/aurelle-hearth-night.ts';
import { aurelleHearthNightAt, aurelleHearthNightNewsItems } from '../lib/aurelle-hearth-night-ceremony.ts';
import { utcDayStartMs } from '../lib/korund-production-drive.ts';
import { pressPack } from '../lib/press-templates.ts';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';
import { orderAurelleCeremonies } from '../lib/aurelle-ceremony-order.ts';

const DAY = 86_400_000;
const FLAG = 'HARIMU_AURELLE_HEARTH_NIGHT_ENABLED';
const CORONATION_FLAG = 'HARIMU_AURELLE_CORONATION_DAY_ENABLED';
/** Second Hearth Night (30 real days after the Unix-epoch one), midnight UTC. Shared with Coronation Day. */
const HEARTH = AURELLE_HEARTH_NIGHT_CYCLE_MS;
const DAY_START = utcDayStartMs(HEARTH);
const MORNING = DAY_START + 6 * 3_600_000;
const NEXT_MORNING = DAY_START + DAY + 6 * 3_600_000;
const MID_CYCLE = HEARTH + 15 * DAY;
const TITLE = 'Hearth Night approaches';
const TEXT = 'On Hearth Night the Kinward Rite will bless the houses of the realm. Let every hall tend its name-stones.';
const ITEM = { id: `aurelle:hearth-night:${HEARTH}`, title: TITLE, text: TEXT, occurredAt: HEARTH, source: 'deterministic', kind: 'decree' };
const NON_FINITE = [NaN, Infinity, -Infinity];
const backends = process.env.HARIMU_MUTANT_BACKENDS ? process.env.HARIMU_MUTANT_BACKENDS.split(',') : ['sqlite', 'postgres'];

test('Hearth Night is the #1146 clock UTC day, not a mid-cycle day', () => {
  assert.equal(aurelleHearthNightAt(MORNING), HEARTH);
  assert.equal(aurelleHearthNightAt(HEARTH), HEARTH);
  assert.equal(aurelleHearthNightAt(DAY_START + DAY - 1), HEARTH);
  assert.equal(aurelleHearthNightAt(MID_CYCLE), null);
  assert.deepEqual(aurelleHearthNightNewsItems(MORNING), [ITEM]);
});

test('the item uses the existing aurelle-hearth-night template verbatim', () => {
  const row = pressPack('aurelle').templates.find((item) => item.id === 'aurelle-hearth-night');
  assert.equal(row.headline, TITLE);
  assert.equal(row.body.join(' '), TEXT);
  const [item] = aurelleHearthNightNewsItems(MORNING);
  assert.equal(item.title, row.headline);
  assert.equal(item.text, row.body.join(' '));
  const src = readFileSync(new URL('../lib/aurelle-hearth-night-ceremony.ts', import.meta.url), 'utf8');
  assert.equal(src.includes(TITLE), false, 'no copy is duplicated in the ceremony module');
  assert.equal(src.includes('name-stones'), false);
});

test('after the Hearth Night UTC day the ceremony is closed', () => {
  assert.equal(aurelleHearthNightAt(DAY_START - 1), null, 'the UTC day before Hearth Night is not the ceremony');
  assert.equal(aurelleHearthNightAt(DAY_START + DAY), null);
  assert.equal(aurelleHearthNightAt(NEXT_MORNING), null);
  assert.deepEqual(aurelleHearthNightNewsItems(DAY_START - 1), []);
  assert.deepEqual(aurelleHearthNightNewsItems(NEXT_MORNING), []);
});

test('a non-finite clock gives no Hearth Night ceremony (#1643 guard), a finite 0 still counts', () => {
  for (const v of NON_FINITE) {
    assert.equal(aurelleHearthNightAt(v), null, String(v));
    assert.deepEqual(aurelleHearthNightNewsItems(v), [], String(v));
  }
  assert.equal(aurelleHearthNightAt(0), 0);
  assert.equal(aurelleHearthNightNewsItems(0).length, 1);
});

async function seed(t, backend, { hearth = true, coronation = false, now = MORNING } = {}) {
  const r = await localRuntime({ backend });
  t.after(() => r.close());
  r.setNow(now);
  if (hearth) r.setFixtureEnv(FLAG, 'true');
  if (coronation) r.setFixtureEnv(CORONATION_FLAG, 'true');
  await r.db.prepare("UPDATE citizens SET nation_id='aurelle' WHERE clerk_user_id='alice'").run();
  await r.db.prepare("UPDATE citizens SET nation_id='korund' WHERE clerk_user_id='cara'").run();
  return r;
}

const hearthItems = (body) => (body?.items ?? []).filter((item) => String(item.id).startsWith('aurelle:hearth-night:'));
const ceremonyIds = (body) => (body?.items ?? []).map((item) => String(item.id)).filter((id) => id.startsWith('aurelle:hearth-night:') || id.startsWith('aurelle:coronation-day:'));

for (const backend of backends) {
  test(`flag off: Aurelle edition stays byte-identical (${backend})`, async (t) => {
    const r = await seed(t, backend, { hearth: false, coronation: true });
    const off = await r.call('news', 'alice');
    assert.equal(off.status, 200);
    assert.deepEqual(hearthItems(off.data), []);
    r.setFixtureEnv(FLAG, 'false');
    const again = await r.call('news', 'alice');
    assert.equal(JSON.stringify(again.data.items), JSON.stringify(off.data.items));
    r.setNow(MID_CYCLE);
    r.setFixtureEnv(FLAG, 'true');
    const midOn = await r.call('news', 'alice');
    r.setFixtureEnv(FLAG, 'false');
    const midOff = await r.call('news', 'alice');
    assert.equal(JSON.stringify(midOn.data.items), JSON.stringify(midOff.data.items), 'flag on, off Hearth Night: edition unchanged');
  });

  test(`hearth flag on adds one Gazette item on the day; Kindle and Korund editions have none (${backend})`, async (t) => {
    const r = await seed(t, backend);
    r.setFixtureEnv(FLAG, 'false');
    const offBase = JSON.stringify((await r.call('news', 'alice')).data.items);
    r.setFixtureEnv(FLAG, 'true');
    const on = await r.call('news', 'alice');
    assert.equal(on.status, 200);
    assert.equal(on.data.nationId, 'aurelle');
    const items = hearthItems(on.data);
    assert.equal(items.length, 1);
    assert.deepEqual(items[0], ITEM);
    assert.equal(JSON.stringify(on.data.items.filter((item) => !String(item.id).startsWith('aurelle:hearth-night:'))), offBase, 'every other item is unchanged');
    r.setNow(NEXT_MORNING);
    assert.deepEqual(hearthItems((await r.call('news', 'alice')).data), []);
    r.setNow(MORNING);
    assert.deepEqual(hearthItems((await r.call('news', 'bob')).data), [], 'Kindle edition');
    assert.deepEqual(hearthItems((await r.call('news', 'cara')).data), [], 'Korund edition');
  });

  test(`shared day: Hearth Night and Coronation Day both appear, separate ids, Coronation Day first (${backend})`, async (t) => {
    const r = await seed(t, backend, { hearth: true, coronation: true });
    const on = await r.call('news', 'alice');
    assert.equal(on.status, 200);
    assert.deepEqual(ceremonyIds(on.data), [`aurelle:coronation-day:${HEARTH}`, `aurelle:hearth-night:${HEARTH}`]);
    const hearth = hearthItems(on.data)[0];
    assert.deepEqual(hearth, ITEM);
  });
}

test('newsEditionOptions passes hearthNight when the Hearth Night flag is on', async (t) => {
  const r = await localRuntime();
  t.after(() => r.close());
  const news = await r.importModule('lib/national-news.ts');
  assert.equal('hearthNight' in news.newsEditionOptions({}, 'alice'), false);
  assert.equal(news.newsEditionOptions({ [FLAG]: 'false' }, 'alice').hearthNight, undefined);
  assert.equal(news.newsEditionOptions({ [CORONATION_FLAG]: 'true' }, 'alice').hearthNight, undefined);
  assert.equal(news.newsEditionOptions({ [FLAG]: 'true' }, 'alice').hearthNight, true);
  const kindle = await news.readNationalNews(r.db, 'kindle', MORNING, { hearthNight: true });
  assert.deepEqual(hearthItems(kindle), []);
  const korund = await news.readNationalNews(r.db, 'korund', MORNING, { hearthNight: true });
  assert.deepEqual(hearthItems(korund), []);
});

test('§7.5 comparator, Hearth Night vs Coronation Day: same instant reads Coronation Day then Hearth Night; different instants stay newest first (#1677)', () => {
  const C = (at) => ({ id: `aurelle:coronation-day:${at}`, occurredAt: at });
  const H = (at) => ({ id: `aurelle:hearth-night:${at}`, occurredAt: at });
  const F = (at) => ({ id: `aurelle:charter-fair:${at}`, occurredAt: at });
  assert.deepEqual(orderAurelleCeremonies([H(HEARTH), C(HEARTH)]), [C(HEARTH), H(HEARTH)]);
  assert.deepEqual(orderAurelleCeremonies([C(HEARTH), H(HEARTH)]), [C(HEARTH), H(HEARTH)]);
  // All three at one instant: Coronation Day, Hearth Night, Charter Fair.
  assert.deepEqual(orderAurelleCeremonies([F(HEARTH), H(HEARTH), C(HEARTH)]), [C(HEARTH), H(HEARTH), F(HEARTH)]);
  // Different instants (newest first): the ceremony order must not be re-ranked across instants.
  assert.deepEqual(orderAurelleCeremonies([H(30), C(10)]), [H(30), C(10)]);
  assert.deepEqual(orderAurelleCeremonies([F(40), H(30), C(10)]), [F(40), H(30), C(10)]);
});

test('mutants die: UTC-day Hearth Night clock, verbatim copy, Aurelle-only, flag-off, non-finite guard, §7.5 comparator rank swap and equal-instant run (mutantTree copies only, never lib/)', () => {
  const cases = [
    { file: 'lib/aurelle-hearth-night-ceremony.ts', find: 'if (utcDayStartMs(last) === day) return last;', replace: 'if (last <= now) return last;', pattern: 'after the Hearth Night UTC day the ceremony is closed' },
    { file: 'lib/aurelle-hearth-night-ceremony.ts', find: 'if (utcDayStartMs(next) === day) return next;', replace: 'if (utcDayStartMs(next - 1) === day) return next;', pattern: 'after the Hearth Night UTC day the ceremony is closed' },
    { file: 'lib/aurelle-hearth-night-ceremony.ts', find: "item.id === 'aurelle-hearth-night'", replace: "item.id === 'aurelle-coronation'", pattern: 'existing aurelle-hearth-night template verbatim' },
    { file: 'lib/aurelle-hearth-night-ceremony.ts', find: "kind: 'decree' as const", replace: "kind: 'template' as const", pattern: 'Hearth Night is the #1146 clock UTC day' },
    { file: 'lib/aurelle-hearth-night-ceremony.ts', find: '  if (!Number.isFinite(nowMs)) return null; // #1643 non-finite clock: no ceremony\n', replace: '', pattern: 'a non-finite clock gives no Hearth Night ceremony' },
    { file: 'lib/national-news.ts', find: "nationId==='aurelle'&&options.hearthNight", replace: "nationId==='aurelle'", pattern: 'flag off: Aurelle edition stays byte-identical' },
    { file: 'lib/national-news.ts', find: "nationId==='aurelle'&&options.hearthNight", replace: 'options.hearthNight', pattern: 'Kindle and Korund editions have none' },
    { file: 'lib/national-news.ts', find: '{ hearthNight: true }', replace: '{ }', pattern: 'newsEditionOptions passes hearthNight' },
    // #1677 comparator mutants, replacing the removed Coronation / Hearth push-swap mutant (ARC OK on #1677).
    { file: 'lib/aurelle-ceremony-order.ts', find: "'aurelle:coronation-day:', 'aurelle:hearth-night:',", replace: "'aurelle:hearth-night:', 'aurelle:coronation-day:',", pattern: '§7.5 comparator, Hearth Night vs Coronation Day' },
    { file: 'lib/aurelle-ceremony-order.ts', find: 'out[end]!.occurredAt === out[start]!.occurredAt', replace: 'out[end] !== undefined', pattern: '§7.5 comparator, Hearth Night vs Coronation Day' },
  ];
  const previous = process.env.HARIMU_MUTANT_BACKENDS;
  process.env.HARIMU_MUTANT_BACKENDS = 'sqlite';
  const tree = mutantTree();
  try {
    for (const c of cases) {
      const restore = tree.mutate(c.file, c.find, c.replace);
      try {
        const result = tree.run(['tests/aurelle-hearth-night-1654.test.mjs'], c.pattern);
        assert.notEqual(result.status, 0, `mutant survived (${c.file}: ${c.replace}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
  } finally {
    tree.close();
    if (previous === undefined) delete process.env.HARIMU_MUTANT_BACKENDS;
    else process.env.HARIMU_MUTANT_BACKENDS = previous;
  }
});
