/** #1601 (docs Moderation & Safety §21.3 "vote and pledge voiding"): operator var HARIMU_AURELLE_VOID_PLEDGES,
 *  comma-separated citizen ids. A listed id is refused when pledging to or changing an Aurelle claimant (403 aurelle_pledge_voided) and is
 *  left out of the live pledge counts that open and resolve a Rising. Rows stay, so removing an id restores the count. Parser copied from
 *  lib/kindle-void-votes.ts (#1532), not shared. Cap 90; same id pattern and reserved words as #1517. Blank segments ignored; malformed
 *  entries ignored (valid ids still apply). Non-string or over-cap: voids nobody and logs one warning. Unset or empty: no one is listed.
 *  No flag, no migration. Preview only (never in wrangler.prod.jsonc). No imports. */
export const aurelleVoidPledgeIdPattern = /^[A-Za-z0-9_-]{1,64}$/;
export const AURELLE_VOID_PLEDGES_MAX_IDS = 90;
export const aurelleVoidPledgeReason = 'aurelle_pledge_voided';
export const aurelleVoidPledgeError = 'This pledge cannot be recorded.';
const reservedWords = new Set(['all', 'true', 'false']);

export function parseAurelleVoidPledges(raw: unknown, warn: (message: string) => void = message => console.warn(message)): ReadonlySet<string> {
  if (raw === undefined || raw === null) return new Set();
  if (typeof raw !== 'string') {
    warn('HARIMU_AURELLE_VOID_PLEDGES is malformed (must be a string); pledge voiding disabled (voids nobody).');
    return new Set();
  }
  const parts = raw.split(',').map(part => part.trim()).filter(Boolean);
  if (parts.length > AURELLE_VOID_PLEDGES_MAX_IDS) {
    warn(`HARIMU_AURELLE_VOID_PLEDGES is malformed (must list at most ${AURELLE_VOID_PLEDGES_MAX_IDS} entries); pledge voiding disabled (voids nobody).`);
    return new Set();
  }
  const ids = new Set<string>();
  for (const part of parts) {
    if (reservedWords.has(part.toLowerCase()) || !aurelleVoidPledgeIdPattern.test(part)) continue;
    ids.add(part);
  }
  return ids;
}

/** The listed ids, or [] when the var is unset or empty (no parse, no warning, nothing added to any query). */
export function aurelleVoidedPledgeIds(raw: unknown): string[] {
  if (raw === undefined || raw === '') return [];
  return [...parseAurelleVoidPledges(raw)];
}

export function aurelleVoidPledgeRefusal(raw: unknown, userId: string): { reason: 'aurelle_pledge_voided'; error: string } | null {
  if (raw === undefined || raw === '') return null;
  return parseAurelleVoidPledges(raw).has(userId) ? { reason: aurelleVoidPledgeReason, error: aurelleVoidPledgeError } : null;
}

/** The pledge-count query with listed ids left out. With no ids it returns `base` itself (same string, no placeholders). */
export function pledgeCountsSqlWithout(base: string, ids: readonly string[]): string {
  if (ids.length === 0) return base;
  return base.replace(' GROUP BY p.claimant_id', ` AND p.clerk_user_id NOT IN (${ids.map(() => '?').join(',')}) GROUP BY p.claimant_id`);
}
