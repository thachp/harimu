/** #1612 (docs politics/elections §9.2 Eligibility, Term limits row: "AI President: 2 consecutive terms; may run again after one term out"): the sitting Kindle President's
 *  consecutive-term count, derived on read from closed presidential cycles (civic_elections.result_json). Read-only: no table, no write, and it never drops anyone from the ballot.
 *  The limit is KINDLE_MAX_CONSECUTIVE_TERMS (2, the number already on the #1117 electionClock payload). Flag HARIMU_KINDLE_TERM_LIMIT_ENABLED (GRAY 117):
 *  flag off, or any nation but Kindle: the snapshot is returned unchanged and nothing is read. */
import type { GameDatabase } from './database-contract';
import { flagOn } from './flag-pack.mjs';
import { KINDLE_MAX_CONSECUTIVE_TERMS } from './kindle-election.ts';

export const KINDLE_TERM_LIMIT_FLAG = 'HARIMU_KINDLE_TERM_LIMIT_ENABLED';
export const kindleTermLimitEnabled = (env: unknown) => flagOn(env, KINDLE_TERM_LIMIT_FLAG);

/** One closed presidential cycle, newest first. A null winner (no majority winner stored) breaks a streak. `winnerName` is the persona's name in that cycle's own stored slate. */
export type ClosedCycle = { winnerId: string | null; winnerName: string | null };
export type PresidentialTerms = { incumbentId: string; incumbentName: string; terms: number; maxConsecutiveTerms: typeof KINDLE_MAX_CONSECUTIVE_TERMS; mustSitOut: boolean };

/** The streak of the latest closed cycle's winner, counted over consecutive cycles and capped at the limit. Null when there is no sitting winner (no cycle, or the latest has none).
 *  [ASSUMPTION] A persona is the same person across cycles when its stored name matches: slot ids are reused when a closed primary supplies a different nominee (#307). */
export function consecutivePresidentialTerms(cyclesNewestFirst: readonly ClosedCycle[], max: number = KINDLE_MAX_CONSECUTIVE_TERMS): PresidentialTerms | null {
  const latest = cyclesNewestFirst[0];
  if (!latest || !latest.winnerId || !latest.winnerName) return null;
  let terms = 0;
  for (const cycle of cyclesNewestFirst) {
    if (cycle.winnerName !== latest.winnerName) break;
    terms++;
  }
  terms = Math.min(terms, max);
  return { incumbentId: latest.winnerId, incumbentName: latest.winnerName, terms, maxConsecutiveTerms: KINDLE_MAX_CONSECUTIVE_TERMS, mustSitOut: terms >= max };
}

/** Closed presidential cycles in opens_at order, newest first, only as many as the limit needs. */
export async function readPresidentialTerms(db: GameDatabase): Promise<PresidentialTerms | null> {
  const rows = (await db.prepare('SELECT candidates_json, result_json FROM civic_elections WHERE closed_at IS NOT NULL AND result_json IS NOT NULL ORDER BY opens_at DESC, id DESC LIMIT ?')
    .bind(KINDLE_MAX_CONSECUTIVE_TERMS).all<{ candidates_json: string; result_json: string }>()).results ?? [];
  const cycles = rows.map((row): ClosedCycle => {
    try {
      const winner = (JSON.parse(row.result_json) as { winner?: unknown }).winner;
      const slate = JSON.parse(row.candidates_json) as { id?: unknown; name?: unknown }[];
      const name = typeof winner === 'string' ? slate.find(candidate => candidate.id === winner)?.name : undefined;
      return typeof winner === 'string' && typeof name === 'string' ? { winnerId: winner, winnerName: name } : { winnerId: null, winnerName: null };
    } catch { return { winnerId: null, winnerName: null }; }
  });
  return consecutivePresidentialTerms(cycles);
}

/** The payload key: the derived terms plus the panel line (built here so the panel imports nothing new). proposal: true marks the new wording. */
export type PresidentialTermsPayload = PresidentialTerms & { line: string; proposal: true };

/** Flag off, or any nation but Kindle: unchanged and no read. No sitting winner: unchanged (no key). */
export async function withPresidentialTerms<T extends { nationId: string }>(db: GameDatabase, snapshot: T | null, env: unknown): Promise<T | (T & { presidentialTerms: PresidentialTermsPayload }) | null> {
  if (!snapshot || snapshot.nationId !== 'kindle' || !kindleTermLimitEnabled(env)) return snapshot;
  const terms = await readPresidentialTerms(db);
  return terms ? { ...snapshot, presidentialTerms: { ...terms, line: termLimitLine(terms), proposal: true as const } } : snapshot;
}

/** proposal: true (new wording; the payload carries it). The only numbers are the limit and the derived count. The sit-out sentence appears only when mustSitOut. */
export const termLimitLine = (t: PresidentialTerms) =>
  `A President may serve at most ${t.maxConsecutiveTerms} consecutive terms. ${t.incumbentName} is serving term ${t.terms} of ${t.maxConsecutiveTerms}.${t.mustSitOut ? ` ${t.incumbentName} must sit out the next race and may run again after one term out.` : ''}`;
