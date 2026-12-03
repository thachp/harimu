import type { VerificationState } from './verification';

/** #520: the one eligibility rule behind the Kindle ballot-style routes (Assembly, primaries, town hall, canvassing, debate). Pure: the caller reads the verification and says whether the
 *  approved account-level preview exception applies. With it, a signed-in Kindle citizen is eligible (scope `preview-citizen`, the route's own wording); without it the citizen must be Tier 1
 *  (`countedActionsEligible`; scope `tier1`, the verification's own reason). Each route keeps deciding `preview` its own way (the Assembly and primaries by their ballot scope, the others
 *  from the preview settings) and keeps its own wording; only the rule itself lives here. */
export type KindleEligibility = { eligible: boolean; scope: 'preview-citizen' | 'tier1'; reason: string; verification: VerificationState; tenure?: VoterTenure; activity?: VoterActivity };

/** #1564 (docs §9.2 "Citizen tenure ≥ 14 real days"): the voter-tenure rule. Pure: the caller reads `citizens.created_at` and the clock, and decides whether the rule applies
 *  (flag, QA exemption: lib/kindle-voter-tenure.ts). A missing, unparsable or future `created_at` has no tenure yet: ineligible, the full 14 days remaining (fail closed). */
export const KINDLE_VOTER_TENURE_DAYS = 14;
export type VoterTenure = { eligible: boolean; daysRemaining: number };
export function voterTenure(createdAt: string | null | undefined, nowSeconds: number): VoterTenure {
  const created = typeof createdAt === 'string' ? Date.parse(createdAt) : Number.NaN;
  if (!Number.isFinite(created) || !Number.isFinite(nowSeconds)) return { eligible: false, daysRemaining: KINDLE_VOTER_TENURE_DAYS };
  const dayMs = 86_400_000, elapsed = Math.max(0, nowSeconds * 1000 - created);
  if (elapsed >= KINDLE_VOTER_TENURE_DAYS * dayMs) return { eligible: true, daysRemaining: 0 };
  return { eligible: false, daysRemaining: Math.min(KINDLE_VOTER_TENURE_DAYS, Math.max(1, Math.ceil((KINDLE_VOTER_TENURE_DAYS * dayMs - elapsed) / dayMs))) };
}
/** `proposal: true` wording (ARC on #1564): "You can vote in N more days." (singular at 1). */
export const voterTenureCopy = { proposal: true as const, refused: (daysRemaining: number) => `You can vote in ${daysRemaining} more ${daysRemaining === 1 ? 'day' : 'days'}.` };

/** #1574 (docs §9.2 "Logged in at least once in the last 14 real days"): the voter-activity rule. Pure: the caller reads `citizens.last_active_at` and the clock, and
 *  decides whether the rule applies (tenure flag and dormancy both on, not QA-exempt: lib/kindle-voter-tenure.ts). Eligible when idle time is at most 14 real days
 *  (86,400 s each, inclusive at the boundary). A missing, unparsable or future `last_active_at` fails closed. */
export const KINDLE_VOTER_ACTIVITY_DAYS = 14;
export type VoterActivity = { eligible: boolean };
export function voterActivity(lastActiveAt: string | null | undefined, nowSeconds: number): VoterActivity {
  const last = typeof lastActiveAt === 'string' ? Date.parse(lastActiveAt) : Number.NaN;
  if (!Number.isFinite(last) || !Number.isFinite(nowSeconds)) return { eligible: false };
  const idle = nowSeconds * 1000 - last;
  if (idle < 0) return { eligible: false };
  return { eligible: idle <= KINDLE_VOTER_ACTIVITY_DAYS * 86_400_000 };
}
/** `proposal: true` wording (ARC on #1574). */
export const voterActivityCopy = { proposal: true as const, refused: 'You can vote after you have been active in the last 14 days.' };

/** The preview wording the town hall, canvassing and debate share. */
export const previewParticipationReason = 'Signed-in Kindle citizens may take part in this preview PoC.';
export function kindleEligibility(verification: VerificationState, preview: { on: boolean; reason: string }, tenure?: VoterTenure | null, activity?: VoterActivity | null): KindleEligibility {
  if (preview.on) return { eligible: true, scope: 'preview-citizen', reason: preview.reason, verification };
  // #1564 / #1574: tenure and activity only on the Tier-1 path, and only when the caller passes them. Verification refuses first, then tenure, then activity.
  if (tenure || activity) {
    const reason = !verification.countedActionsEligible ? verification.reason
      : tenure && !tenure.eligible ? voterTenureCopy.refused(tenure.daysRemaining)
      : activity && !activity.eligible ? voterActivityCopy.refused
      : verification.reason;
    return { eligible: verification.countedActionsEligible && (!tenure || tenure.eligible) && (!activity || activity.eligible), scope: 'tier1', reason, verification, ...(tenure ? { tenure } : {}), ...(activity ? { activity } : {}) };
  }
  return { eligible: verification.countedActionsEligible, scope: 'tier1', reason: verification.reason, verification };
}
