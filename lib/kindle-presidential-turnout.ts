/** #1576 (docs §9.5 "Results, verified-human turnout and per-district counts are published"): derived on read, never stored.
 *  Numerator is the published humanBallots count. Denominator is Kindle human citizens eligible for a counted presidential vote
 *  (the vote route's own Tier-1, tenure, and 14-day activity gates when those flags apply; preview-citizen testers are out), excluding Dormant and Archived when dormancy is on (Away who can still vote counts; §17.4 / #1065 / #1579).
 *  No new flag, no migration. A published figure can drift as citizens go dormant after close; the percent is capped at 100 via max(denominator, numerator). */
import type { GameDatabase } from './database-contract';
import { dormancyEnabled, dormancyStatus } from './dormancy-rules';
import { voterActivity, voterTenure } from './kindle-eligibility';
import { voterActivityApplies, voterTenureApplies, type VoterActivityBindings } from './kindle-voter-tenure';
import { readVerification } from '@/lib/verification';

export type TurnoutBindings = VoterActivityBindings;

/** Integer percent, already carrying its unit, for the #609 `{turnout}` slot. A zero or unusable denominator is `0%`. Never exceeds 100: the share uses max(denominator, numerator). */
export function turnoutShare(humanBallots: number, denominator: number): string {
  if (!Number.isSafeInteger(humanBallots) || humanBallots < 0 || !Number.isSafeInteger(denominator) || denominator <= 0) return '0%';
  return `${Math.round((100 * humanBallots) / Math.max(denominator, humanBallots))}%`;
}

const activitySeconds = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(t) ? Math.floor(t / 1000) : null;
};

/** Kindle citizens who would be eligible for a counted presidential vote right now. Does not use the preview-citizen exception. */
export async function presidentialTurnoutDenominator(db: GameDatabase, env: TurnoutBindings | null | undefined, nowSeconds: number, nowMs = Date.now()): Promise<number> {
  const dormancyOn = dormancyEnabled(env);
  const sql = dormancyOn
    ? "SELECT clerk_user_id, created_at, last_active_at FROM citizens WHERE nation_id='kindle'"
    : "SELECT clerk_user_id, created_at FROM citizens WHERE nation_id='kindle'";
  const rows = await db.prepare(sql).all<{ clerk_user_id: string; created_at: string | null; last_active_at?: string | null }>();
  let n = 0;
  for (const row of rows.results) {
    if (!(await readVerification(row.clerk_user_id, undefined, nowMs)).countedActionsEligible) continue;
    if (voterTenureApplies(env, row.clerk_user_id) && !voterTenure(row.created_at, nowSeconds).eligible) continue;
    if (voterActivityApplies(env, row.clerk_user_id) && !voterActivity(row.last_active_at, nowSeconds).eligible) continue;
    if (dormancyOn) {
      const status = dormancyStatus(activitySeconds(row.last_active_at), nowSeconds);
      if (status === 'dormant' || status === 'archived') continue;
    }
    n += 1;
  }
  return n;
}
