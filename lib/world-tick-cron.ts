/** #1733: the scheduled world clock. Reuses the existing 15-minute cron (no new trigger, no Durable Object alarm).
 *  At most 3 due ticks per fire, the same cap as advanceWorld. Options are GET /api/world's bag plus every
 *  option POST /api/market/orders passed (npcSupply is forced on, so spoilage and NPC asks still run when the order book is open on the request path). */
import type { GameDatabase } from './database-contract';
import { advanceWorld } from './world-simulation';
import { worldGetTickOptions } from '../app/api/world/route';

/** GET /api/world's tick options, with npcSupply forced on (POST /api/market/orders passed npcSupply: true, not the order-book flag). */
export function worldTickCronOptions(env: unknown) {
  return { ...worldGetTickOptions(env), npcSupply: true as const };
}

export async function runWorldTickCron(db: GameDatabase, now: number, env: unknown) {
  return advanceWorld(db, now, worldTickCronOptions(env));
}
