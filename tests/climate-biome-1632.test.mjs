/** #1632 (docs §6.2 Climate / biome): the square inspector shows the nation's phrase on a heartland or frontier
 *  block square. NEXT_PUBLIC_HARIMU_CLIMATE_BIOME is HARIMU_UI_PACK index 83 (indexOf only, never at(-1)).
 *  Preview "true", production "false". No GRAY slot, no migration, no industry boost, terrain biome arrays unchanged.
 *  Flag off: GET /api/world/squares is byte-identical. Fog-omitted squares stay omitted. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import ts from 'typescript';
import { FLAG_PACKS, expandFlagPacks, varsForProcessEnv } from '../lib/flag-pack.mjs';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';

// lib/map-zones.ts imports the registry (extensionless), so it loads through the test runtime (#491).
const { CLIMATE_BIOME_FLAG: serverFlag, climatePhrase, climatePhrases, commonsCentre, frontierRadius, mappedNations } = await (async () => {
  const r = await localRuntime();
  try { return await r.importModule('lib/map-zones.ts'); } finally { await r.close(); }
})();

const key = 'NEXT_PUBLIC_HARIMU_CLIMATE_BIOME';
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
const { squareInspection, climateBiomeEnabled, CLIMATE_BIOME_FLAG, zoneGridCells } = mod.exports;
const climateRow = rows => rows.find(([label]) => label === 'Climate / biome');
const square = over => ({ x: 1, y: 2, zone: 'frontier', owner: 'kindle', terrain: 'plains', resource: null, feature: null, ...over });
const at = (squares, x, y) => squares.find(s => s.x === x && s.y === y);
const biomes = {
  kindle: ['plains', 'hills', 'volcanic badland'],
  korund: ['mountains', 'cliff/plateau', 'hills'],
  aurelle: ['cliff/plateau', 'plains', 'coast'],
  confluence: ['river edge', 'wetland', 'hills'],
};
/** §6.2 Climate / biome cell, parenthetical nation name removed, capitalization as written.
 *  docs.harimu.com/world/map-design and thachp/harimu-docs content/world/map-design.mdx.
 *  #1632 names the four seeded phrases. These literals are not read from climatePhrases. */
const docPhrases = {
  kindle: 'Volcanic savanna',
  confluence: 'delta and coast',
  meridian: 'geothermal coast',
  korund: 'mountain plateau',
  aurelle: 'cliffs and steppe',
  ilmar: 'desert and salt flats',
  hoarvale: 'glacier, fjord and tundra',
  varkand: 'fog moor and marsh highland',
  veldwood: 'old-growth forest',
  fulmara: 'storm headland and archipelago',
};

test('flag is UI_PACK index 83 by indexOf, preview true, production false, and not its own binding', () => {
  assert.equal(CLIMATE_BIOME_FLAG, key);
  assert.equal(serverFlag, key);
  assert.equal(FLAG_PACKS.HARIMU_UI_PACK.indexOf(key), 83);
  assert.equal(FLAG_PACKS.HARIMU_UI_PACK.indexOf('NEXT_PUBLIC_HARIMU_POPULATION_CAPACITY'), 82);
  assert.equal(FLAG_PACKS.HARIMU_UI_PACK.length, FLAG_PACKS.HARIMU_UI_PACK.indexOf(key) + 1);
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.includes(key), false);
  assert.equal(FLAG_PACKS.HARIMU_CITY_PACK.includes(key), false);
  for (const value of [undefined, '', 'false', 'TRUE', '1', ' true']) assert.equal(climateBiomeEnabled(value), false, String(value));
  assert.equal(climateBiomeEnabled('true'), true);
  const preview = strip(read('wrangler.jsonc')), prod = strip(read('wrangler.prod.jsonc'));
  assert.equal(preview.vars[key], undefined);
  assert.equal(prod.vars[key], undefined);
  assert.equal(preview.vars.HARIMU_UI_PACK[key], 'true');
  assert.equal(prod.vars.HARIMU_UI_PACK[key], 'false');
  assert.equal(Object.keys(preview.vars.HARIMU_UI_PACK).indexOf(key), 83);
  assert.equal(Object.keys(prod.vars.HARIMU_UI_PACK).indexOf(key), 83);
  assert.equal(expandFlagPacks(preview.vars)[key], 'true');
  assert.equal(expandFlagPacks(prod.vars)[key], 'false');
  assert.equal(varsForProcessEnv(preview.vars)[key], 'true');
  assert.equal(varsForProcessEnv({ HARIMU_UI_PACK: preview.vars.HARIMU_UI_PACK, [key]: 'false' })[key], 'false');
  assert.doesNotMatch(src, /Volcanic savanna/, 'the client prints the payload phrase; it does not hardcode one');
});

test('each block nation has its §6.2 phrase, the ring is included, and a square outside the block has none', () => {
  assert.deepEqual(climatePhrases, docPhrases, 'the module phrase table is the §6.2 literals');
  for (const phrase of Object.values(docPhrases)) {
    assert.doesNotMatch(phrase, /\d/);
    assert.equal(phrase.includes('%'), false);
    assert.equal(phrase.includes('('), false);
  }
  for (const nation of mappedNations) {
    assert.equal(climatePhrase(nation.capital.x, nation.capital.y), docPhrases[nation.id], nation.id);
    assert.deepEqual([...nation.biome], biomes[nation.id], `${nation.id} terrain biome mix is unchanged`);
  }
  const kindleCap = mappedNations.find(n => n.id === 'kindle');
  assert.equal(climatePhrase(kindleCap.capital.x, kindleCap.capital.y), 'Volcanic savanna');
  const kindle = mappedNations.find(n => n.id === 'kindle');
  assert.equal(climatePhrase(kindle.capital.x, kindle.capital.y + frontierRadius), climatePhrases.kindle, 'the frontier ring is in the block');
  assert.equal(climatePhrase(kindle.capital.x, kindle.capital.y + frontierRadius + 1), null, 'one square outside the block has no phrase');
  assert.equal(climatePhrase(0, 0), null, 'wildlands corner');
  assert.equal(climatePhrase(commonsCentre.x, commonsCentre.y), null, 'commons centre');
  assert.equal(climatePhrase(3, 3, [
    { id: 'korund', capital: { x: 3, y: 3 }, biome: ['hills'] },
    { id: 'kindle', capital: { x: 3, y: 3 }, biome: ['plains'] },
  ]), 'mountain plateau', 'the first nation in the list wins an overlap');
  for (const id of ['meridian', 'ilmar', 'hoarvale', 'varkand', 'veldwood', 'fulmara']) {
    assert.equal(mappedNations.some(n => n.id === id), false, `${id} has no block yet`);
    assert.equal(climatePhrase(0, 0, [{ id, capital: { x: 0, y: 0 }, biome: ['plains'] }]), docPhrases[id], id);
  }
});

test('climate row shows the payload phrase after Terrain and hides it when the flag is off or the square has no phrase', () => {
  for (const nation of mappedNations) {
    const rows = squareInspection(square({ climate: docPhrases[nation.id], terrain: 'city', feature: 'capital', owner: nation.id }), {}, null, false, true);
    assert.deepEqual(climateRow(rows), ['Climate / biome', docPhrases[nation.id]], nation.id);
    const labels = rows.map(([label]) => label);
    assert.equal(labels.indexOf('Climate / biome'), labels.indexOf('Terrain') + 1, nation.id);
    assert.doesNotMatch(docPhrases[nation.id], /\d|%/);
  }
  const off = squareInspection(square({ climate: 'Volcanic savanna' }), {}, null, false, false);
  assert.equal(climateRow(off), undefined, 'flag off hides the row');
  assert.deepEqual(off.map(([label]) => label), ['Zone', 'Owner', 'Terrain', 'Resource', 'Acquisition']);
  assert.equal(climateRow(squareInspection(square({ owner: 'kindle', zone: 'frontier' }), {}, null, false, true)), undefined, 'no phrase means no row, even when the owner is a nation');
  assert.equal(climateRow(squareInspection(square({ zone: 'wildlands', owner: null }), {}, null, false, true)), undefined);
  assert.equal(climateRow(squareInspection(square({ zone: 'commons', owner: null }), {}, null, false, true)), undefined);
  const received = [square({ x: 0, y: 0, zone: 'wildlands', owner: null })];
  const hidden = square({ x: 9, y: 9, climate: 'Volcanic savanna' });
  assert.equal(received.some(s => s.x === hidden.x && s.y === hidden.y), false);
  assert.equal(climateRow(squareInspection(received[0], {}, null, false, true)), undefined);
  const cells = zoneGridCells({ width: 2, height: 1, fogged: true, squares: [square({ x: 0, y: 0, climate: 'mountain plateau', owner: 'korund' })] });
  assert.equal(cells.some(cell => cell.kind === 'unknown'), true);
  assert.equal(cells.some(cell => cell.kind === 'unknown' && 'climate' in cell), false, 'an omitted square is not a cell the inspector can label');
});

for (const backend of ['sqlite', 'postgres']) {
  test(`${backend}: climate flag off is byte-identical; flag on labels each block and fog still omits the same squares`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    const unset = await r.call('world/squares');
    r.setFixtureEnv(key, 'false');
    const off = await r.call('world/squares');
    assert.equal(off.status, 200);
    assert.equal(JSON.stringify(off.data), JSON.stringify(unset.data), 'flag false is byte-identical to flag unset');
    for (const s of off.data.squares) assert.equal(Object.hasOwn(s, 'climate'), false, `${s.x},${s.y}`);

    r.setFixtureEnv(key, 'true');
    const on = await r.call('world/squares');
    assert.equal(on.status, 200);
    const { squares: onSquares, ...onRest } = on.data, { squares: offSquares, ...offRest } = off.data;
    assert.deepEqual(onRest, offRest, 'flag on only adds climate on some squares');
    assert.equal(onSquares.length, offSquares.length);
    const allowed = new Set(Object.values(docPhrases));
    for (let i = 0; i < onSquares.length; i++) {
      const rest = { ...onSquares[i] };
      delete rest.climate;
      assert.deepEqual(rest, offSquares[i], `${onSquares[i].x},${onSquares[i].y} other keys unchanged`);
      if (Object.hasOwn(onSquares[i], 'climate')) assert.ok(allowed.has(onSquares[i].climate), onSquares[i].climate);
      else assert.equal(onSquares[i].climate, undefined);
    }
    const cap = id => mappedNations.find(n => n.id === id).capital;
    assert.equal(at(onSquares, cap('kindle').x, cap('kindle').y).climate, 'Volcanic savanna');
    assert.equal(at(onSquares, cap('korund').x, cap('korund').y).climate, 'mountain plateau');
    assert.equal(at(onSquares, cap('aurelle').x, cap('aurelle').y).climate, 'cliffs and steppe');
    assert.equal(at(onSquares, cap('confluence').x, cap('confluence').y).climate, 'delta and coast');
    for (const nation of mappedNations) {
      const hit = at(onSquares, nation.capital.x, nation.capital.y);
      assert.equal(hit.terrain, at(offSquares, nation.capital.x, nation.capital.y).terrain, `${nation.id} terrain is unchanged`);
    }
    const kindle = mappedNations.find(n => n.id === 'kindle');
    const edge = at(onSquares, kindle.capital.x, kindle.capital.y + frontierRadius);
    assert.equal(edge.owner, null);
    assert.equal(edge.zone, 'frontier');
    assert.equal(edge.climate, 'Volcanic savanna', 'an unowned frontier square in the block is still labeled');
    const outside = at(onSquares, kindle.capital.x, kindle.capital.y + frontierRadius + 1);
    assert.equal(Object.hasOwn(outside, 'climate'), false, 'a square outside the block gets no climate key');
    const wild = at(onSquares, 0, 0);
    assert.equal(wild.zone, 'wildlands');
    assert.equal(Object.hasOwn(wild, 'climate'), false);
    const commons = at(onSquares, commonsCentre.x, commonsCentre.y);
    assert.equal(commons.zone, 'commons');
    assert.equal(Object.hasOwn(commons, 'climate'), false);

    await r.db.prepare("UPDATE citizens SET nation_id='korund' WHERE clerk_user_id='alice'").run();
    r.setFixtureEnv('HARIMU_KORUND_MAP_FOG_ENABLED', 'true');
    const hiddenOn = await r.call('world/squares', 'alice');
    const full = await r.call('world/squares', 'bob');
    r.setFixtureEnv(key, 'false');
    const hiddenOff = await r.call('world/squares', 'alice');
    const pair = s => `${s.x},${s.y}`;
    assert.deepEqual(hiddenOn.data.squares.map(pair), hiddenOff.data.squares.map(pair), 'climate on does not change which squares fog omits');
    assert.equal(hiddenOn.data.squares.some(s => s.x === kindle.capital.x && s.y === kindle.capital.y), false, 'the Kindle capital stays omitted for a Korund viewer');
    assert.equal(full.data.squares.some(s => s.x === kindle.capital.x && s.y === kindle.capital.y && s.climate === 'Volcanic savanna'), true);
    const korund = mappedNations.find(n => n.id === 'korund');
    assert.equal(at(hiddenOn.data.squares, korund.capital.x, korund.capital.y).climate, 'mountain plateau');
    assert.equal(hiddenOn.data.fogged, true);
    assert.equal(Object.hasOwn(hiddenOff.data.squares.find(s => s.x === korund.capital.x && s.y === korund.capital.y), 'climate'), false);
  });
}

test('mutants of the flag gate, the block edge, the owner shortcut, and the inspector row are caught', () => {
  const file = 'tests/climate-biome-1632.test.mjs';
  const cases = [
    { file: 'app/api/world/squares/route.ts', find: 'flagOn(env, CLIMATE_BIOME_FLAG)', replace: 'true', pattern: 'sqlite: climate flag off is byte-identical' },
    { file: 'app/api/world/squares/route.ts', find: 'flagOn(env, CLIMATE_BIOME_FLAG)', replace: 'false', pattern: 'sqlite: climate flag off is byte-identical' },
    { file: 'app/api/world/squares/route.ts', find: 'const climate = climatePhrase(s.x, s.y);', replace: "const climate = s.owner === 'kindle' ? 'Volcanic savanna' : null;", pattern: 'sqlite: climate flag off is byte-identical' },
    { file: 'app/api/world/squares/route.ts', find: 'return climate ? { ...s, climate } : s;', replace: 'return { ...s, climate };', pattern: 'sqlite: climate flag off is byte-identical' },
    { file: 'app/api/world/squares/route.ts', find: 'const view = await foggedSquares(request, squares, env, db);', replace: 'const view = { squares, private: false };', pattern: 'sqlite: climate flag off is byte-identical' },
    { file: 'lib/map-zones.ts', find: 'cheb({ x, y }, n.capital) <= frontierRadius', replace: 'cheb({ x, y }, n.capital) <= heartlandRadius', pattern: 'each block nation has its' },
    { file: 'app/world-zones.tsx', find: "if (climateOn && square.climate) rows.push(['Climate / biome', square.climate]);", replace: "if (square.climate) rows.push(['Climate / biome', square.climate]);", pattern: 'climate row shows the payload phrase after Terrain' },
    { file: 'app/world-zones.tsx', find: "if (climateOn && square.climate) rows.push(['Climate / biome', square.climate]);", replace: "if (false && climateOn && square.climate) rows.push(['Climate / biome', square.climate]);", pattern: 'climate row shows the payload phrase after Terrain' },
  ];
  const tree = mutantTree();
  try {
    for (const c of cases) {
      const restore = tree.mutate(c.file, c.find, c.replace);
      try {
        const result = tree.run([file], c.pattern);
        assert.notEqual(result.status, 0, `mutant survived (${c.find}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
  } finally { tree.close(); }
});
