/** #1532 (docs Moderation & Safety §21.3 "vote and pledge voiding"): operator var HARIMU_KINDLE_VOID_VOTES,
 *  comma-separated citizen ids. A listed id is refused when casting or changing a Kindle presidential ballot (403 kindle_vote_voided).
 *  Already-cast anonymous rankings stay in the tally (no ballot-to-receipt link). Cap 90; same id pattern and reserved words as #1517.
 *  Blank segments ignored; malformed entries ignored (valid ids still apply). Non-string or over-cap: voids nobody and logs one warning.
 *  Unset or empty: no one is listed. No flag, no migration. */
import type { GameDatabase } from './database-contract';

export const kindleVoidVoteIdPattern = /^[A-Za-z0-9_-]{1,64}$/;
export const KINDLE_VOID_VOTES_MAX_IDS = 90;
export const kindleVoidVoteReason = 'kindle_vote_voided';
export const kindleVoidVoteError = 'This vote cannot be recorded.';
const reservedWords = new Set(['all', 'true', 'false']);

export function parseKindleVoidVotes(raw: unknown, warn: (message: string) => void = message => console.warn(message)): ReadonlySet<string> {
  if (raw === undefined || raw === null) return new Set();
  if (typeof raw !== 'string') {
    warn('HARIMU_KINDLE_VOID_VOTES is malformed (must be a string); vote voiding disabled (voids nobody).');
    return new Set();
  }
  const parts = raw.split(',').map(part => part.trim()).filter(Boolean);
  if (parts.length > KINDLE_VOID_VOTES_MAX_IDS) {
    warn(`HARIMU_KINDLE_VOID_VOTES is malformed (must list at most ${KINDLE_VOID_VOTES_MAX_IDS} entries); vote voiding disabled (voids nobody).`);
    return new Set();
  }
  const ids = new Set<string>();
  for (const part of parts) {
    if (reservedWords.has(part.toLowerCase()) || !kindleVoidVoteIdPattern.test(part)) continue;
    ids.add(part);
  }
  return ids;
}

export function kindleVoidVoteRefusal(raw: unknown, userId: string): { reason: 'kindle_vote_voided'; error: string } | null {
  if (raw === undefined || raw === '') return null;
  return parseKindleVoidVotes(raw).has(userId) ? { reason: kindleVoidVoteReason, error: kindleVoidVoteError } : null;
}

export async function alreadyCastVoidListedCount(db: GameDatabase, electionId: string, raw: unknown): Promise<number> {
  const ids = [...parseKindleVoidVotes(raw)];
  if (ids.length === 0) return 0;
  const row = await db.prepare(`SELECT COUNT(*) AS count FROM civic_voter_receipts WHERE election_id=? AND ballot_written=1 AND policy='tier1-human-v1' AND clerk_user_id IN (${ids.map(() => '?').join(',')})`).bind(electionId, ...ids).first<{ count: number }>();
  return Number(row?.count ?? 0);
}

/** Count only, never ids. No-ops when the var is unset or empty. */
export async function logAlreadyCastVoidListed(db: GameDatabase, electionId: string, raw: unknown, log: (line: string) => void = line => console.info(line)): Promise<number> {
  if (raw === undefined || raw === '') return 0;
  const count = await alreadyCastVoidListedCount(db, electionId, raw);
  log(JSON.stringify({ event: 'kindle_void_votes_already_cast', electionId, count }));
  return count;
}
