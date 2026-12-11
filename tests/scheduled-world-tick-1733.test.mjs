/** #1733 (ARC ruling): the world clock advances on the existing 15-minute cron behind HARIMU_SCHEDULED_WORLD_TICK_ENABLED
 *  (GRAY 132, dense index 131). Flag off is the old request-driven tick. SQLite and PGlite. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { FLAG_PACKS, flagOn, grayPackOf } from '../lib/flag-pack.mjs';
import { cronJobsOn } from '../lib/cron-gates.ts';
import { localRuntime } from './helpers/local-runtime.mjs';

const FLAG = 'HARIMU_SCHEDULED_WORLD_TICK_ENABLED';
const read = file => readFileSync(file, 'utf8');
const strip = text => JSON.parse(text.replace(/^\s*\/\/.*$/gm, ''));
const writePattern = /^\s*(INSERT|UPDATE|DELETE|REPLACE)\b/i;
const maxTick = async r => Number((await r.db.prepare('SELECT COALESCE(MAX(tick),0) AS t FROM world_ticks').first()).t);

function spy(r) {
  const reads = [], writes = [], prepare = r.db.prepare.bind(r.db), batch = r.db.batch.bind(r.db);
  r.db.prepare = sql => { (writePattern.test(sql) ? writes : reads).push(sql.replace(/\s+/g, ' ').trim()); return prepare(sql); };
  r.db.batch = statements => { writes.push('batch'); return batch(statements); };
  return { reads, writes, restore() { r.db.prepare = prepare; r.db.batch = batch; } };
}

const battleEnv = {
  HARIMU_WAR_ENABLED: 'true', HARIMU_ARMIES_ENABLED: 'true', HARIMU_ARMY_MAP_ENABLED: 'true', HARIMU_ARMY_SUPPLY_ENABLED: 'true',
  HARIMU_ARMY_BATTLES_ENABLED: 'true', HARIMU_BATTLE_TERRAIN_ENABLED: 'true', HARIMU_BATTLE_FRONTIER_CAPTURE_ENABLED: 'true', HARIMU_WINTER_MARCH_ENABLED: 'true',
  HARIMU_RELIGIOUS_HARMONY_ENABLED: 'true', HARIMU_DORMANCY_ENABLED: 'true', HARIMU_FAITH_ENABLED: 'true',
  HARIMU_WAR_WEARINESS_ENABLED: 'true', HARIMU_WAR_WEARINESS_LOSSES_ENABLED: 'true',
};

function scheduledBody(source) {
  const key = source.indexOf('async scheduled(');
  assert.ok(key >= 0, 'scheduled handler');
  const open = source.indexOf('{', key);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}') { depth--; if (depth === 0) return source.slice(open + 1, i); }
  }
  throw new Error('scheduled body not closed');
}

async function loadScheduled(source) {
  const wrapped = `export async function run(controller, ctx, env, getDatabase, cronJobsOn, runCabinetCron, runDiplomacyCron, runCrownCron, flagOn, runTownHallCron, runDebateCron, runSparkCron, runLedgerReconciliationCron, runRallyCron, runRallySpeechCron, runTesseraRewardCron, readVerification, runCityTierGrowth, runWorldTickCron, console) {\n${scheduledBody(source)}\n}\n`;
  const js = ts.transpileModule(wrapped, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  const dir = await mkdtemp(join(tmpdir(), 'world-tick-scheduled-'));
  const file = join(dir, 'scheduled.mjs');
  await writeFile(file, js);
  return import(pathToFileURL(file).href);
}

test('source: GRAY 132 at index 131, one existing cron, flag-off routes keep advanceWorld, flag-on reads, cron gate logs error.name', async () => {
  assert.equal(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf(FLAG), 131);
  assert.ok(FLAG_PACKS.HARIMU_GRAY_PACK.indexOf(FLAG) > FLAG_PACKS.HARIMU_GRAY_PACK.indexOf('HARIMU_WORLD_SNAPSHOT_ENABLED'));
  const preview = strip(read('wrangler.jsonc')), prod = strip(read('wrangler.prod.jsonc'));
  assert.deepEqual(preview.triggers.crons, ['*/15 * * * *']);
  assert.deepEqual(prod.triggers.crons, ['*/15 * * * *']);
  assert.equal(read('worker/entry.ts').indexOf('*/15'), -1, 'no new cron expression on the worker');
  assert.equal(read('scripts/production-config.mjs').indexOf(FLAG), -1, 'production config script is untouched');
  assert.equal(grayPackOf(preview.vars)[FLAG], 'true');
  assert.equal(grayPackOf(prod.vars)[FLAG], 'false');
  assert.equal(Object.keys(grayPackOf(preview.vars)).indexOf(FLAG), 131);
  assert.equal(flagOn({ HARIMU_GRAY_PACK_2: preview.vars.HARIMU_GRAY_PACK_2 }, FLAG), true);
  assert.equal(flagOn({ HARIMU_GRAY_PACK_2: prod.vars.HARIMU_GRAY_PACK_2 }, FLAG), false);
  assert.equal(flagOn({ HARIMU_GRAY_PACK_2: preview.vars.HARIMU_GRAY_PACK_2, [FLAG]: 'false' }, FLAG), false, 'a direct string wins');

  const entry = read('worker/entry.ts'), scheduled = entry.slice(entry.indexOf('async scheduled('));
  assert.ok(scheduled.indexOf('if (on.worldTick) ctx.waitUntil((async () => runWorldTickCron(await getDatabase(), Math.floor(controller.scheduledTime / 1000), env))()') >= 0);
  assert.ok(scheduled.indexOf("console.warn('[cron] World tick failed', error instanceof Error ? error.name : 'unknown')") >= 0);
  const cron = read('lib/world-tick-cron.ts');
  assert.ok(cron.indexOf('export function worldGetTickOptions(env: unknown)') >= 0);
  assert.ok(cron.indexOf('return worldGetTickOptions(env)') >= 0);
  assert.equal(cron.indexOf('npcSupply: true'), -1, 'the cron does not force NPC supply while the order book is closed');
  assert.ok(cron.indexOf('advanceWorld(db, now, worldTickCronOptions(env))') >= 0);
  const world = read('app/api/world/route.ts');
  assert.ok(world.indexOf("import { worldGetTickOptions } from '@/lib/world-tick-cron'") >= 0);
  assert.equal(world.indexOf('export function worldGetTickOptions'), -1);
  assert.ok(world.indexOf("flagOn(env, 'HARIMU_SCHEDULED_WORLD_TICK_ENABLED')") >= 0);
  assert.ok(world.indexOf('readWorldSimulation(database, undefined, { war: tickOptions.war, warWeariness: tickOptions.warWeariness, warWearinessLosses: tickOptions.warWearinessLosses, diplomacy: tickOptions.diplomacy, napReputationGate: tickOptions.napReputationGate, embargo: tickOptions.embargo, reserve: tickOptions.reserve, reserveConfidence: tickOptions.reserveConfidence, atlasEnv: tickOptions.atlasEnv })') >= 0);
  assert.ok(world.indexOf(': await advanceWorld(database, undefined, tickOptions)') >= 0);
  assert.ok(world.indexOf("'Cache-Control': 'private, no-store'") >= 0);
  assert.equal(world.indexOf('request-driven durable simulation'), -1, 'the mode string stays in the simulation, not a new literal');
  const market = read('app/api/market/orders/route.ts');
  assert.ok(market.indexOf("if (!flagOn(env, 'HARIMU_SCHEDULED_WORLD_TICK_ENABLED')) await advanceWorld(") >= 0);
  assert.ok(market.indexOf('npcSupply: true') > market.indexOf(FLAG));
  const asks = market.indexOf('await postNpcAsksInCity');
  assert.ok(asks > market.indexOf(FLAG));
  assert.ok(market.indexOf('await executeOrderCommand') > asks);
  for (const file of ['app/api/citizen/route.ts', 'app/api/aurelle/rising/route.ts']) {
    const src = read(file);
    assert.equal(src.indexOf(FLAG), -1, `${file} stays out of scope`);
    assert.ok(src.indexOf('advanceWorld(') >= 0, `${file} still advances`);
  }
});

test('scheduled: flag off calls getDatabase zero times; flag on opens once and passes scheduledTime; a thrown tick stays inside its own catch', async () => {
  const { run } = await loadScheduled(read('worker/entry.ts'));
  const noop = async () => {};
  const deps = [noop, noop, noop, flagOn, noop, noop, noop, noop, noop, noop, noop, async () => {}, noop];
  const fire = (env, getDatabase, runWorldTickCron, console, runCityTierGrowth = noop) => {
    const jobs = [];
    const ctx = { waitUntil(promise) { jobs.push(promise); } };
    return run({ scheduledTime: 1_700_000_015_000 }, ctx, env, getDatabase, cronJobsOn, deps[0], deps[1], deps[2], deps[3], deps[4], deps[5], deps[6], deps[7], deps[8], deps[9], deps[10], deps[11], runCityTierGrowth, runWorldTickCron, console).then(() => jobs);
  };

  let opens = 0;
  const offJobs = await fire({}, async () => { opens++; return {}; }, async () => { throw new Error('should not run'); }, console);
  assert.equal(opens, 0, 'flag off: zero getDatabase() calls');
  assert.equal(offJobs.length, 0, 'flag off: the world-tick branch is not taken');

  opens = 0; const seen = [];
  const onJobs = await fire({ [FLAG]: 'true' }, async () => { opens++; return { tag: 'db' }; }, async (db, now) => { seen.push({ db, now }); }, console);
  await Promise.all(onJobs);
  assert.equal(opens, 1, 'flag on: one getDatabase() for the world tick');
  assert.deepEqual(seen, [{ db: { tag: 'db' }, now: 1_700_000_015 }]);

  opens = 0; let siblings = 0; const warns = [];
  const boom = Object.assign(new Error('SECRET_MESSAGE'), { name: 'TickBoom' });
  const isolated = await fire(
    { [FLAG]: 'true', HARIMU_CITY_TIER_GROWTH_ENABLED: 'true' },
    async () => { opens++; return {}; },
    async () => { throw boom; },
    { warn: (...args) => warns.push(args) },
    async () => { siblings++; },
  );
  await Promise.all(isolated);
  assert.equal(opens, 2, 'the sibling job still opens the database');
  assert.equal(siblings, 1, 'the sibling job still runs');
  assert.equal(warns.length, 1);
  assert.equal(warns[0][0], '[cron] World tick failed');
  assert.equal(warns[0][1], 'TickBoom');
  assert.equal(JSON.stringify(warns).indexOf('SECRET_MESSAGE'), -1, 'the log is error.name only');
});

for (const backend of ['sqlite', 'postgres']) {
  test(`${backend}: runWorldTickCron advances at most 3 due ticks; npcSupply follows the order book`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    const cron = await r.importModule('lib/world-tick-cron.ts');
    const closedBook = { ...battleEnv, HARIMU_SCHEDULED_WORLD_TICK_ENABLED: 'true', HARIMU_ORDER_BOOK_ENABLED: 'false' };
    const openBook = { ...battleEnv, HARIMU_SCHEDULED_WORLD_TICK_ENABLED: 'true', HARIMU_ORDER_BOOK_ENABLED: 'true' };
    const bag = cron.worldGetTickOptions(closedBook);
    assert.equal(bag.npcSupply, false, 'the order book is off, so the GET bag does not force NPC supply');
    assert.equal(bag.armyBattles, true);
    assert.equal(bag.battleTerrain, true);
    assert.equal(bag.battleFrontierCapture, true);
    assert.equal(bag.winterMarch, true);
    assert.equal(bag.religiousHarmony, true);
    assert.equal(bag.dormancy, true);
    assert.equal(bag.faithFestivals, true);
    assert.equal(bag.warWeariness, true);
    assert.equal(bag.warWearinessLosses, true);
    const options = cron.worldTickCronOptions(closedBook);
    assert.equal(options.npcSupply, false, 'order book off: npcSupply follows HARIMU_ORDER_BOOK_ENABLED');
    assert.equal(cron.worldTickCronOptions(openBook).npcSupply, true, 'order book on: the market runner is included');
    assert.equal(options.armyBattles, true);
    assert.equal(options.battleTerrain, true);
    assert.equal(options.battleFrontierCapture, true);
    assert.equal(options.winterMarch, true);
    assert.equal(options.religiousHarmony, true);
    assert.equal(options.dormancy, true);
    assert.equal(options.faithFestivals, true);
    assert.equal(options.warWeariness, true);
    assert.equal(options.warWearinessLosses, true);

    const t0 = Math.floor(r.now / 1000);
    const orders = async () => Number((await r.db.prepare('SELECT COUNT(*) AS n FROM market_orders').first()).n);
    await (await r.importModule('lib/world-simulation.ts')).advanceWorld(r.db, t0, {});
    const beforeOrders = await orders();
    const probe = spy(r);
    try { await cron.runWorldTickCron(r.db, t0 + 7 * 7200, closedBook); }
    finally { probe.restore(); }
    assert.equal(await maxTick(r), 3, 'one fire processes at most 3 of 7 due ticks');
    assert.equal(probe.reads.some(sql => sql.indexOf('SELECT tick,scheduled_at FROM world_ticks ORDER BY tick DESC LIMIT 1') >= 0), false, 'order book off: the market runner does not run');
    assert.equal(probe.writes.some(sql => sql.indexOf('market_orders') >= 0), false, 'order book off: no market_orders write');
    assert.equal(await orders(), beforeOrders, 'order book off: no market_orders row');
    assert.ok(probe.reads.some(sql => sql.indexOf('SELECT id, attacker_nation, defender_nation, mobilization_ends_at, declared_at FROM wars WHERE ended_at IS NULL') >= 0), 'armyBattles ran');
    const market = spy(r);
    try { await cron.runWorldTickCron(r.db, t0 + 7 * 7200, openBook); }
    finally { market.restore(); }
    assert.equal(await maxTick(r), 6, 'the next fire takes the next 3, not the rest');
    assert.ok(market.reads.some(sql => sql.indexOf('SELECT tick,scheduled_at FROM world_ticks ORDER BY tick DESC LIMIT 1') >= 0), 'order book on: the market runner runs');
    assert.ok(await orders() > beforeOrders, 'order book on: NPC asks are posted');
  });

  test(`${backend}: flag off GET /api/world still advances; flag on is read-only and reports pendingTicks`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    const unset = await r.call('world', null);
    assert.equal(unset.status, 200);
    assert.equal(unset.cache, 'private, no-store');
    assert.equal(unset.data.simulation.clock.mode, 'request-driven durable simulation');
    r.setFixtureEnv(FLAG, 'false');
    const off = await r.call('world', null);
    assert.deepEqual(off.data, unset.data, 'flag off matches unset, byte for byte');
    const epoch = off.data.simulation.clock.epochSeconds;
    r.setNow((epoch + 7200 * 7) * 1000);
    const advanced = await r.call('world', null);
    assert.equal(advanced.data.simulation.clock.latestTick, 3, 'flag off still catch up three ticks');
    assert.equal(advanced.data.simulation.clock.pendingTicks, 4);
    r.setFixtureEnv(FLAG, 'true');
    r.setNow((epoch + 7200 * 14) * 1000);
    const before = await maxTick(r);
    const probe = spy(r);
    let on;
    try { on = await r.call('world', null); }
    finally { probe.restore(); }
    assert.equal(on.status, 200);
    assert.equal(on.cache, 'private, no-store');
    assert.equal(on.data.simulation.clock.mode, 'request-driven durable simulation');
    assert.equal(on.data.simulation.clock.latestTick, before, 'flag on processes nothing');
    assert.equal(on.data.simulation.clock.pendingTicks, 14 - before, 'pendingTicks is the lag');
    assert.deepEqual(probe.writes, [], 'flag on: zero writes');
    assert.equal(await maxTick(r), before);
  });

  test(`${backend}: flag off POST /api/market/orders still advances; flag on skips advanceWorld and still posts and fills`, async t => {
    const r = await localRuntime({ backend }); t.after(() => r.close());
    r.setOrderBook(true);
    r.setFixtureEnv('HARIMU_CITY_LOCAL_BOOKS_ENABLED', 'true');
    await r.db.prepare("INSERT INTO citizen_economy_events (id,clerk_user_id,kind,item,quantity_delta,wallet_delta,occurred_at) VALUES (?,?,'sell','fixture-cash',-1,?,1)").bind(randomUUID(), 'alice', 5000).run();
    await r.db.prepare('INSERT INTO citizen_city_locations (user_id,nation_id,home_city_id,current_city_id,updated_at) VALUES (?,?,?,?,?)').bind('alice', 'kindle', 'forgehaven', 'forgehaven', 1).run();
    const place = () => r.call('market/orders', 'alice', { action: 'market-order-place', requestId: randomUUID(), side: 'buy', good: 'fruit', qty: 1, limitUnitMinor: 10 });
    assert.equal((await r.call('world', null)).status, 200);
    const epoch = (await r.call('world', null)).data.simulation.clock.epochSeconds;
    r.setNow((epoch + 7200 * 7) * 1000);
    const posted = await place();
    assert.equal(posted.status, 200, JSON.stringify(posted.data));
    assert.equal(await maxTick(r), 3, 'flag off: the order path still advances');
    assert.equal(posted.data.book.available, true);
    assert.equal(posted.data.book.myOrders.length, 1, 'executeOrderCommand placed the order');

    r.setFixtureEnv(FLAG, 'true');
    r.setNow((epoch + 7200 * 14) * 1000);
    const before = await maxTick(r);
    const probe = spy(r);
    let skipped;
    try { skipped = await place(); }
    finally { probe.restore(); }
    assert.equal(skipped.status, 200, JSON.stringify(skipped.data));
    assert.equal(await maxTick(r), before, 'flag on: advanceWorld did not run');
    assert.ok(probe.reads.some(sql => sql.indexOf('SELECT tick FROM world_ticks ORDER BY tick DESC LIMIT 1') >= 0), 'postNpcAsksInCity still ran');
    assert.equal(skipped.data.book.available, true);
    assert.equal(skipped.data.book.myOrders.length, 2, 'executeOrderCommand still placed the order');
  });
}
