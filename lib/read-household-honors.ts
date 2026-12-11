/** #1721: honors for the citizen's own nation, derived on read from the existing honor reads.
 *  Calls a source only when that source's own flag is on. Does not copy thresholds. No writes, no new table.
 *  Hoarvale Honors List Day is a date, not an honor, and is not listed. Other nations have no honor source. */
import type { GameDatabase } from './database-contract';
import { flagOn } from './flag-pack.mjs';
import { readMedals, korundMedalWeek } from './korund';
import { korundMedalCopy } from './korund-coupons';
import { korundPlanStanding } from './korund-standing-rules';
import { readAurelleRank } from './aurelle-rank';
import { AURELLE_RANKS_FLAG } from './aurelle-rank-rules';
import { readCivicRank } from './civic-rank';
import { civicRankFlagOn } from './civic-rank-rules';
import { iVotedBadgeName, iVotedFlagOn, readIVoted } from './i-voted';
import type { HouseholdHonor } from './household-honors';

export async function readHouseholdHonors(db: GameDatabase, userId: string, nationId: string | null | undefined, env: unknown, now: number): Promise<HouseholdHonor[]> {
  if (nationId === 'korund' && flagOn(env, 'HARIMU_KORUND_MEDALS_ENABLED')) {
    const week = await korundMedalWeek(db, now);
    const medals = await readMedals(db, userId, week.start, week.number);
    const honors: HouseholdHonor[] = [{ source: 'planMedals', nationId, label: korundMedalCopy.count(medals.total) }];
    if (flagOn(env, 'HARIMU_KORUND_STANDING_ENABLED')) honors.push({ source: 'korundPlanStanding', nationId, label: korundPlanStanding(medals).label });
    return honors;
  }
  if (nationId === 'aurelle' && flagOn(env, AURELLE_RANKS_FLAG)) {
    const rank = await readAurelleRank(db, userId, nationId);
    return rank ? [{ source: 'aurelleRank', nationId, label: rank.rank }] : [];
  }
  if (nationId !== 'kindle') return [];
  const honors: HouseholdHonor[] = [];
  if (civicRankFlagOn(env)) {
    const rank = await readCivicRank(db, userId, nationId);
    if (rank) honors.push({ source: 'civicRank', nationId, label: rank.rank });
  }
  if (iVotedFlagOn(env)) {
    const newest = (await readIVoted(db, userId))[0];
    if (newest) honors.push({ source: 'iVoted', nationId, label: iVotedBadgeName });
  }
  return honors;
}
