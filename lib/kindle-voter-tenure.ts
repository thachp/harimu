import type { GameDatabase } from './database-contract';
import { dormancyEnabled } from './dormancy-rules';
import { voterActivity, voterTenure, type VoterActivity, type VoterTenure } from './kindle-eligibility';
import { qaTestCitizenAllowed, type QaBindings } from './qa-tools';

/** #1564 (docs §9.2 "Citizen tenure ≥ 14 real days"): flag HARIMU_KINDLE_VOTER_TENURE_ENABLED (GRAY 110, preview "true", production "false"); no migration.
 *  Off: nothing here reads the database or the clock and every vote route behaves as before. On: the presidential, Assembly and primaries votes need 14 real days since
 *  `citizens.created_at` on the Tier-1 path only (the approved preview-citizen exception and the verification gate/provider are untouched). QA test citizens are exempt through
 *  the existing HARIMU_QA_TEST_CITIZENS mechanism (`qaTestCitizenAllowed`: preview build + allow-listed account id). */
export type VoterTenureBindings = QaBindings & { HARIMU_KINDLE_VOTER_TENURE_ENABLED?: string };
export const kindleVoterTenureEnabled = (env: { HARIMU_KINDLE_VOTER_TENURE_ENABLED?: string } | null | undefined) => env?.HARIMU_KINDLE_VOTER_TENURE_ENABLED === 'true';
export const voterTenureApplies = (env: VoterTenureBindings | null | undefined, userId: string) => kindleVoterTenureEnabled(env) && !qaTestCitizenAllowed(env ?? undefined, userId);

/** null when the rule does not apply (flag off or QA-exempt): no read is made. Otherwise the citizen's tenure; a missing citizen row or `created_at` fails closed. */
export async function readVoterTenure(db: GameDatabase, env: VoterTenureBindings | null | undefined, userId: string, nowSeconds = Math.floor(Date.now() / 1000)): Promise<VoterTenure | null> {
  if (!voterTenureApplies(env, userId)) return null;
  const row = await db.prepare('SELECT created_at FROM citizens WHERE clerk_user_id=?').bind(userId).first<{ created_at: string | null }>();
  return voterTenure(row?.created_at, nowSeconds);
}

/** #1574 (docs §9.2 Activity): the same tenure flag, plus HARIMU_DORMANCY_ENABLED as the parent so `last_active_at` is live (#739).
 *  Either flag off, or a QA-exempt account: no `last_active_at` read and the vote routes stay byte-identical for this rule. */
export type VoterActivityBindings = VoterTenureBindings & { HARIMU_DORMANCY_ENABLED?: string };
export const voterActivityApplies = (env: VoterActivityBindings | null | undefined, userId: string) => voterTenureApplies(env, userId) && dormancyEnabled(env);

/** null when the rule does not apply (tenure flag off, dormancy off, or QA-exempt): no read is made. Otherwise the citizen's activity; a missing citizen row or `last_active_at` fails closed. */
export async function readVoterActivity(db: GameDatabase, env: VoterActivityBindings | null | undefined, userId: string, nowSeconds = Math.floor(Date.now() / 1000)): Promise<VoterActivity | null> {
  if (!voterActivityApplies(env, userId)) return null;
  const row = await db.prepare('SELECT last_active_at FROM citizens WHERE clerk_user_id=?').bind(userId).first<{ last_active_at: string | null }>();
  return voterActivity(row?.last_active_at, nowSeconds);
}
