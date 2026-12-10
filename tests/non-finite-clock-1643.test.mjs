/** #1643: a non-finite clock (NaN, ±Infinity) emits no ceremony in the three Aurelle ceremony modules (Coronation Day, Hearth Night,
 *  Charter Fair) or the four Korund ceremony modules (Plan Day, Production Drive, Chairman's Birthday, People's Congress). ARC on #1643, scope (b).
 *  #1677: Hearth Night and Charter Fair joined the list, and in every module the guard now sits first, before `Math.trunc`, with no dead
 *  `Number.isFinite(nowMs) ? … : 0` fallback line (QA1 nits on #1647 / #1656 / #1664). The Kindle ceremonies are SDE1's and already guard first.
 *  A finite 0 (the Chair anchor) still counts as a day. Finite-clock output and flag-off output stay byte-identical.
 *  No flag, no migration. Mutants run in mutantTree() copies only. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { aurelleCoronationDayAt, aurelleCoronationDayNewsItems } from '../lib/aurelle-coronation-day-ceremony.ts';
import { aurelleHearthNightAt, aurelleHearthNightNewsItems } from '../lib/aurelle-hearth-night-ceremony.ts';
import { aurelleCharterFairAt, aurelleCharterFairNewsItems } from '../lib/aurelle-charter-fair-ceremony.ts';
import { korundPlanDayAt, planDayNewsItems, readPlanDay } from '../lib/korund-plan-day.ts';
import { korundClosedProductionDriveRallyAt, korundProductionDriveRallyAt, productionDriveNewsItems, readProductionDrive } from '../lib/korund-production-drive.ts';
import { chairmanBirthdayNewsItems, korundChairmanBirthdayDayAt, readChairmanBirthday } from '../lib/korund-chairman-birthday-day.ts';
import { korundPeoplesCongressDayAt, peoplesCongressNewsItems, readPeoplesCongress } from '../lib/korund-peoples-congress-day.ts';
import { mutantTree } from './helpers/mutant-tree.mjs';

const NON_FINITE = [NaN, Infinity, -Infinity];
const GUARD = '  if (!Number.isFinite(nowMs)) return null; // #1643 non-finite clock: no ceremony\n';
const TRUNC = '  const now = Math.trunc(nowMs);\n';
const OLD_FALLBACK = 'const now = Number.isFinite(nowMs) ? Math.trunc(nowMs) : 0;';

const modules = [
  { name: 'Aurelle Coronation Day', file: 'lib/aurelle-coronation-day-ceremony.ts', guards: 1, at: aurelleCoronationDayAt, views: [], items: aurelleCoronationDayNewsItems },
  { name: 'Aurelle Hearth Night', file: 'lib/aurelle-hearth-night-ceremony.ts', guards: 1, at: aurelleHearthNightAt, views: [], items: aurelleHearthNightNewsItems },
  { name: 'Aurelle Charter Fair', file: 'lib/aurelle-charter-fair-ceremony.ts', guards: 1, at: aurelleCharterFairAt, views: [], items: aurelleCharterFairNewsItems },
  { name: 'Korund Plan Day', file: 'lib/korund-plan-day.ts', guards: 1, at: korundPlanDayAt, views: [readPlanDay], items: planDayNewsItems },
  { name: 'Korund Production Drive', file: 'lib/korund-production-drive.ts', fallbacks: 1, at: korundProductionDriveRallyAt, views: [readProductionDrive], items: productionDriveNewsItems, closed: korundClosedProductionDriveRallyAt },
  { name: "Korund Chairman's Birthday", file: 'lib/korund-chairman-birthday-day.ts', guards: 1, at: korundChairmanBirthdayDayAt, views: [readChairmanBirthday], items: chairmanBirthdayNewsItems },
  { name: "Korund People's Congress", file: 'lib/korund-peoples-congress-day.ts', guards: 1, at: korundPeoplesCongressDayAt, views: [readPeoplesCongress], items: peoplesCongressNewsItems },
];

for (const m of modules) {
  test(`${m.name}: a non-finite clock gives no ceremony date`, () => {
    for (const v of NON_FINITE) {
      assert.equal(m.at(v), null, `${m.name} date for ${String(v)}`);
      if (m.closed) assert.equal(m.closed(v), null, `${m.name} closed Rally for ${String(v)}`);
    }
  });

  test(`${m.name}: a non-finite clock emits no news or plan item`, () => {
    for (const v of NON_FINITE) {
      assert.deepEqual(m.items(v), [], `${m.name} news items for ${String(v)}`);
      for (const view of m.views) assert.equal(view(v), null, `${m.name} plan view for ${String(v)}`);
    }
  });

  test(`${m.name}: a finite 0 still counts as a day`, () => {
    assert.equal(m.at(0), 0, `${m.name} at the anchor`);
    assert.equal(m.items(0).length > 0, true, `${m.name} emits its item at the anchor`);
  });
}

test('each ceremony window puts the #1643 guard first, then Math.trunc, with no dead fallback line (QA1 nits on #1647 / #1656 / #1664)', () => {
  for (const m of modules) {
    const src = readFileSync(new URL(`../${m.file}`, import.meta.url), 'utf8');
    assert.equal(src.split(GUARD).length - 1, 1, m.file);
    assert.equal(src.includes(GUARD + TRUNC), true, `${m.file}: guard sits first, right before Math.trunc`);
    // Production Drive keeps one fallback in korundClosedProductionDriveRallyAt, which is not a #1643 guard site.
    assert.equal(src.split(OLD_FALLBACK).length - 1, m.fallbacks ?? 0, `${m.file}: no dead fallback in the day-window function`);
  }
});

test('mutants die: removing the #1643 guard makes each module emit for a non-finite clock (mutantTree copies only, never lib/)', () => {
  const cases = [
    { file: 'lib/aurelle-coronation-day-ceremony.ts', pattern: 'Aurelle Coronation Day: a non-finite clock' },
    { file: 'lib/aurelle-hearth-night-ceremony.ts', pattern: 'Aurelle Hearth Night: a non-finite clock' },
    { file: 'lib/aurelle-charter-fair-ceremony.ts', pattern: 'Aurelle Charter Fair: a non-finite clock' },
    { file: 'lib/korund-plan-day.ts', pattern: 'Korund Plan Day: a non-finite clock' },
    { file: 'lib/korund-production-drive.ts', pattern: 'Korund Production Drive: a non-finite clock' },
    { file: 'lib/korund-chairman-birthday-day.ts', pattern: "Korund Chairman's Birthday: a non-finite clock" },
    { file: 'lib/korund-peoples-congress-day.ts', pattern: "Korund People's Congress: a non-finite clock" },
  ];
  const tree = mutantTree();
  try {
    for (const c of cases) {
      {
        const src = readFileSync(new URL(`../${c.file}`, import.meta.url), 'utf8');
        assert.equal(src.split(GUARD).length - 1, 1, c.file);
        const mutated = src.replace(GUARD, '');
        const restore = tree.mutate(c.file, src, mutated);
        try {
          const result = tree.run(['tests/non-finite-clock-1643.test.mjs'], c.pattern);
          assert.notEqual(result.status, 0, `mutant survived (${c.file}):\n${result.stdout}\n${result.stderr}`);
        } finally { restore(); }
      }
    }
  } finally {
    tree.close();
  }
});

test('mutants die: putting the old fallback line back before the guard fails the guard-first pin in each module (mutantTree copies only, never lib/)', () => {
  const tree = mutantTree();
  try {
    for (const m of modules) {
      const src = readFileSync(new URL(`../${m.file}`, import.meta.url), 'utf8');
      assert.equal(src.split(GUARD + TRUNC).length - 1, 1, m.file);
      // Behaviour-equivalent for every clock, so only the source pin can catch it.
      const restore = tree.mutate(m.file, GUARD + TRUNC, `  ${OLD_FALLBACK}\n` + GUARD);
      try {
        const result = tree.run(['tests/non-finite-clock-1643.test.mjs'], 'puts the #1643 guard first');
        assert.notEqual(result.status, 0, `mutant survived (${m.file}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
  } finally {
    tree.close();
  }
});
