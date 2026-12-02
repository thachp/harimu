/** #1541: an attacker-won field battle moves one defender frontier square through transferBattleSquares (docs §15.3).
 *  Flag HARIMU_BATTLE_FRONTIER_CAPTURE_ENABLED, GRAY 108 label, dense index 107 after HARIMU_CITY_EXPEDITION_TRAVEL_ENABLED. Needs army battles. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { FLAG_PACKS, flagOn } from '../lib/flag-pack.mjs';
import { localRuntime } from './helpers/local-runtime.mjs';

const boot = await localRuntime({ backend: 'sqlite' });
const cap = await boot.importModule('lib/war-loss-cap.ts');
const battles = await boot.importModule('lib/army-battle.ts');
await boot.close();
const { battleCaptureRequestId, BATTLE_FRONTIER_SQUARES_PER_WIN, selectBattleCaptureSquares } = cap;

const FLAG = 'HARIMU_BATTLE_FRONTIER_CAPTURE_ENABLED';
const ON = { HARIMU_ARMIES_ENABLED: 'true', HARIMU_WAR_ENABLED: 'true', HARIMU_ARMY_MAP_ENABLED: 'true', HARIMU_ARMY_SUPPLY_ENABLED: 'true', HARIMU_ARMY_BATTLES_ENABLED: 'true', HARIMU_ARMY_DRILLS_ENABLED: 'true' };
const strip = text => JSON.parse(text.replace(/^\s*\/\/.*$/gm, ''));
const sq = (x, y, extra = {}) => ({ x, y, zone: 'frontier', owner: 'korund', feature: null, purchased: false, ...extra });

test('flag is GRAY 108 at index 107, preview on, production off, and capture needs army battles', () => {
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_AI_TREATY_EMBARGO_ENABLED'), 104);
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_BORDER_INCIDENTS_ENABLED'), 105);
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_CITY_EXPEDITION_TRAVEL_ENABLED'), 106);
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf(FLAG), 107);
  const preview = strip(readFileSync('wrangler.jsonc', 'utf8')), prod = strip(readFileSync('wrangler.prod.jsonc', 'utf8'));
  assert.equal(preview.vars[FLAG], undefined);
  assert.equal(prod.vars[FLAG], undefined);
  assert.equal(preview.vars.HARIMU_GRAY_PACK[FLAG], 'true');
  assert.equal(prod.vars.HARIMU_GRAY_PACK[FLAG], 'false');
  assert.equal(Object.keys(preview.vars.HARIMU_GRAY_PACK).indexOf(FLAG), 107);
  assert.equal(Object.keys(prod.vars.HARIMU_GRAY_PACK).indexOf(FLAG), 107);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: preview.vars.HARIMU_GRAY_PACK }, FLAG), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: prod.vars.HARIMU_GRAY_PACK }, FLAG), false);
  assert.equal(flagOn({ HARIMU_GRAY_PACK: preview.vars.HARIMU_GRAY_PACK, [FLAG]: 'false' }, FLAG), false);
  assert.match(readFileSync('tests/wrangler-prod-501b.test.mjs', 'utf8'), /'HARIMU_BATTLE_FRONTIER_CAPTURE_ENABLED'/);
  assert.doesNotMatch(readFileSync('worker/entry.ts', 'utf8'), /HARIMU_BATTLE_FRONTIER_CAPTURE_ENABLED/);
  assert.match(readFileSync('app/api/world/route.ts', 'utf8'), /battleFrontierCapture: battleFrontierCaptureEnabled\(env as unknown as \{ HARIMU_BATTLE_FRONTIER_CAPTURE_ENABLED\?: string; HARIMU_GRAY_PACK\?: unknown \}\)/);
  assert.match(readFileSync('lib/world-simulation.ts', 'utf8'), /options\.battleFrontierCapture === true/);
  assert.match(readFileSync('lib/war-loss-cap.ts', 'utf8'), /\[ASSUMPTION\][^\n]*One defender frontier square per attacker-won battle/);
  assert.equal(BATTLE_FRONTIER_SQUARES_PER_WIN, 1);
  const supply = { HARIMU_ARMY_SUPPLY_ENABLED: 'true', HARIMU_ARMY_BATTLES_ENABLED: 'true', HARIMU_ARMIES_ENABLED: 'true', HARIMU_WAR_ENABLED: 'true', HARIMU_ARMY_MAP_ENABLED: 'true' };
  assert.equal(battles.battleFrontierCaptureEnabled({ ...supply, [FLAG]: 'true' }), true);
  assert.equal(battles.battleFrontierCaptureEnabled(supply), false, 'unset means off');
  assert.equal(battles.battleFrontierCaptureEnabled({ ...supply, HARIMU_ARMY_BATTLES_ENABLED: 'false', [FLAG]: 'true' }), false, 'needs army battles');
});

test('pure helper: purchased, centres, claim block, non-frontier, heartland, and orderCaptureSquares', () => {
  const keys = new Set(['5,6', '7,4']), city = [{ x: 8, y: 4 }];
  const take = rows => selectBattleCaptureSquares(rows, 'korund', keys, city);
  assert.deepEqual(take([sq(5, 7), sq(0, 0)]), [{ x: 5, y: 7 }], 'a bordering square beats a lower y');
  assert.deepEqual(take([sq(8, 3), sq(5, 7), sq(0, 0)]), [{ x: 5, y: 7 }], 'the claim-block square is skipped even though it borders and has a lower y');
  assert.deepEqual(take([sq(4, 7, { purchased: true }), sq(5, 7)]), [{ x: 5, y: 7 }], 'a purchased square is skipped');
  assert.deepEqual(take([sq(8, 4, { feature: 'city' }), sq(5, 7)]), [{ x: 5, y: 7 }], 'a city centre is skipped');
  assert.deepEqual(take([sq(2, 4, { feature: 'capital' }), sq(5, 7)]), [{ x: 5, y: 7 }], 'a capital centre is skipped');
  assert.deepEqual(take([sq(15, 7, { feature: 'border outpost' }), sq(5, 7)]), [{ x: 5, y: 7 }], 'an outpost centre is skipped');
  assert.deepEqual(take([sq(7, 4, { zone: 'heartland' }), sq(5, 7)]), [{ x: 5, y: 7 }], 'heartland is skipped');
  assert.deepEqual(take([sq(5, 1, { zone: 'wildlands' }), sq(5, 7)]), [{ x: 5, y: 7 }], 'a non-frontier square is skipped');
  assert.deepEqual(take([sq(5, 7, { owner: 'kindle' })]), [], 'another nation is not a candidate');
  assert.deepEqual(take([sq(8, 5)]), [], 'a claim-block square alone is no candidate');
  assert.equal(selectBattleCaptureSquares([sq(8, 3), sq(5, 7), sq(4, 7)], 'korund', keys, []).length, 1, 'one square per win');
  const id = battleCaptureRequestId('w1541:kindle-home-guard:1700000000');
  assert.equal(id, battleCaptureRequestId('w1541:kindle-home-guard:1700000000'));
  assert.ok(id.length >= 8 && id.length <= 64, id);
  assert.notEqual(battleCaptureRequestId('other-key'), id);
});

for (const backend of ['sqlite', 'postgres']) {
  test(`#1541 frontier capture (${backend})`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    await r.call('citizen', 'alice');
    for (const [k, v] of Object.entries(ON)) r.setFixtureEnv(k, v);
    assert.equal((await r.call('army', 'alice', { action: 'join', unitId: 'kindle-home-guard', requestId: `b1541-join-${backend}` })).status, 200);
    const now = Math.floor(r.now / 1000), mob = now - 30 * 86400, D = 86400;
    await r.db.prepare("INSERT INTO wars (id,request_id,pair_key,attacker_nation,defender_nation,casus_belli,declared_by,declared_at,mobilization_ends_at) VALUES ('w1541',?,?, 'kindle','korund','','AI',?,?)").bind(`r-1541-${backend}`, `kindle:korund:${backend}`, mob - 172800, mob).run();
    const AB = await r.importModule('lib/army-battle.ts'), sim = await r.importModule('lib/world-simulation.ts'), peace = await r.importModule('lib/war-peace-revert.ts');
    const run = (sql, ...b) => r.db.prepare(sql).bind(...b).run(), one = (sql, ...b) => r.db.prepare(sql).bind(...b).first();
    const owner = async (x, y) => (await one('SELECT owner FROM world_squares WHERE x=? AND y=?', x, y)).owner;
    const n = async sql => Number((await one(sql)).n);
    const touched = [[5, 7], [4, 7], [8, 4], [8, 5], [2, 4], [7, 4], [5, 1], [0, 0], [6, 7], [15, 7], [22, 12], [22, 13]];
    const base = new Map();
    for (const [x, y] of touched) base.set(`${x},${y}`, { ...(await one('SELECT owner,zone,feature FROM world_squares WHERE x=? AND y=?', x, y)) });
    const set = (x, y, who, zone, feature) => run('UPDATE world_squares SET owner=?, zone=?, feature=? WHERE x=? AND y=?', who, zone, feature, x, y);
    const fresh = async () => {
      await run('DELETE FROM army_wounds'); await run('DELETE FROM army_battles');
      await run('DELETE FROM war_frontier_transfers'); await run('DELETE FROM war_capture_refusals');
      await run('DELETE FROM world_cities'); await run('DELETE FROM world_square_purchases'); await run('DELETE FROM war_peace_reverts');
      for (const [x, y] of touched) { const s = base.get(`${x},${y}`); await set(x, y, s.owner, s.zone, s.feature); }
    };
    const tick = capture => AB.recordFinishedBattles(r.db, now, false, false, capture);
    const battle = async () => one('SELECT battle_key, status FROM army_battles');
    const xfer = async () => n('SELECT COUNT(*) AS n FROM war_frontier_transfers');
    const refusals = async reason => (await r.db.prepare('SELECT reason FROM war_capture_refusals WHERE battle_key=(SELECT battle_key FROM army_battles)').all()).results.map(row => row.reason).filter(row => !reason || row === reason);

    await t.test('flag off stores the battle and writes no transfer, refusal, or square', async () => {
      await fresh(); await set(5, 7, 'korund', 'frontier', null);
      const prepare = r.db.prepare.bind(r.db), sql = [];
      r.db.prepare = q => { sql.push(q); return prepare(q); };
      try { await tick(false); } finally { r.db.prepare = prepare; }
      assert.equal(sql.some(q => /war_frontier_transfers|war_capture_refusals|UPDATE\s+world_squares/i.test(q)), false);
      assert.equal((await battle()).status, 'attacker_won');
      assert.equal(await owner(5, 7), 'korund');
      await run('DELETE FROM army_battles');
      await sim.advanceWorld(r.db, now, { armyBattles: true });
      assert.equal(await owner(5, 7), 'korund');
      assert.equal(await xfer(), 0);
      assert.equal((await refusals()).length, 0);
    });

    await t.test('flag on moves one frontier square per attacker win', async () => {
      await fresh(); await set(5, 7, 'korund', 'frontier', null);
      await sim.advanceWorld(r.db, now, { armyBattles: true, battleFrontierCapture: true });
      const row = await battle();
      assert.equal(row.status, 'attacker_won');
      assert.equal(await owner(5, 7), 'kindle');
      assert.equal(await xfer(), 1);
      const moved = await one('SELECT battle_key, war_id, from_nation, to_nation FROM war_frontier_transfers');
      assert.equal(moved.battle_key, row.battle_key);
      assert.equal(moved.war_id, 'w1541');
      assert.deepEqual([moved.from_nation, moved.to_nation], ['korund', 'kindle']);
    });

    await t.test('a defender win moves nothing', async () => {
      const mem = await one("SELECT clerk_user_id, unit_id, stance, joined_at, request_id FROM army_members WHERE unit_id='kindle-home-guard'");
      await run('DELETE FROM army_members WHERE unit_id=?', 'kindle-home-guard');
      try {
        await fresh(); await set(5, 7, 'korund', 'frontier', null);
        await tick(true);
        assert.equal((await battle()).status, 'defender_won');
        assert.equal(await owner(5, 7), 'korund');
        assert.equal(await xfer(), 0);
      } finally {
        await run('INSERT INTO army_members (clerk_user_id, unit_id, stance, joined_at, request_id) VALUES (?,?,?,?,?)', mem.clerk_user_id, mem.unit_id, mem.stance, Number(mem.joined_at), mem.request_id);
      }
    });

    await t.test('purchased, city centre, claim block, non-frontier, heartland, capital, and outpost stay', async () => {
      await fresh();
      await set(5, 7, 'korund', 'frontier', null);
      await set(4, 7, 'korund', 'frontier', null);
      await set(8, 4, 'korund', 'frontier', 'city');
      await set(8, 5, 'korund', 'frontier', null);
      await set(2, 4, 'korund', 'frontier', 'capital');
      await set(7, 4, 'korund', 'heartland', null);
      await set(5, 1, 'korund', 'wildlands', null);
      await run("INSERT INTO world_square_purchases (request_id,clerk_user_id,nation_id,x,y,price_minor,purchased_at) VALUES ('buy-1541','alice','korund',4,7,2500,1)");
      await run("INSERT INTO world_cities (id,nation_id,name,tier,center_x,center_y,authority,founded_by,request_id,founded_at) VALUES ('c1541','korund','Oldtown',1,8,4,'korund-chairman-order','alice','rq-c1541',?)", now - 11 * D);
      const outpost = await owner(15, 7);
      await tick(true);
      assert.equal(await owner(5, 7), 'kindle', 'the eligible square moves');
      assert.equal(await owner(4, 7), 'korund', 'purchased');
      assert.equal(await owner(8, 4), 'korund', 'city centre');
      assert.equal(await owner(8, 5), 'korund', 'claim block');
      assert.equal(await owner(5, 1), 'korund', 'non-frontier');
      assert.equal(await owner(7, 4), 'korund', 'heartland');
      assert.equal(await owner(2, 4), 'korund', 'capital');
      assert.equal(await owner(15, 7), outpost, 'outpost');
      assert.equal(await xfer(), 1);
      assert.deepEqual(await refusals(), []);
    });

    await t.test('ordering takes the bordering square before a lower y', async () => {
      await fresh();
      await set(8, 4, 'korund', 'frontier', null);
      await set(0, 0, 'korund', 'frontier', null);
      await tick(true);
      assert.equal(await owner(8, 4), 'kindle');
      assert.equal(await owner(0, 0), 'korund');
      assert.equal(await xfer(), 1);
    });

    await t.test('replaying the tick for the same battle_key moves nothing more', async () => {
      await fresh();
      await set(8, 4, 'korund', 'frontier', null);
      await set(5, 7, 'korund', 'frontier', null);
      await tick(true);
      assert.equal(await owner(8, 4), 'kindle');
      assert.equal(await owner(5, 7), 'korund');
      await tick(true);
      assert.equal(await xfer(), 1);
      await run('DELETE FROM army_wounds'); await run('DELETE FROM army_battles');
      await tick(true);
      assert.equal(await owner(5, 7), 'korund', 'a second store of the same battle_key does not take the next square');
      assert.equal(await xfer(), 1);
    });

    await t.test('weekly cap logs weekly_cap and leaves the square', async () => {
      await fresh();
      await set(6, 7, 'kindle', 'frontier', null);
      await set(5, 7, 'korund', 'frontier', null);
      await run("INSERT INTO war_frontier_transfers (id,war_id,battle_key,request_id,x,y,from_nation,to_nation,transferred_at) VALUES ('wft-prior','w1541','prior-1541','req-prior-1541',6,7,'korund','kindle',?)", now);
      await tick(true);
      assert.equal((await battle()).status, 'attacker_won');
      assert.equal(await owner(5, 7), 'korund');
      assert.deepEqual(await refusals('weekly_cap'), ['weekly_cap']);
      assert.equal(await n("SELECT COUNT(*) AS n FROM war_frontier_transfers WHERE battle_key<>'prior-1541'"), 0);
    });

    await t.test('foundation truce logs foundation_truce and leaves the square', async () => {
      await fresh();
      await set(22, 12, 'korund', 'frontier', 'city');
      await set(22, 13, 'korund', 'frontier', null);
      await run("INSERT INTO world_cities (id,nation_id,name,tier,center_x,center_y,authority,founded_by,request_id,founded_at) VALUES ('c1541t','korund','Newtown',1,22,12,'korund-chairman-order','alice','rq-c1541t',?)", now - 3 * D);
      await tick(true);
      assert.equal((await battle()).status, 'attacker_won');
      assert.equal(await owner(22, 13), 'korund');
      assert.equal(await owner(22, 12), 'korund');
      assert.equal(await xfer(), 0);
      assert.deepEqual(await refusals('foundation_truce'), ['foundation_truce']);
    });

    await t.test('no candidate stores the battle and moves nothing', async () => {
      await fresh();
      await set(5, 7, 'korund', 'frontier', null);
      await run("INSERT INTO world_square_purchases (request_id,clerk_user_id,nation_id,x,y,price_minor,purchased_at) VALUES ('buy-none','alice','korund',5,7,2500,1)");
      const outpost = await owner(15, 7);
      await tick(true);
      assert.equal((await battle()).status, 'attacker_won');
      assert.equal(await owner(5, 7), 'korund');
      assert.equal(await owner(15, 7), outpost, 'the outpost centre is not a candidate');
      assert.equal(await xfer(), 0);
      assert.equal((await refusals()).length, 0);
    });

    await t.test('peace revert reads the transfer and returns the square', async () => {
      await fresh();
      await set(5, 7, 'korund', 'frontier', null);
      await tick(true);
      assert.equal(await owner(5, 7), 'kindle');
      await run("INSERT INTO war_peace_reverts (war_id,status,squares,reverted_at) VALUES ('w1541','pending',NULL,?)", now);
      const reverted = await peace.revertPeaceCaptures(r.db, 'w1541', now);
      assert.equal(reverted.squares, 1);
      assert.equal(await owner(5, 7), 'korund');
    });

    await t.test('an overlapping tick with room under the cap still moves one square', async () => {
      await fresh();
      const centres = (await r.db.prepare("SELECT x,y FROM world_squares WHERE feature IN ('city','capital')").all()).results;
      const clear = (s, c) => Math.max(Math.abs(Number(s.x) - Number(c.x)), Math.abs(Number(s.y) - Number(c.y))) > 2;
      const pool = (await r.db.prepare("SELECT x,y FROM world_squares WHERE feature IS NULL OR feature NOT IN ('capital','city','border outpost')").all()).results
        .filter(s => centres.every(c => clear(s, c))).slice(0, 22);
      assert.ok(pool.length >= 20, `need 20 frontier squares, got ${pool.length}`);
      for (const s of pool) await set(Number(s.x), Number(s.y), 'korund', 'frontier', null);
      await tick(true);
      const row = await battle();
      const forKey = async () => Number((await one('SELECT COUNT(*) AS n FROM war_frontier_transfers WHERE battle_key=?', row.battle_key)).n);
      const moved = async () => (await Promise.all(pool.map(s => owner(Number(s.x), Number(s.y))))).filter(who => who === 'kindle').length;
      assert.equal(row.status, 'attacker_won');
      assert.equal(await forKey(), 1);
      assert.equal(await moved(), 1);
      const prepare = r.db.prepare.bind(r.db);
      r.db.prepare = sql => {
        const st = prepare(sql);
        if (!String(sql).includes('UNION ALL SELECT 1 FROM war_capture_refusals')) return st;
        const wrap = s => new Proxy(s, { get(target, key) {
          if (key === 'bind') return (...a) => wrap(target.bind(...a));
          if (key === 'first') return async () => null;
          const value = target[key]; return typeof value === 'function' ? value.bind(target) : value;
        } });
        return wrap(st);
      };
      try {
        const again = await cap.captureFrontierForBattle(r.db, { warId: 'w1541', battleKey: row.battle_key, attacker: 'kindle', defender: 'korund', now });
        assert.equal(again.reason, 'already');
      } finally { r.db.prepare = prepare; }
      assert.equal(await forKey(), 1, 'the gate insert refuses a second square for the same battle_key');
      assert.equal(await moved(), 1);
      assert.deepEqual(await refusals(), []);
    });
  });
}
