/** #1559 (docs §6.2 "Defense value"): GET /api/army/positions tells a marching or staged unit's viewer what ground the defender fights from at the
 *  unit's staging square, before the battle. Same fortification and terrain points resolveBattle applies. Flag HARIMU_BATTLE_TERRAIN_ENABLED (reused,
 *  preview true / production false), no migration, no GRAY number. SQLite + PGlite. Mutants run in a mutantTree() copy only (#1509). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';
import { mutantTree } from './helpers/mutant-tree.mjs';

const FLAG = 'HARIMU_BATTLE_TERRAIN_ENABLED', FOG = 'HARIMU_KORUND_MAP_FOG_ENABLED';
const ON = { HARIMU_ARMIES_ENABLED: 'true', HARIMU_WAR_ENABLED: 'true', HARIMU_ARMY_MAP_ENABLED: 'true', HARIMU_ARMY_SUPPLY_ENABLED: 'true', HARIMU_ARMY_BATTLES_ENABLED: 'true', HARIMU_ARMY_DRILLS_ENABLED: 'true' };
const boot = await localRuntime({ backend: 'sqlite' });
const B = await boot.importModule('lib/army-battle.ts'), M = await boot.importModule('lib/army-map.ts');
await boot.close();
const nations = ['kindle', 'korund', 'aurelle']; // the army units (lib/army-rules.ts) and the nations a war row allows
const war = (attacker, defender) => ({ id: `${attacker}-${defender}`, attacker_nation: attacker, defender_nation: defender, declared_at: 0, mobilization_ends_at: 0 });
/** The expectation, written from the battle constants rather than from the helper under test. */
const expected = (square, ground) => {
  const terrain = ground.get(`${square.x},${square.y}`) ?? null, terrainBonusPct = terrain ? B.BATTLE_TERRAIN_BONUS_PCT[terrain] ?? 0 : 0;
  return { x: square.x, y: square.y, terrain, terrainBonusPct, fortificationBonusPct: B.BATTLE_FORTIFICATION_BONUS_PCT, defenseBonusPct: B.BATTLE_FORTIFICATION_BONUS_PCT + terrainBonusPct };
};

test('staging defense rules: fortification plus terrain from the battle constants, unknown ground keeps the fortification, units with no march get nothing', () => {
  assert.equal(B.BATTLE_FORTIFICATION_BONUS_PCT, 25);
  for (const [terrain, pct] of Object.entries(B.BATTLE_TERRAIN_BONUS_PCT)) {
    const ground = new Map([['3,4', terrain]]);
    assert.deepEqual(B.stagingDefenseAt({ x: 3, y: 4 }, ground), { x: 3, y: 4, terrain, terrainBonusPct: pct, fortificationBonusPct: 25, defenseBonusPct: 25 + pct }, terrain);
  }
  assert.deepEqual(B.stagingDefenseAt({ x: 3, y: 4 }, new Map([['3,4', 'volcanic badland']])), { x: 3, y: 4, terrain: 'volcanic badland', terrainBonusPct: 0, fortificationBonusPct: 25, defenseBonusPct: 25 });
  assert.deepEqual(B.stagingDefenseAt({ x: 9, y: 9 }, new Map()), { x: 9, y: 9, terrain: null, terrainBonusPct: 0, fortificationBonusPct: 25, defenseBonusPct: 25 }, 'a square with no terrain entry');
  assert.equal(Math.max(...nations.flatMap(a => nations.filter(d => d !== a).map(d => B.withStagingDefense(M.armyPositions([war(a, d)], 10 ** 7), [war(a, d)], 10 ** 7).find(u => u.nationId === a).staging.defenseBonusPct))) <= 35, true, 'never above 25 + the best terrain, 35');
  const ground = M.terrainMap();
  for (const a of nations) for (const d of nations) {
    if (a === d) continue;
    const wars = [war(a, d)], march = M.unitMarch(a, wars, 1), units = M.armyPositions(wars, 10 ** 7);
    const out = B.withStagingDefense(units, wars, 10 ** 7);
    assert.deepEqual(out.find(u => u.nationId === a).staging, expected(B.stagingSquare(march), ground), `${a} -> ${d}`);
    for (const u of out.filter(x => x.nationId !== a)) assert.equal(Object.hasOwn(u, 'staging'), false, `${u.nationId} has no march`);
    const mobilizing = [{ ...wars[0], mobilization_ends_at: 5000 }];
    assert.equal(Object.hasOwn(B.withStagingDefense(M.armyPositions(mobilizing, 4999), mobilizing, 4999).find(u => u.nationId === a), 'staging'), false, 'still mobilizing: nothing projected');
  }
  const home = M.armyPositions([], 1);
  assert.deepEqual(B.withStagingDefense(home, [], 1), home, 'no wars: the units come back unchanged');
});

async function citizen(r, id, nation) {
  const at = new Date(r.now).toISOString();
  await r.db.prepare("INSERT INTO citizens (clerk_user_id,nation_id,display_name,capacity,influence,standing,created_at,updated_at) VALUES (?,?,?,18,0,'Good standing',?,?)").bind(id, nation, id, at, at).run();
}
async function addWar(r, attacker, defender, mobilizationEnds) {
  await r.db.prepare("INSERT INTO wars (id,request_id,pair_key,attacker_nation,defender_nation,casus_belli,declared_by,declared_at,mobilization_ends_at) VALUES (?,?,?,?,?,'','AI',?,?)")
    .bind(`w1559-${attacker}`, `r-1559-${attacker}`, `${attacker}:${defender}`, attacker, defender, mobilizationEnds - 172800, mobilizationEnds).run();
}
async function spy(r, fn) { const prepare = r.db.prepare.bind(r.db), seen = { sql: [] }; r.db.prepare = q => { seen.sql.push(q); return prepare(q); }; try { seen.result = await fn(); } finally { r.db.prepare = prepare; } return seen; }
const strip = body => ({ ...body, units: body.units.map(unit => Object.fromEntries(Object.entries(unit).filter(([k]) => k !== 'staging'))) });

for (const backend of ['sqlite', 'postgres']) {
  test(`${backend}: positions staging: flag off is byte-identical, flag on carries the defense value, home units get none, one read, no writes`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    for (const [k, v] of Object.entries(ON)) r.setFixtureEnv(k, v);
    const now = Math.floor(r.now / 1000), ground = M.terrainMap();
    // kindle is staged (its battle has started), aurelle is marching mid-route toward kindle, korund holds at home.
    await addWar(r, 'kindle', 'korund', now - M.marchArrivalAt(M.unitMarch('kindle', [war('kindle', 'korund')], 1)) - B.BATTLE_ROUND_SECONDS);
    await addWar(r, 'aurelle', 'kindle', now - 1500);
    const off = await r.call('army/positions', null), offFalse = (r.setFixtureEnv(FLAG, 'false'), await r.call('army/positions', null));
    assert.equal(JSON.stringify(offFalse.data), JSON.stringify(off.data), 'flag false is byte-identical to flag unset');
    r.setFixtureEnv(FLAG, 'true'); r.setFixtureEnv('HARIMU_ARMY_BATTLES_ENABLED', 'false');
    assert.equal(JSON.stringify((await r.call('army/positions', null)).data), JSON.stringify(off.data), 'the flag needs army battles: still byte-identical');
    r.setFixtureEnv('HARIMU_ARMY_BATTLES_ENABLED', 'true');
    for (const u of off.data.units) {
      assert.equal(Object.hasOwn(u, 'staging'), false, `${u.nationId}: flag off adds no staging key`);
      assert.deepEqual(Object.keys(u).sort(), ['name', 'nationId', 'status', 'supply', 'towardNationId', 'unitId', 'x', 'y'], 'today\'s keys');
    }
    const by0 = Object.fromEntries(off.data.units.map(u => [u.nationId, u]));
    assert.deepEqual([by0.kindle.status, by0.aurelle.status, by0.korund.status], ['staged', 'marching', 'home']);

    const read = await spy(r, () => r.call('army/positions', null)), on = read.result;
    assert.equal(on.status, 200); assert.equal(on.cache, 'private, no-store');
    assert.equal(read.sql.length, 1, 'still one read'); assert.deepEqual(read.sql.filter(q => /^\s*(INSERT|UPDATE|DELETE)/i.test(q)), [], 'GET never writes');
    assert.deepEqual(strip(on.data), off.data, 'flag on only adds the staging key');
    assert.deepEqual(Object.keys(on.data), Object.keys(off.data));
    const by = Object.fromEntries(on.data.units.map(u => [u.nationId, u]));
    assert.deepEqual(by.kindle.staging, expected(B.stagingSquare(M.unitMarch('kindle', [war('kindle', 'korund')], 1)), ground));
    assert.deepEqual(by.kindle.staging, { x: by.kindle.x, y: by.kindle.y, terrain: 'hills', terrainBonusPct: 10, fortificationBonusPct: 25, defenseBonusPct: 35 }, 'a staged unit stands on its staging square: hills, 25 + 10');
    assert.deepEqual(by.aurelle.staging, expected(B.stagingSquare(M.unitMarch('aurelle', [war('aurelle', 'kindle')], 1)), ground));
    assert.deepEqual(by.aurelle.staging, { x: 5, y: 5, terrain: 'volcanic badland', terrainBonusPct: 0, fortificationBonusPct: 25, defenseBonusPct: 25 }, 'a marching unit shows where it will stage, not where it is');
    assert.notDeepEqual([by.aurelle.x, by.aurelle.y], [by.aurelle.staging.x, by.aurelle.staging.y]);
    assert.equal(Object.hasOwn(by.korund, 'staging'), false, 'a unit at home gets no staging object');
    // The same points a started battle applies.
    const AB = await r.importModule('lib/army-battle.ts'), AM = await r.importModule('lib/army-map.ts');
    const battle = (await AB.readBattles(r.db, await AM.readActiveWars(r.db), now, null, { terrain: true })).find(b => b.attackerNationId === 'kindle');
    assert.equal(battle.terrain, by.kindle.staging.terrain);
    assert.equal(battle.terrainBonusPct, by.kindle.staging.terrainBonusPct);
    assert.equal(B.BATTLE_FORTIFICATION_BONUS_PCT + battle.terrainBonusPct, by.kindle.staging.defenseBonusPct);
    r.setFixtureEnv(FLAG, undefined);
    assert.equal(JSON.stringify((await r.call('army/positions', null)).data), JSON.stringify(off.data), 'flag unset again: byte-identical to before');
  });

  test(`${backend}: positions staging: Korund fog still filters units and hides a staging square the viewer cannot see`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    for (const [k, v] of Object.entries(ON)) r.setFixtureEnv(k, v);
    r.setFixtureEnv(FLAG, 'true');
    await citizen(r, 'k0', 'korund');
    const now = Math.floor(r.now / 1000);
    // kindle is staged next to the Korund capital (inside the fog window). korund has just set out from its capital toward Kindle, so the unit is
    // visible but its staging square, by the Kindle capital, is not.
    await addWar(r, 'kindle', 'korund', now - M.marchArrivalAt(M.unitMarch('kindle', [war('kindle', 'korund')], 1)) - 600);
    await addWar(r, 'korund', 'kindle', now - 1);
    await addWar(r, 'aurelle', 'kindle', now - 1500);
    const full = (await r.call('army/positions', 'k0')).data;
    r.setFixtureEnv(FOG, 'true');
    const fog = await r.call('army/positions', 'k0'), anon = await r.call('army/positions', null);
    assert.equal(fog.cache, 'private, no-store');
    assert.deepEqual(fog.data.units.map(u => u.nationId).sort(), ['korund', 'kindle'].sort(), 'the aurelle unit is fogged away');
    const by = Object.fromEntries(fog.data.units.map(u => [u.nationId, u])), fullBy = Object.fromEntries(full.units.map(u => [u.nationId, u]));
    assert.deepEqual(by.kindle.staging, fullBy.kindle.staging, 'a staging square inside the window is kept');
    assert.equal(by.korund.status, 'marching');
    assert.ok(fullBy.korund.staging, 'unfogged, the korund unit has a staging square');
    assert.equal(Object.hasOwn(by.korund, 'staging'), false, 'its staging square is outside the window: no key');
    assert.deepEqual(Object.keys(by.korund), Object.keys(strip({ units: [fullBy.korund] }).units[0]), 'the rest of the unit is untouched');
    assert.deepEqual(anon.data, full, 'a signed-out viewer is unchanged by the fog, as before');
  });
}

test('#1559 mutations: dropping fortification, a sign flip, the route origin, a flag bypass, a staging key on home units and an unfogged staging square all fail', () => {
  const file = 'tests/square-defense-1559.test.mjs';
  const cases = [
    { file: 'lib/army-battle.ts', find: 'defenseBonusPct: BATTLE_FORTIFICATION_BONUS_PCT + terrainBonusPct', replace: 'defenseBonusPct: terrainBonusPct', pattern: 'staging defense rules' },
    { file: 'lib/army-battle.ts', find: 'defenseBonusPct: BATTLE_FORTIFICATION_BONUS_PCT + terrainBonusPct', replace: 'defenseBonusPct: BATTLE_FORTIFICATION_BONUS_PCT - terrainBonusPct', pattern: 'staging defense rules' },
    { file: 'lib/army-battle.ts', find: 'stagingDefenseAt(stagingSquare(march), ground)', replace: 'stagingDefenseAt(march.home, ground)', pattern: 'sqlite: positions staging: flag off' },
    { file: 'app/api/army/positions/route.ts', find: 'battleTerrainEnabled(env) ? {', replace: 'true ? {', pattern: 'sqlite: positions staging: flag off' },
    { file: 'lib/army-battle.ts', find: 'return march ? { ...u, staging: stagingDefenseAt(stagingSquare(march), ground) } : u;', replace: 'return { ...u, staging: stagingDefenseAt(march ? stagingSquare(march) : u, ground) };', pattern: 'sqlite: positions staging: flag off' },
    { file: 'app/api/army/positions/route.ts', find: 'return staging && !visible.has(`${staging.x},${staging.y}`) ? rest : unit;', replace: 'return unit;', pattern: 'sqlite: positions staging: Korund fog' },
  ];
  const tree = mutantTree(); // #1509: mutants live only in a tmpdir copy, never in the shared tree that parallel test files read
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
