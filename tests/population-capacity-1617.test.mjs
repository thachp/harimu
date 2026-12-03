/** #1617 (docs §6.2 Population capacity): the square inspector says Dense on a capital, border outpost, or city,
 *  and Sparse on every other square. NEXT_PUBLIC_HARIMU_POPULATION_CAPACITY is HARIMU_UI_PACK index 82 (indexOf only).
 *  Preview "true", production "false". No GRAY slot, no migration, no top-level binding. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import ts from 'typescript';
import { FLAG_PACKS, expandFlagPacks, varsForProcessEnv } from '../lib/flag-pack.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';

const key = 'NEXT_PUBLIC_HARIMU_POPULATION_CAPACITY';
const strip = text => JSON.parse(text.replace(/^\s*\/\/.*$/gm, ''));
const read = file => readFileSync(file, 'utf8');
const require = createRequire(import.meta.url);
const src = read('app/world-zones.tsx');
const js = ts.transpileModule(src, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
const mod = { exports: {} };
new Function('exports', 'require', 'module', js)(mod.exports, name => {
  if (name === '@/lib/land-copy') return { zoneTooltips: {} };
  if (name === '@/lib/map-zone-labels') return require('../lib/map-zone-labels.ts');
  if (name === './world-zones.module.css') return { __esModule: true, default: new Proxy({}, { get: (_, k) => String(k) }) };
  if (name === '@/lib/map-zones') return {};
  if (name === '@/lib/map-ownership') return require('../lib/map-ownership.ts');
  if (name === './report-button') return { ReportButton: () => null };
  return require(name);
}, mod);
const { squareInspection, populationCapacityEnabled, populationCapacityLabel, POPULATION_CAPACITY_FLAG } = mod.exports;
const square = (feature, zone = 'frontier') => ({ x: 1, y: 2, zone, owner: feature ? 'kindle' : null, terrain: 'plains', resource: null, feature });
const capacity = rows => rows.find(([label]) => label === 'Population capacity');

test('flag is UI_PACK index 82 by indexOf, preview true, production false, and not its own binding', () => {
  assert.equal(POPULATION_CAPACITY_FLAG, key);
  assert.equal(FLAG_PACKS.HARIMU_UI_PACK.indexOf(key), 82);
  assert.equal(FLAG_PACKS.HARIMU_UI_PACK.indexOf('NEXT_PUBLIC_HARIMU_SUPPORT_PANEL'), 81);
  for (const value of [undefined, '', 'false', 'TRUE', '1', ' true']) assert.equal(populationCapacityEnabled(value), false, String(value));
  assert.equal(populationCapacityEnabled('true'), true);
  const preview = strip(read('wrangler.jsonc')), prod = strip(read('wrangler.prod.jsonc'));
  assert.equal(preview.vars[key], undefined);
  assert.equal(prod.vars[key], undefined);
  assert.equal(preview.vars.HARIMU_UI_PACK[key], 'true');
  assert.equal(prod.vars.HARIMU_UI_PACK[key], 'false');
  assert.equal(expandFlagPacks(preview.vars)[key], 'true');
  assert.equal(expandFlagPacks(prod.vars)[key], 'false');
  assert.equal(varsForProcessEnv(preview.vars)[key], 'true');
  assert.equal(varsForProcessEnv({ HARIMU_UI_PACK: preview.vars.HARIMU_UI_PACK, [key]: 'false' })[key], 'false');
});

test('population capacity row: each city feature is Dense, rural Heartland is Sparse, and the flag hides the row', () => {
  for (const feature of ['capital', 'border outpost', 'city']) {
    assert.equal(populationCapacityLabel(feature), 'Dense', feature);
    const row = capacity(squareInspection(square(feature), {}, null, true));
    assert.deepEqual(row, ['Population capacity', 'Dense'], feature);
    assert.equal(row[1], 'Dense');
    assert.doesNotMatch(row[1], /\d/, 'no citizen count');
  }
  const rural = square(null, 'heartland');
  assert.equal(rural.zone, 'heartland');
  assert.equal(rural.feature, null);
  assert.equal(populationCapacityLabel(rural.feature), 'Sparse');
  assert.deepEqual(capacity(squareInspection(rural, {}, null, true)), ['Population capacity', 'Sparse']);
  for (const feature of [undefined, '', 'wonder site']) assert.equal(populationCapacityLabel(feature), 'Sparse', String(feature));
  const off = squareInspection(square('capital'));
  assert.equal(capacity(off), undefined, 'flag off hides the row');
  assert.deepEqual(off.map(([label]) => label), ['Zone', 'Owner', 'Terrain', 'Resource', 'Acquisition']);
  for (const value of [false, 'false']) assert.equal(capacity(squareInspection(square('city'), {}, null, value === 'true')), undefined);
});

test('a square the client never received is not labeled', () => {
  const city = square('city');
  const rural = square(null, 'heartland');
  const received = [rural];
  assert.equal(received.some(s => s.feature === 'city'), false);
  const rows = received.map(s => squareInspection(s, {}, null, true));
  assert.equal(rows.length, received.length);
  assert.deepEqual(rows.map(capacity), [['Population capacity', 'Sparse']]);
  assert.equal(populationCapacityLabel(city.feature), 'Dense', 'the omitted city would have been Dense');
});
test('mutants of the flag gate and each city feature are caught', () => {
  const cases = [
    { find: 'if (capacityOn) rows.push', replace: 'if (true) rows.push', pattern: 'population capacity row' },
    { find: "feature === 'capital' || ", replace: '', pattern: 'population capacity row' },
    { find: "feature === 'border outpost' || ", replace: '', pattern: 'population capacity row' },
    { find: "feature === 'city'", replace: "feature === 'metropolis'", pattern: 'population capacity row' },
    { find: "? 'Dense' : 'Sparse'", replace: "? 'Sparse' : 'Dense'", pattern: 'population capacity row' },
  ];
  const tree = mutantTree();
  try {
    for (const c of cases) {
      const restore = tree.mutate('app/world-zones.tsx', c.find, c.replace);
      try {
        const result = tree.run(['tests/population-capacity-1617.test.mjs'], c.pattern);
        assert.notEqual(result.status, 0, `mutant survived (${c.find}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
  } finally { tree.close(); }
});
