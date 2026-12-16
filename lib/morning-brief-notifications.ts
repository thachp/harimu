/** #1681 (docs §11.2: the Morning brief lists "notifications (bills, rations, ballots, petitions)"): the Kindle Notifications section.
 *  ARC on #1681: flag HARIMU_KINDLE_BRIEF_NOTIFICATIONS_ENABLED (GRAY 125, preview true, prod false), Kindle only, existing brief strings, no new endpoint.
 *  It reads state the page already holds from the citizen snapshot (collectivePetitions, election), so it makes no request of its own.
 *  Petitions: status 'collecting', not already signed by this citizen, newest first, at most 3. Ballot: the presidential election while it is open,
 *  privacyReady and not yet voted.
 *  #1683: the Assembly mid-term ballot joins that list while HARIMU_KINDLE_BRIEF_ASSEMBLY_BALLOT_ENABLED is on, from the citizen snapshot's
 *  read-only assembly key, and only when that read is open, privacyReady and not yet voted. The heading is the Assembly panel's existing title.
 *  That flag off, another nation, or a missing read adds no item. Notifications flag off: the page never calls this, so the brief renders exactly as before. */
import { flagOn } from './flag-pack.mjs';
import type { GameDatabase } from './database-contract';

export const BRIEF_NOTIFICATIONS_FLAG = 'HARIMU_KINDLE_BRIEF_NOTIFICATIONS_ENABLED';
export const briefNotificationsEnabled = (env: unknown) => flagOn(env, BRIEF_NOTIFICATIONS_FLAG);
/** #1683: the Assembly mid-term ballot in the same Notifications section. Its own flag, not GRAY 125. */
export const BRIEF_ASSEMBLY_BALLOT_FLAG = 'HARIMU_KINDLE_BRIEF_ASSEMBLY_BALLOT_ENABLED';
export const briefAssemblyBallotEnabled = (env: unknown) => flagOn(env, BRIEF_ASSEMBLY_BALLOT_FLAG);
/** The Assembly panel heading: ballotExplainer.title, the h3 in app/assembly-ballot.tsx. The #1683 test pins this to that source. */
export const briefAssemblyBallotTitle = 'The mid-term Assembly election';
export const briefPetitionCap = 3;
/** The existing scene-panel label for the presidential ballot (app/scene-panels-v2.tsx). */
export const briefBallotTitle = 'Presidential election · PoC';

type BriefPetition = { id: string; title: string; status: string; signed: boolean; createdAt: number };
type BriefElection = { id: string; status: string; privacyReady: boolean; voted: boolean };
/** #1683: the fields the brief reads off the citizen snapshot's assembly key. A failed or missing read is null. */
export type BriefAssemblySnapshot = { id: string; status: string; privacyReady: boolean; voted: boolean };

/** Items for morningBriefSections' `petitions` and `ballots`. Empty for any nation but Kindle; a source that did not load (null) adds nothing and leaves the other alone. */
export function briefNotifications(input: { nationId?: string | null; petitions?: { petitions: readonly BriefPetition[] } | null; briefPetitions?: readonly { id: string; title: string }[] | null; election?: BriefElection | null; assemblyEnabled?: boolean; assembly?: BriefAssemblySnapshot | null }) {
  if (input.nationId !== 'kindle') return { petitions: [], ballots: [] };
  // #1694: the snapshot's own list is already filtered in SQL (collecting, not signed, newest 3), so it is used as is; without it the #1681 filter of the shared list applies.
  const petitions = input.briefPetitions ? input.briefPetitions.slice(0, briefPetitionCap).map((p) => ({ id: p.id, title: p.title })) : (input.petitions?.petitions ?? [])
    .filter((p) => p.status === 'collecting' && !p.signed)
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, briefPetitionCap)
    .map((p) => ({ id: p.id, title: p.title }));
  const e = input.election;
  const presidential = e && e.status === 'open' && e.privacyReady === true && e.voted === false ? [{ id: e.id, title: briefBallotTitle }] : [];
  // #1683: flag off passes nothing (the presidential item is unchanged). Open, privacy ready, and not yet voted, or no item.
  const a = input.assemblyEnabled === true ? input.assembly : null;
  const assembly = a && a.status === 'open' && a.privacyReady === true && a.voted === false ? [{ id: a.id, title: briefAssemblyBallotTitle }] : [];
  return { petitions, ballots: [...presidential, ...assembly] };
}

/** #1694 (`QA1` nit on #1686): the shared petitions read stops at the newest 50, so filtering it in code can miss older unsigned petitions.
 *  This read applies the same "collecting" and "not signed by this citizen" conditions in SQL and takes the newest 3, so the brief's list is not capped before the filter.
 *  Collecting, as the code derives it: no response, the threshold not reached, and not expired. The caller runs it only for a Kindle citizen with the flag on, so flag off adds no query. */
export const briefPetitionsSql = `SELECT p.id, p.title FROM civic_petitions p
 WHERE p.nation_id = 'kindle' AND p.response_text IS NULL AND p.reached_at IS NULL AND p.expires_at > ?
 AND NOT EXISTS (SELECT 1 FROM civic_petition_signatures s WHERE s.petition_id = p.id AND s.clerk_user_id = ?)
 ORDER BY p.created_at DESC, p.id LIMIT ?`;
export async function readBriefPetitions(db: GameDatabase, userId: string, now: number): Promise<{ id: string; title: string }[]> {
  return (await db.prepare(briefPetitionsSql).bind(now, userId, briefPetitionCap).all<{ id: string; title: string }>()).results.map((p) => ({ id: p.id, title: p.title }));
}

/** #1698 (ARC A2): after a successful sign, drop that petition from the brief's own list. Local only: no refetch, and no lookup in the panel's newest-50 list. Null stays null. */
export function dropSignedBriefPetition<T extends { id: string }>(list: readonly T[] | null, petitionId: string): T[] | null {
  return list === null ? null : list.filter((p) => p.id !== petitionId);
}

/** #1710 (ARC ruling 7588542643): a full citizen GET that started before a sign can resolve after it. Signing cannot be undone, so a snapshot's briefPetitions list is
 *  filtered through the ids signed this session (page-local set, cleared on the citizen reset path). Null stays null; an unchanged list keeps its reference. */
export function filterSignedBriefPetitions<T extends { id: string }>(list: T[] | null, signedIds: ReadonlySet<string>): T[] | null {
  if (list === null || signedIds.size === 0) return list;
  const kept = list.filter((p) => !signedIds.has(p.id));
  return kept.length === list.length ? list : kept;
}
