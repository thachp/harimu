/** #1681 (docs §11.2: the Morning brief lists "notifications (bills, rations, ballots, petitions)"): the Kindle Notifications section.
 *  ARC on #1681: flag HARIMU_KINDLE_BRIEF_NOTIFICATIONS_ENABLED (GRAY 125, preview true, prod false), Kindle only, existing brief strings, no new endpoint.
 *  It reads state the page already holds from the citizen snapshot (collectivePetitions, election), so it makes no request of its own.
 *  Petitions: status 'collecting', not already signed by this citizen, newest first, at most 3. Ballot: the presidential election while it is open,
 *  privacyReady and not yet voted. The Assembly mid-term ballot is not here: neither the snapshot nor GET /api/election carries it (see the #1681 follow-up).
 *  Flag off: the page never calls this, so the brief renders exactly as before. */
import { flagOn } from './flag-pack.mjs';

export const BRIEF_NOTIFICATIONS_FLAG = 'HARIMU_KINDLE_BRIEF_NOTIFICATIONS_ENABLED';
export const briefNotificationsEnabled = (env: unknown) => flagOn(env, BRIEF_NOTIFICATIONS_FLAG);
export const briefPetitionCap = 3;
/** The existing scene-panel label for the presidential ballot (app/scene-panels-v2.tsx). */
export const briefBallotTitle = 'Presidential election · PoC';

type BriefPetition = { id: string; title: string; status: string; signed: boolean; createdAt: number };
type BriefElection = { id: string; status: string; privacyReady: boolean; voted: boolean };

/** Items for morningBriefSections' `petitions` and `ballots`. Empty for any nation but Kindle; a source that did not load (null) adds nothing and leaves the other alone. */
export function briefNotifications(input: { nationId?: string | null; petitions?: { petitions: readonly BriefPetition[] } | null; election?: BriefElection | null }) {
  if (input.nationId !== 'kindle') return { petitions: [], ballots: [] };
  const petitions = (input.petitions?.petitions ?? [])
    .filter((p) => p.status === 'collecting' && !p.signed)
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, briefPetitionCap)
    .map((p) => ({ id: p.id, title: p.title }));
  const e = input.election;
  const ballots = e && e.status === 'open' && e.privacyReady === true && e.voted === false ? [{ id: e.id, title: briefBallotTitle }] : [];
  return { petitions, ballots };
}
