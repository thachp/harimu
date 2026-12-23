import { applyIdempotencyKey } from '@/lib/idempotency-key'; // #1727 §8.3
import { env } from 'cloudflare:workers';
import { wearinessEnabled, wearinessLossesEnabled, type WearinessBindings } from '@/lib/war-weariness'; // #423
import { authenticatedUserId } from '@/lib/auth';
import { getDatabase } from '@/lib/db';
import { isSameOriginCommand, readCommandObject } from '@/lib/command-request';
import { readVerification } from '@/lib/verification';
import { recordVerifiedHumanVisit } from '@/lib/collective-petitions';
import { advanceWorld } from '@/lib/world-simulation';
import { pledge, readAurelleRising, readCrown, validPledgeCommand } from '@/lib/aurelle-rising';
import { readCoupView } from '@/lib/aurelle-coup';
import { flagOn } from '@/lib/flag-pack.mjs'; // #988

export const dynamic = 'force-dynamic';
const privateJson = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
const enabled = () => flagOn(env, 'HARIMU_AURELLE_RISING_ENABLED');
const voidPledges = () => (env as unknown as { HARIMU_AURELLE_VOID_PLEDGES?: string }).HARIMU_AURELLE_VOID_PLEDGES; // #1601: preview-only operator var; unset or empty changes nothing
const coupOn = () => flagOn(env, 'HARIMU_AURELLE_COUP_ENABLED'); // #281
const faithOn = () => (env as unknown as { HARIMU_FAITH_ENABLED?: string }).HARIMU_FAITH_ENABLED === 'true'; // #291
const orderBook = () => (env as unknown as { HARIMU_ORDER_BOOK_ENABLED?: string }).HARIMU_ORDER_BOOK_ENABLED === 'true';

// #71: Aurelle claimants, private pledges and the popular Rising. Off unless HARIMU_AURELLE_RISING_ENABLED=true.
// GET is read-only (#205): no world tick, no writes. Pledge counts leave the server only as per-claimant aggregates.
export async function GET(request: Request) {
  const userId = await authenticatedUserId(request);
  if (!userId) return privateJson({ error: 'Sign in required.' }, 401);
  // #384: flag off returns only the crown (public history) and the #281 coup window: no claimant counts, unrest, weekly humans or pledge, and no verification read.
  if (!enabled()) { const db = await getDatabase(), off = { enabled: false as const, crown: await readCrown(db) }; return privateJson(coupOn() ? { ...off, coup: await readCoupView(db) } : off); }
  const verification = await readVerification(userId);
  const db = await getDatabase();
  const state = await readAurelleRising(db, userId, Math.floor(Date.now() / 1000), { tier1: verification.countedActionsEligible, reason: verification.reason }, enabled(), voidPledges());
  // #281: the public palace-coup window only (never plot internals); absent entirely while the coup flag is off.
  return privateJson(coupOn() ? { ...state, coup: await readCoupView(db) } : state);
}

export async function POST(request: Request) {
  const userId = await authenticatedUserId(request);
  if (!userId) return privateJson({ error: 'Sign in required.' }, 401);
  if (!isSameOriginCommand(request)) return privateJson({ error: 'Same-origin request required.' }, 403);
  if (!enabled()) return privateJson({ error: 'Pledges to Aurelle claimants are not open yet.', reason: 'closed' }, 403);
  let body: Record<string, unknown>;
  try { body = await readCommandObject(request, 512); } catch { return privateJson({ error: 'Send a pledge command.', reason: 'bad_request' }, 400); }
  { const idem = applyIdempotencyKey(request, body); if (idem.refusal) return idem.refusal; body = idem.body; } // #1727 §8.3: Idempotency-Key fills an absent requestId, GRAY 133
  if (!validPledgeCommand(body)) return privateJson({ error: 'Send action aurelle-pledge with a requestId (UUID) and a claimantId.', reason: 'bad_request' }, 400);
  const verification = await readVerification(userId);
  if (!verification.countedActionsEligible) return privateJson({ error: `Only Tier-1 verified citizens can pledge. ${verification.reason}`, verification }, 403);
  const db = await getDatabase();
  const now = Math.floor(Date.now() / 1000);
  await advanceWorld(db, undefined, { religiousHarmony: (env as unknown as { HARIMU_RELIGIOUS_HARMONY_ENABLED?: string }).HARIMU_RELIGIOUS_HARMONY_ENABLED === 'true', // #842
    dormancy: (env as unknown as { HARIMU_DORMANCY_ENABLED?: string }).HARIMU_DORMANCY_ENABLED === 'true', npcSupply: orderBook(), aurelleRising: true, aurelleVoidPledges: voidPledges(), aurelleCoup: coupOn(), favorDecay: (env as unknown as { HARIMU_FAVOR_DECAY_ENABLED?: string }).HARIMU_FAVOR_DECAY_ENABLED === 'true', faithFestivals: faithOn(), warWeariness: wearinessEnabled(env as unknown as WearinessBindings), warWearinessLosses: wearinessLossesEnabled(env as unknown as WearinessBindings) });
  await recordVerifiedHumanVisit(db, userId, now, { aurelleRising: true }); // flag checked above
  const result = await pledge(db, userId, { requestId: body.requestId.toLowerCase(), claimantId: body.claimantId }, now, voidPledges());
  const state = await readAurelleRising(db, userId, now, { tier1: true, reason: verification.reason }, true, voidPledges());
  return privateJson({ ...result, ok: result.status === 200, ...state }, result.status);
}
