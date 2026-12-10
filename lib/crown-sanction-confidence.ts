import type { GameDatabase } from './database-contract.ts';
import { isMissingRelation } from './db-errors.ts';
import { flagOn } from './flag-pack.mjs';

/** #1700 (docs §12.4 "Currency Confidence … falls with … sanctions"): Aurelle's Crown Currency Confidence loses points for embargoes and targeted goods sanctions
 *  that are in force AGAINST Aurelle, as of `at` (imposed_at ≤ at, and lifted_at is null or > at), derived on read like #1515's lost wars. Read-only; no write, no migration.
 *  GATES (ARC on #1700): the dedicated flag HARIMU_CROWN_CONFIDENCE_SANCTIONS_ENABLED (GRAY 128) ANDed with HARIMU_CROWN_DEBASEMENT_ENABLED and, per measure, with that
 *  measure's own flag (HARIMU_EMBARGO_ENABLED for embargoes, HARIMU_TARGETED_SANCTIONS_ENABLED for targeted sanctions). One predicate per measure, used both to decide what
 *  is read and what is counted, so the overlap below follows exactly the embargoes this term counts.
 *  OVERLAP (ARC on #1700, option B, mirroring #1689): a targeted sanction counts 0 when an embargo this term is counting covers the same pair. Only embargoes against Aurelle
 *  are counted here, so the covering embargo is the one Aurelle's counterpart imposed on Aurelle; an embargo Aurelle imposes on the counterpart is not counted here and does not
 *  zero the sanction (a pair is never charged by neither). Missing tables count 0. */
export const CROWN_SANCTION_CONFIDENCE_FLAG = 'HARIMU_CROWN_CONFIDENCE_SANCTIONS_ENABLED';
export type CrownSanctionConfidenceGates = { embargoes: boolean; sanctions: boolean };

export const crownEmbargoConfidenceCounted = (env: unknown): boolean =>
  flagOn(env, CROWN_SANCTION_CONFIDENCE_FLAG) && flagOn(env, 'HARIMU_CROWN_DEBASEMENT_ENABLED') && flagOn(env, 'HARIMU_EMBARGO_ENABLED');
export const crownTargetedSanctionConfidenceCounted = (env: unknown): boolean =>
  flagOn(env, CROWN_SANCTION_CONFIDENCE_FLAG) && flagOn(env, 'HARIMU_CROWN_DEBASEMENT_ENABLED') && flagOn(env, 'HARIMU_TARGETED_SANCTIONS_ENABLED');
/** The gates for one read, or undefined when neither measure is counted (so the reads stay byte-identical and make no extra query). */
export function crownSanctionConfidenceGates(env: unknown): CrownSanctionConfidenceGates | undefined {
  const embargoes = crownEmbargoConfidenceCounted(env), sanctions = crownTargetedSanctionConfidenceCounted(env);
  return embargoes || sanctions ? { embargoes, sanctions } : undefined;
}

const embargoesSql = "SELECT actor_nation FROM embargoes WHERE target_nation='aurelle' AND imposed_at<=? AND (lifted_at IS NULL OR lifted_at>?)";
const sanctionsSql = "SELECT actor_nation FROM goods_sanctions WHERE target_nation='aurelle' AND imposed_at<=? AND (lifted_at IS NULL OR lifted_at>?)";
async function actors(db: GameDatabase, sql: string, at: number): Promise<string[]> {
  try { return ((await db.prepare(sql).bind(at, at).all<{ actor_nation: string }>()).results ?? []).map((row) => String(row.actor_nation)); } catch (error) { if (isMissingRelation(error)) return []; throw error; }
}

export type CrownSanctionCounts = { embargoes: number; sanctions: number };
/** In-force measures against Aurelle as of `at`. A measure whose gate is off is not read. A targeted sanction counts 0 when an embargo counted here covers its pair. */
export async function readCrownSanctionCounts(db: GameDatabase, at: number, gates: CrownSanctionConfidenceGates): Promise<CrownSanctionCounts> {
  const [embargoActors, sanctionActors] = await Promise.all([
    gates.embargoes ? actors(db, embargoesSql, at) : Promise.resolve([] as string[]),
    gates.sanctions ? actors(db, sanctionsSql, at) : Promise.resolve([] as string[]),
  ]);
  const covered = new Set(embargoActors);
  return { embargoes: embargoActors.length, sanctions: sanctionActors.filter((actor) => !covered.has(actor)).length };
}
