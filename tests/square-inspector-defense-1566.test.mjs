/** #1566 (docs §6.2 "Defense value"): the square inspector shows terrain plus fortification points from the same
 *  constants resolveBattle uses, via GET /api/world/squares. Reuses HARIMU_BATTLE_TERRAIN_ENABLED (needs army battles).
 *  Flat fortification 25 on every square (ARC). No new flag, no GRAY, no migration. SQLite + PGlite. Mutants run in a mutantTree() copy only (#1509). */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import * as labels from '../lib/map-zone-labels.ts';
import ts from 'typescript';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';

const FLAG = 'HARIMU_BATTLE_TERRAIN_ENABLED';
const ON = { HARIMU_ARMIES_ENABLED: 'true', HARIMU_WAR_ENABLED: 'true', HARIMU_ARMY_MAP_ENABLED: 'true', HARIMU_ARMY_SUPPLY_ENABLED: 'true', HARIMU_ARMY_BATTLES_ENABLED: 'true', HARIMU_ARMY_DRILLS_ENABLED: 'true' };
const boot = await localRuntime({ backend: 'sqlite' });
const B = await boot.importModule('lib/army-battle.ts'), M = await boot.importModule('lib/army-map.ts');
await boot.close();
const file = 'tests/square-inspector-defense-1566.test.mjs';
const keys = ['defenseBonusPct', 'fortificationBonusPct', 'terrainBonusPct'];
const expected = (square, ground) => {
  const terrain = ground.get(`${square.x},${square.y}`) ?? null, terrainBonusPct = terrain ? B.BATTLE_TERRAIN_BONUS_PCT[terrain] ?? 0 : 0;
  return { terrainBonusPct, fortificationBonusPct: B.BATTLE_FORTIFICATION_BONUS_PCT, defenseBonusPct: B.BATTLE_FORTIFICATION_BONUS_PCT + terrainBonusPct };
};
const defenseKeys = s => Object.fromEntries(keys.map(k => [k, s[k]]));

const require = createRequire(import.meta.url);
const src = readFileSync('app/world-zones.tsx', 'utf8');
assert.doesNotMatch(src, /from ['"]@\/lib\/army-battle['"]/, 'the client inspector must not import the server battle module');
const js = ts.transpileModule(src, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
const mod = { exports: {} };
new Function('exports', 'require', 'module', js)(mod.exports, name => {
  if (name === '@/lib/land-copy') return { zoneTooltips: {} };
  if (name === '@/lib/map-zone-labels') return labels;
  if (name === './world-zones.module.css') return { __esModule: true, default: new Proxy({}, { get: (_, k) => String(k) }) };
  if (name === '@/lib/map-zones') return {};
  if (name === '@/lib/map-ownership') return require('../lib/map-ownership.ts');
  if (name === './report-button') return { ReportButton: () => null };
  return require(name);
}, mod);
const { squareInspection, defenseValueLine } = mod.exports;
const baseSquare = { x: 0, y: 0, zone: 'heartland', owner: 'kindle', terrain: 'plains', resource: null, feature: null };

test('inspector line is pinned to the battle constants: hills show terrain plus fortification, plains and unknown ground show fortification only', () => {
  assert.equal(B.BATTLE_FORTIFICATION_BONUS_PCT, 25);
  assert.equal(B.BATTLE_TERRAIN_BONUS_PCT.hills, 10);
  assert.equal(B.BATTLE_TERRAIN_BONUS_PCT.plains, 0);
  const fort = B.BATTLE_FORTIFICATION_BONUS_PCT, hills = B.BATTLE_TERRAIN_BONUS_PCT.hills;
  assert.equal(defenseValueLine({ terrainBonusPct: hills, fortificationBonusPct: fort }), `Terrain +${hills}%, fortification +${fort}% (defender's capital)`);
  assert.equal(defenseValueLine({ terrainBonusPct: 0, fortificationBonusPct: fort }), `Fortification +${fort}% (defender's capital)`);
  const none = squareInspection(baseSquare);
  assert.deepEqual(none.map(([k]) => k), ['Zone', 'Owner', 'Terrain', 'Resource', 'Acquisition']);
  assert.equal(none.some(([k]) => k === 'Defense value'), false);
  const hillsRow = squareInspection({ ...baseSquare, terrain: 'hills', terrainBonusPct: hills, fortificationBonusPct: fort, defenseBonusPct: fort + hills });
  assert.deepEqual(hillsRow.at(-1), ['Defense value', defenseValueLine({ terrainBonusPct: hills, fortificationBonusPct: fort })]);
  const plainsRow = squareInspection({ ...baseSquare, terrainBonusPct: 0, fortificationBonusPct: fort, defenseBonusPct: fort });
  assert.deepEqual(plainsRow.at(-1), ['Defense value', defenseValueLine({ terrainBonusPct: 0, fortificationBonusPct: fort })]);
  assert.deepEqual(B.stagingDefenseAt({ x: 3, y: 4 }, new Map([['3,4', 'volcanic badland']])).terrainBonusPct, 0, 'unknown terrain adds 0');
});

for (const backend of ['sqlite', 'postgres']) {
  test(`${backend}: GET /api/world/squares flag off is byte-identical; flag on attaches the battle defense points on every square`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    for (const [k, v] of Object.entries(ON)) r.setFixtureEnv(k, v);
    const off = await r.call('world/squares');
    const offFalse = (r.setFixtureEnv(FLAG, 'false'), await r.call('world/squares'));
    assert.equal(off.status, 200);
    assert.equal(JSON.stringify(offFalse.data), JSON.stringify(off.data), 'flag false is byte-identical to flag unset');
    r.setFixtureEnv(FLAG, 'true'); r.setFixtureEnv('HARIMU_ARMY_BATTLES_ENABLED', 'false');
    assert.equal(JSON.stringify((await r.call('world/squares')).data), JSON.stringify(off.data), 'the flag needs army battles: still byte-identical');
    r.setFixtureEnv('HARIMU_ARMY_BATTLES_ENABLED', 'true');
    for (const s of off.data.squares) for (const k of keys) assert.equal(Object.hasOwn(s, k), false, `${s.x},${s.y} flag off adds no ${k}`);

    const on = await r.call('world/squares');
    assert.equal(on.status, 200);
    const { squares: onSquares, ...onRest } = on.data, { squares: offSquares, ...offRest } = off.data;
    assert.deepEqual(onRest, offRest, 'flag on only adds defense keys on squares');
    assert.equal(onSquares.length, offSquares.length);
    const ground = M.terrainMap();
    let sawHills = false, sawPlains = false;
    for (let i = 0; i < onSquares.length; i++) {
      const rest = { ...onSquares[i] }; for (const k of keys) delete rest[k];
      assert.deepEqual(rest, offSquares[i], `${onSquares[i].x},${onSquares[i].y} other keys unchanged`);
      const want = expected(onSquares[i], ground);
      assert.deepEqual(defenseKeys(onSquares[i]), want, `${onSquares[i].x},${onSquares[i].y} ${onSquares[i].terrain}`);
      assert.equal(onSquares[i].fortificationBonusPct, B.BATTLE_FORTIFICATION_BONUS_PCT, 'flat 25 on every square');
      assert.equal(onSquares[i].defenseBonusPct, B.BATTLE_FORTIFICATION_BONUS_PCT + onSquares[i].terrainBonusPct);
      if (onSquares[i].terrain === 'hills') {
        sawHills = true;
        assert.equal(onSquares[i].terrainBonusPct, B.BATTLE_TERRAIN_BONUS_PCT.hills);
        assert.equal(defenseValueLine(onSquares[i]), `Terrain +${B.BATTLE_TERRAIN_BONUS_PCT.hills}%, fortification +${B.BATTLE_FORTIFICATION_BONUS_PCT}% (defender's capital)`);
      }
      if (onSquares[i].terrain === 'plains') {
        sawPlains = true;
        assert.equal(onSquares[i].terrainBonusPct, 0);
        assert.equal(defenseValueLine(onSquares[i]), `Fortification +${B.BATTLE_FORTIFICATION_BONUS_PCT}% (defender's capital)`);
      }
    }
    assert.equal(sawHills && sawPlains, true, 'the seed map has both hills and plains');
  });
}

test('mutants of the flag gate, the total, and the inspector row are caught', () => {
  const cases = [
    {
      file: 'app/api/world/squares/route.ts',
      find: 'const payload = battleTerrainEnabled(env)',
      replace: 'const payload = false && battleTerrainEnabled(env)',
      pattern: 'sqlite: GET /api/world/squares flag off is byte-identical; flag on attaches the battle defense points on every square',
    },
    {
      file: 'app/api/world/squares/route.ts',
      find: 'const payload = battleTerrainEnabled(env)',
      replace: 'const payload = true || battleTerrainEnabled(env)',
      pattern: 'sqlite: GET /api/world/squares flag off is byte-identical; flag on attaches the battle defense points on every square',
    },
    {
      file: 'app/api/world/squares/route.ts',
      find: 'defenseBonusPct: d.defenseBonusPct',
      replace: 'defenseBonusPct: d.terrainBonusPct',
      pattern: 'sqlite: GET /api/world/squares flag off is byte-identical; flag on attaches the battle defense points on every square',
    },
    {
      file: 'app/world-zones.tsx',
      find: "rows.push(['Defense value', defenseValueLine({ terrainBonusPct: square.terrainBonusPct, fortificationBonusPct: square.fortificationBonusPct })]);",
      replace: "/* rows.push(['Defense value', defenseValueLine({ terrainBonusPct: square.terrainBonusPct, fortificationBonusPct: square.fortificationBonusPct })]); */",
      pattern: 'inspector line is pinned to the battle constants: hills show terrain plus fortification, plains and unknown ground show fortification only',
    },
  ];
  const tree = mutantTree();
  try {
    for (const c of cases) {
      const restore = tree.mutate(c.file, c.find, c.replace);
      try {
        const result = tree.run([file], c.pattern);
        assert.notEqual(result.status, 0, `mutant survived (${c.find} -> ${c.replace}):\n${result.stdout}\n${result.stderr}`);
      } finally { restore(); }
    }
  } finally { tree.close(); }
});
