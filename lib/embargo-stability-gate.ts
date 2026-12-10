import { flagOn } from './flag-pack.mjs';

/** #1526 gate (and #1689 follow-up ruling, ARC 7583478514): the one predicate for "the #1526 embargo Stability term is charging this tick".
 *  It is on only while both HARIMU_EMBARGO_STABILITY_ENABLED and HARIMU_EMBARGO_ENABLED are on. lib/world-simulation.ts reads the embargoes only while it
 *  is true, and lib/sanction-stability.ts treats an embargo as covering a pair only while it is true, so a pair is never charged by neither term. */
export const embargoStabilityTermCharging = (env: unknown): boolean => flagOn(env, 'HARIMU_EMBARGO_STABILITY_ENABLED') && flagOn(env, 'HARIMU_EMBARGO_ENABLED');
