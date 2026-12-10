import type { GameDatabase } from './database-contract.ts';
import { isMissingRelation } from './db-errors.ts';

/** #1689: in-force targeted goods sanction counts as of `at` (imposed_at ≤ at, and lifted_at is null or > at), the same as-of rule as #1526's readEmbargoStabilityAt.
 *  [ARC on #1689] A sanction counts 0 for a pair that has an in-force embargo at the same instant (either direction), because the embargo already covers all trade.
 *  Missing goods_sanctions returns null so the Stability step adds no term; a missing embargoes table means no embargo covers any pair. Read-only; never writes either table. */
const sanctionsSql = 'SELECT actor_nation,target_nation FROM goods_sanctions WHERE imposed_at<=? AND (lifted_at IS NULL OR lifted_at>?)';
const embargoesSql = 'SELECT actor_nation,target_nation FROM embargoes WHERE imposed_at<=? AND (lifted_at IS NULL OR lifted_at>?)';
const nations = ['kindle', 'korund', 'aurelle'] as const;
export type SanctionStabilityNation = typeof nations[number];
export type SanctionStabilityCounts = { sanctionsAgainstUs: number; sanctionsWeImpose: number };
export type SanctionStabilityMap = Record<SanctionStabilityNation, SanctionStabilityCounts>;
type PairRow = { actor_nation: string; target_nation: string };

const isNation = (value: string): value is SanctionStabilityNation => (nations as readonly string[]).includes(value);
const empty = (): SanctionStabilityMap => Object.fromEntries(nations.map((id) => [id, { sanctionsAgainstUs: 0, sanctionsWeImpose: 0 }])) as SanctionStabilityMap;
const pairOf = (row: PairRow) => [row.actor_nation, row.target_nation].sort().join(':');

async function readEmbargoPairs(db: GameDatabase, at: number): Promise<PairRow[]> {
  try { return (await db.prepare(embargoesSql).bind(at, at).all<PairRow>()).results ?? []; } catch (error) { if (isMissingRelation(error)) return []; throw error; }
}

export async function readSanctionStabilityAt(db: GameDatabase, at: number): Promise<SanctionStabilityMap | null> {
  try {
    const [sanctions, embargoes] = await Promise.all([
      db.prepare(sanctionsSql).bind(at, at).all<PairRow>(),
      readEmbargoPairs(db, at),
    ]);
    const covered = new Set(embargoes.map(pairOf));
    const counts = empty();
    for (const row of sanctions.results ?? []) {
      if (covered.has(pairOf(row))) continue;
      if (isNation(row.target_nation)) counts[row.target_nation].sanctionsAgainstUs += 1;
      if (isNation(row.actor_nation)) counts[row.actor_nation].sanctionsWeImpose += 1;
    }
    return counts;
  } catch (error) {
    if (isMissingRelation(error)) return null;
    throw error;
  }
}
