/** #1721: read-only Honors row on the Household panel. NEXT_PUBLIC_HARIMU_HOUSEHOLD_HONORS is HARIMU_UI_PACK index 85
 *  ("true" in preview, "false" in production). Only the exact string "true" enables it, and only while the Household panel is shown.
 *  A missing flag is off. The row is display-only: it never changes a gameplay number. */
export const HOUSEHOLD_HONORS_FLAG = 'NEXT_PUBLIC_HARIMU_HOUSEHOLD_HONORS';
export type HouseholdHonorSource = 'planMedals' | 'korundPlanStanding' | 'aurelleRank' | 'civicRank' | 'iVoted';
export type HouseholdHonor = { source: HouseholdHonorSource; nationId: string; label: string };

export function householdHonorsFlag(): string | undefined {
  try { return process.env.NEXT_PUBLIC_HARIMU_HOUSEHOLD_HONORS; }
  catch { return undefined; }
}
export function householdHonorsEnabled(value: string | undefined = householdHonorsFlag()): boolean {
  return value === 'true';
}
