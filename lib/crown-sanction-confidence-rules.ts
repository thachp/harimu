/** #1700 [ARC on #1700, citing docs §12.4 "Currency Confidence … falls with … sanctions"]: each in-force embargo against Aurelle costs this many Confidence points. */
export const SANCTION_EMBARGO_CONFIDENCE_DROP = 5;
/** #1700 [ARC on #1700]: each in-force targeted goods sanction against Aurelle costs this many Confidence points. */
export const SANCTION_TARGETED_CONFIDENCE_DROP = 3;
/** #1700 [ARC on #1700]: the combined sanctions term is capped at this many points (applied as −cap). Separate from the −30 cap on lost wars (#1515). */
export const SANCTION_CONFIDENCE_CAP = 15;

const count = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0;

/** The sanctions term: −5 per embargo against Aurelle, −3 per targeted goods sanction against Aurelle, capped at −15, never positive. Missing or invalid counts contribute 0. */
export function crownSanctionConfidencePoints(counts: { embargoes?: number; sanctions?: number } = {}): number {
  const raw = count(counts.embargoes) * SANCTION_EMBARGO_CONFIDENCE_DROP + count(counts.sanctions) * SANCTION_TARGETED_CONFIDENCE_DROP;
  return -Math.min(SANCTION_CONFIDENCE_CAP, raw) || 0;
}

/** Confidence minus the sanctions term, clamped to 0–100 and never raised. */
export function crownConfidenceWithSanctions(confidence: number, counts: { embargoes?: number; sanctions?: number } = {}): number {
  const raw = Math.round(Number(confidence));
  const base = Number.isFinite(raw) ? Math.max(0, Math.min(100, raw)) : 100;
  return Math.max(0, base + crownSanctionConfidencePoints(counts));
}
