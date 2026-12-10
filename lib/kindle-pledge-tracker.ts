/** #1687 (docs politics/elections §9.1 Governing row, §9.4 Platform cards, ai-leadership §8.6 "Pledge Tracker"): the Kindle government read gains `pledgeTracker`, the sitting AI President's platform pledges,
 *  so the leader panel can list them under "Platform pledges". Flag HARIMU_KINDLE_PLEDGE_TRACKER_ENABLED (GRAY 126).
 *  Pledges only: nothing in the game records whether a pledge was kept or broken (and there is no Legitimacy stat), so there is no status. No new content: the pledges are the existing roster's
 *  (lib/primaries-rules.ts hopefuls, #307) and the cards are the existing catalog's (lib/kindle-parties.ts, #257).
 *  [ASSUMPTION, ruled on #1687] The sitting President is the winner of the latest closed presidential cycle, matched to the roster by stored name (slot ids are reused when a primary supplies a different nominee, #307),
 *  read with the #1612 reader (one civic_elections read). No closed cycle, no stored winner, a name not on the roster, or a pledge key not in the catalog: the snapshot is returned unchanged (same object, no key, no section).
 *  Flag off or any nation but Kindle: unchanged and nothing is read. Read-only: no write, no migration. */
import type { GameDatabase } from './database-contract';
import { flagOn } from './flag-pack.mjs';
import { readPresidentialTerms } from './kindle-term-limit.ts';
import { hopefuls } from './primaries-rules';
import { kindleParty, pledge } from './kindle-parties';

export const KINDLE_PLEDGE_TRACKER_FLAG = 'HARIMU_KINDLE_PLEDGE_TRACKER_ENABLED';
export const kindlePledgeTrackerEnabled = (env: unknown) => flagOn(env, KINDLE_PLEDGE_TRACKER_FLAG);

type RosterHopeful = { partyId: string; name: string; pledges: readonly string[] };
export type PledgeTracker = { presidentName: string; partyName: string; pledges: { key: string; card: string }[] };

/** The roster hopeful with this exact name, with each pledge key resolved to its catalog card, in roster order. Null when the name is not on the roster or any key is not in the catalog. */
export function platformPledgesOf(presidentName: string, roster: readonly RosterHopeful[] = hopefuls, cardOf: (key: string) => { card: string } | undefined = pledge): PledgeTracker | null {
  const hopeful = roster.find(candidate => candidate.name === presidentName);
  const party = hopeful && kindleParty(hopeful.partyId);
  if (!hopeful || !party) return null;
  const cards = hopeful.pledges.map(key => ({ key, card: cardOf(key)?.card }));
  return cards.every((entry): entry is { key: string; card: string } => typeof entry.card === 'string') ? { presidentName: hopeful.name, partyName: party.name, pledges: cards } : null;
}

export async function withPledgeTracker<T extends { nationId: string }>(db: GameDatabase, snapshot: T | null, env: unknown): Promise<T | (T & { pledgeTracker: PledgeTracker }) | null> {
  if (!snapshot || snapshot.nationId !== 'kindle' || !kindlePledgeTrackerEnabled(env)) return snapshot;
  const terms = await readPresidentialTerms(db);
  const tracker = terms ? platformPledgesOf(terms.incumbentName) : null;
  return tracker ? { ...snapshot, pledgeTracker: tracker } : snapshot;
}
