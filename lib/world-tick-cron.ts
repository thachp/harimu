/** #1733: the scheduled world clock. Reuses the existing 15-minute cron (no new trigger, no Durable Object alarm).
 *  At most 3 due ticks per fire, the same cap as advanceWorld. The option bag is exactly what GET /api/world passes,
 *  so npcSupply follows HARIMU_ORDER_BOOK_ENABLED, the same gate as every other advanceWorld caller. */
import type { GameDatabase } from './database-contract';
import { wearinessEnabled, wearinessLossesEnabled, type WearinessBindings } from './war-weariness';
import { assemblyTickConfig, type AssemblyBindings } from './assembly';
import { primaryTickConfig, type PrimaryBindings } from './primaries';
import { armyBattlesEnabled, battleFrontierCaptureEnabled, battleTerrainEnabled } from './army-battle';
import { winterMarchEnabled } from './winter-march';
import { flagOn } from './flag-pack.mjs';
import { advanceWorld } from './world-simulation';
import { fanoutWorldTickHeadlines, realtimeWorldEnabled } from './realtime-world.ts'; // #1727 live world.headline fan-out (GRAY 137)

/** What GET /api/world passes to advanceWorld. Flag off calls advanceWorld with this object. npcSupply is the order-book flag. */
export function worldGetTickOptions(env: unknown) {
  return { atlasEnv: env, religiousHarmony: (env as unknown as { HARIMU_RELIGIOUS_HARMONY_ENABLED?: string }).HARIMU_RELIGIOUS_HARMONY_ENABLED === 'true', // #842
    dormancy: (env as unknown as { HARIMU_DORMANCY_ENABLED?: string }).HARIMU_DORMANCY_ENABLED === 'true', reserve: (env as unknown as { HARIMU_SPARK_SUPPLY_ENABLED?: string }).HARIMU_SPARK_SUPPLY_ENABLED === 'true', reserveConfidence: flagOn(env, 'HARIMU_SPARK_CONFIDENCE_ENABLED'), npcSupply: (env as unknown as { HARIMU_ORDER_BOOK_ENABLED?: string }).HARIMU_ORDER_BOOK_ENABLED === 'true', aurelleRising: flagOn(env, 'HARIMU_AURELLE_RISING_ENABLED'), aurelleVoidPledges: (env as unknown as { HARIMU_AURELLE_VOID_PLEDGES?: string }).HARIMU_AURELLE_VOID_PLEDGES, aurelleCoup: flagOn(env, 'HARIMU_AURELLE_COUP_ENABLED'), favorDecay: (env as unknown as { HARIMU_FAVOR_DECAY_ENABLED?: string }).HARIMU_FAVOR_DECAY_ENABLED === 'true', kindleAssembly: assemblyTickConfig(env as unknown as AssemblyBindings), primaries: primaryTickConfig(env as unknown as PrimaryBindings), korundPresidium: (env as unknown as { HARIMU_KORUND_PRESIDIUM_ENABLED?: string }).HARIMU_KORUND_PRESIDIUM_ENABLED === 'true', faithFestivals: (env as unknown as { HARIMU_FAITH_ENABLED?: string }).HARIMU_FAITH_ENABLED === 'true', war: (env as unknown as { HARIMU_WAR_ENABLED?: string }).HARIMU_WAR_ENABLED === 'true', warWeariness: wearinessEnabled(env as unknown as WearinessBindings), warWearinessLosses: wearinessLossesEnabled(env as unknown as WearinessBindings), diplomacy: (env as unknown as { HARIMU_DIPLOMACY_ENABLED?: string }).HARIMU_DIPLOMACY_ENABLED === 'true', napReputationGate: flagOn(env, 'HARIMU_NAP_REPUTATION_GATE_ENABLED'), embargo: (env as unknown as { HARIMU_EMBARGO_ENABLED?: string }).HARIMU_EMBARGO_ENABLED === 'true', foundingPeriod: (env as unknown as { HARIMU_FOUNDING_PERIOD_ENABLED?: string }).HARIMU_FOUNDING_PERIOD_ENABLED === 'true', armyBattles: armyBattlesEnabled(env) /* #738 battles: record finished battles once */, battleTerrain: battleTerrainEnabled(env) /* #1491 */, battleFrontierCapture: battleFrontierCaptureEnabled(env as unknown as { HARIMU_BATTLE_FRONTIER_CAPTURE_ENABLED?: string; HARIMU_GRAY_PACK?: unknown }) /* #1541 */, winterMarch: winterMarchEnabled(env) /* #1038 */ };
}

/** The scheduled tick uses that same bag. npcSupply stays the order-book flag. */
export function worldTickCronOptions(env: unknown) {
  return worldGetTickOptions(env);
}

export async function runWorldTickCron(db: GameDatabase, now: number, env: unknown) {
  // GRAY 137 off: the call below is the whole function, so the tick does not read world_events and does not touch WORLD_REALTIME.
  if (!realtimeWorldEnabled(env)) return advanceWorld(db, now, worldTickCronOptions(env));
  let watermark: number | null = null;
  try {
    const row = await db.prepare('SELECT COALESCE(MAX(id), 0) AS id FROM world_events').first<{ id: number | string }>();
    const id = Number(row?.id ?? 0);
    watermark = Number.isSafeInteger(id) && id >= 0 ? id : null;
  } catch { watermark = null; }
  const state = await advanceWorld(db, now, worldTickCronOptions(env));
  if (watermark !== null) {
    try { await fanoutWorldTickHeadlines(db, env, watermark, now); }
    catch (error) { console.warn('[world] headline fan-out failed', error instanceof Error ? error.name : 'unknown'); }
  }
  return state;
}
