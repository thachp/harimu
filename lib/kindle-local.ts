/** #1613 (docs world/nations/kindle-republic "Gameplay hooks", Assimilation: a newcomer counts as "local" after one election cycle [PROPOSAL]; politics/elections 9.1 cycle = 120 real days).
 *  HARIMU_KINDLE_LOCAL_ENABLED (GRAY 118, preview "true", production "false"); no migration. A visible honor only: no office, vote weight, price or speech bonus.
 *  Pure: tenure is `citizens.created_at` (already on the profile row, the #1564 clock), so there is no extra read. One election cycle is KINDLE_PRESIDENTIAL_TERM_DAYS.
 *  Off, or any nation but Kindle: false, and `created_at` is not even parsed. A missing, unparsable or future `created_at` is not local (fails closed). All wording is new: proposal. */
import { flagOn } from './flag-pack.mjs';
import { KINDLE_PRESIDENTIAL_TERM_DAYS } from './kindle-election.ts';

export const KINDLE_LOCAL_FLAG = 'HARIMU_KINDLE_LOCAL_ENABLED';
export const KINDLE_LOCAL_DAYS = KINDLE_PRESIDENTIAL_TERM_DAYS;
export const kindleLocalEnabled = (env: unknown) => flagOn(env, KINDLE_LOCAL_FLAG);

/** True once the enrollment is at least one full cycle old (inclusive at exactly 120 x 86,400 s). */
export function kindleLocal(enrolledAt: string | null | undefined, nowSeconds: number): boolean {
  const enrolled = typeof enrolledAt === 'string' ? Date.parse(enrolledAt) : Number.NaN;
  if (!Number.isFinite(nowSeconds)) return false; // an unparsable `enrolled` is NaN, and NaN never compares >=
  return nowSeconds * 1000 - enrolled >= KINDLE_LOCAL_DAYS * 86_400_000;
}
/** The one gate the route uses: flag on, Kindle citizen, local. */
export const kindleLocalApplies = (env: unknown, nationId: string | null | undefined, enrolledAt: string | null | undefined, nowSeconds: number) =>
  kindleLocalEnabled(env) && nationId === 'kindle' && kindleLocal(enrolledAt, nowSeconds);

export const kindleLocalCopy = { proposal: true as const, line: 'Local: you have lived in the Republic for a full election cycle.', note: 'An honor of the Republic. It grants no office or vote weight.' };
