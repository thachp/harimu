/** #1703 (docs politics/elections §9.4 AI parties, ai-leadership §8.8; follow-up to #831 and #1687): the Kindle government read gains `partyPlankRanking`, the sitting AI President's party's up-voted planks,
 *  so the leader panel can list them under "Party plank up-votes". Flag HARIMU_KINDLE_PARTY_PLANK_RANKING_ENABLED (GRAY 127), and also only while HARIMU_PLANK_VOTES_ENABLED is on (ARC A3).
 *  [ASSUMPTION, ruled on #1703] The party is the sitting President's (latest closed presidential cycle winner, matched to the roster by stored name, the #1612 reader as in #1687), not the viewer's.
 *  Planks are catalog pledges with at least one up-vote from a CURRENT member of that party (the #831 join), most votes first then catalog order, at most 5. Counts only, no voters.
 *  No closed cycle, no roster match or no up-voted plank: the snapshot is returned unchanged (same object, no key, no section). Either flag off or any nation but Kindle: unchanged and nothing is read.
 *  Read-only: no write, no migration. */
import type { GameDatabase } from './database-contract';
import { flagOn } from './flag-pack.mjs';
import { kindleParty, pledgeCatalog } from './kindle-parties.ts';
import { readPresidentialTerms } from './kindle-term-limit.ts';
import { plankVotesFlagOn } from './plank-votes-rules.ts';
import { hopefuls } from './primaries-rules.ts';

export const KINDLE_PARTY_PLANK_RANKING_FLAG = 'HARIMU_KINDLE_PARTY_PLANK_RANKING_ENABLED';
export const partyPlankRankingEnabled = (env: unknown) => flagOn(env, KINDLE_PARTY_PLANK_RANKING_FLAG) && plankVotesFlagOn(env);
export const partyPlankCap = 5;

export type PartyPlankRanking = { partyName: string; planks: { key: string; card: string; votes: number }[] };

/** Catalog planks with at least one up-vote, most votes first then catalog order, at most partyPlankCap. A key that is not in the catalog is dropped. */
export function rankPlanks(counts: readonly { pledge_key: string; n: number }[], catalog: readonly { key: string; card: string }[] = pledgeCatalog) {
  return catalog.map((plank, order) => ({ key: plank.key, card: plank.card, votes: Number(counts.find(count => count.pledge_key === plank.key)?.n ?? 0), order }))
    .filter(plank => plank.votes > 0)
    .sort((a, b) => b.votes - a.votes || a.order - b.order)
    .slice(0, partyPlankCap)
    .map(({ key, card, votes }) => ({ key, card, votes }));
}

export async function withPartyPlankRanking<T extends { nationId: string }>(db: GameDatabase, snapshot: T | null, env: unknown): Promise<T | (T & { partyPlankRanking: PartyPlankRanking }) | null> {
  if (!snapshot || snapshot.nationId !== 'kindle' || !partyPlankRankingEnabled(env)) return snapshot;
  const terms = await readPresidentialTerms(db);
  const hopeful = terms ? hopefuls.find(candidate => candidate.name === terms.incumbentName) : undefined;
  const party = hopeful && kindleParty(hopeful.partyId);
  if (!party) return snapshot;
  const counts = (await db.prepare(`SELECT v.pledge_key, COUNT(*) AS n FROM party_plank_votes v JOIN party_members m ON m.clerk_user_id=v.clerk_user_id AND m.party_id=v.party_id
    WHERE v.party_id=? GROUP BY v.pledge_key`).bind(party.id).all<{ pledge_key: string; n: number }>()).results ?? [];
  const planks = rankPlanks(counts);
  return planks.length ? { ...snapshot, partyPlankRanking: { partyName: party.name, planks } } : snapshot;
}
