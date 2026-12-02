import type { GameDatabase } from './database-contract';
import { voterTenure, type VoterTenure } from './kindle-eligibility';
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
