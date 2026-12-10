import { flagOn } from './flag-pack.mjs';

/** #994 Korund Standing from Plan medals (docs 12.11 step 3: over-fulfilment earns medals and Standing).
 *  Derived on read from the #737 medal total. No table, no migration, no write of citizens.standing.
 *  #1684: the docs §11.6 Korund ladder is Worker → Exemplary Worker → Party Member → Cadre (honorary). ARC on #1684 set the thresholds.
 *  One pinned table: 0 → Worker, 1–2 → Good standing, 3–7 → Exemplary Worker, 8–14 → Party Member, 15+ → Cadre (honorary).
 *  "Good standing" is kept from #994 (ARC on #1684). Plan medals only; honors only. Score is the medal total. */
export const korundStandingWorker = 'Worker';
export const korundStandingGood = 'Good standing';
export const korundStandingExemplary = 'Exemplary Worker';
/** §11.6 label text, verbatim (ARC on #1684). */
export const korundStandingPartyMember = 'Party Member';
export const korundStandingCadre = 'Cadre (honorary)';
/** Medal totals that flip the label. The two upper steps are ARC's thresholds on #1684. */
export const korundStandingGoodAt = 1;
export const korundStandingExemplaryAt = 3;
export const korundStandingPartyMemberAt = 8;
export const korundStandingCadreAt = 15;

export type KorundPlanStanding = { label: string; score: number; raised: boolean };

export function korundStandingLabel(medals: number): string {
  const total = Math.max(0, Math.floor(Number(medals)) || 0);
  if (total >= korundStandingCadreAt) return korundStandingCadre;
  if (total >= korundStandingPartyMemberAt) return korundStandingPartyMember;
  if (total >= korundStandingExemplaryAt) return korundStandingExemplary;
  if (total >= korundStandingGoodAt) return korundStandingGood;
  return korundStandingWorker;
}

/** Label for a #737 medal read. `raised` is true only when last week's medal crossed a threshold. Same input, same output. */
export function korundPlanStanding(medals: { total: number; lastWeek: boolean }): KorundPlanStanding {
  const total = Math.max(0, Math.floor(Number(medals?.total)) || 0);
  const label = korundStandingLabel(total);
  const previous = medals?.lastWeek && total > 0 ? korundStandingLabel(total - 1) : label;
  return { label, score: total, raised: previous !== label };
}

/** [ASSUMPTION] invented wording. The docs say over-fulfilment earns Standing and give no sentence. */
export const korundStandingCopy = {
  line: (label: string) => `Standing: ${label}`,
  raised: (label: string) => `Last week's Plan medal raised your Standing to ${label}.`,
} as const;

/** Both flags, exactly "true", including when they live in HARIMU_GRAY_PACK (#988). Standing also needs the #737 medals path. A direct string still wins. */
export const korundStandingEnabled = (env: unknown) => flagOn(env, 'HARIMU_KORUND_MEDALS_ENABLED') && flagOn(env, 'HARIMU_KORUND_STANDING_ENABLED');
