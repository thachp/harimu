/** #1689 [ARC on #1689, citing docs §13.3 Feedback]: each in-force targeted goods sanction (#601) against a nation costs this many Stability points. */
export const SANCTION_TARGET_STABILITY_DROP = 2;
/** #1689 [ARC on #1689, citing docs §13.3 Feedback: "lost exports"]: each in-force targeted goods sanction a nation imposes costs this many Stability points. */
export const SANCTION_SANCTIONER_STABILITY_DROP = 1;
/** #1689 [ARC on #1689]: the combined targeted-sanction Stability term is capped at this many points (applied as −cap) and never positive. Separate from the #1526 embargo cap. */
export const SANCTION_STABILITY_CAP = 4;

const count = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0;
const minus = (n: number) => `−${n}`;

/** Target −2 per targeted sanction against us, sanctioner −1 per targeted sanction we impose, total capped at −4, never raised. Missing/invalid counts contribute 0. */
export function sanctionStabilityPoints(counts: { sanctionsAgainstUs?: number; sanctionsWeImpose?: number } = {}): number {
  const against = count(counts.sanctionsAgainstUs);
  const impose = count(counts.sanctionsWeImpose);
  const raw = against * SANCTION_TARGET_STABILITY_DROP + impose * SANCTION_SANCTIONER_STABILITY_DROP;
  return -Math.min(SANCTION_STABILITY_CAP, raw) || 0;
}

/** Combined breakdown copy (proposal: true). Empty when the term is 0. */
export function sanctionStabilityDetail(counts: { sanctionsAgainstUs?: number; sanctionsWeImpose?: number } = {}): string {
  const against = count(counts.sanctionsAgainstUs);
  const impose = count(counts.sanctionsWeImpose);
  const points = sanctionStabilityPoints({ sanctionsAgainstUs: against, sanctionsWeImpose: impose });
  if (points === 0) return '';
  const parts: string[] = [];
  if (against > 0) parts.push(`Targeted sanctions: ${minus(against * SANCTION_TARGET_STABILITY_DROP)}`);
  if (impose > 0) parts.push(`Lost exports (our sanctions): ${minus(impose * SANCTION_SANCTIONER_STABILITY_DROP)}`);
  const raw = -(against * SANCTION_TARGET_STABILITY_DROP + impose * SANCTION_SANCTIONER_STABILITY_DROP);
  if (raw < points) parts.push(`capped at ${minus(SANCTION_STABILITY_CAP)}`);
  return parts.join('; ');
}
