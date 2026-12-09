/** #1626: Chairman's Birthday ceremony on the #1147 clock (docs §7.4 holidays: "Chairman's Birthday").
 *  Derive on read from the #1147 instants, same UTC-day window as #1616 / #1608. No new clock, flag, table, or copy.
 *  ARC ruling: title is the docs holiday name "Chairman's Birthday" with no body sentence (the #209 festival catalog line is not used).
 *  Ceremony only: no medal, award, spending, portrait, or named Chairman. Quotas, medals, Standing, Stability and plan math stay unchanged. */
import { KORUND_CHAIRMAN_BIRTHDAY_CYCLE_MS, korundNextChairmanBirthdayAt } from './korund-chairman-birthday.ts';
import { utcDayStartMs } from './korund-production-drive.ts';

export const CHAIRMAN_BIRTHDAY_TITLE = "Chairman's Birthday" as const;

export function korundChairmanBirthdayAtOrBefore(nowMs: number): number {
  return korundNextChairmanBirthdayAt(nowMs) - KORUND_CHAIRMAN_BIRTHDAY_CYCLE_MS;
}

export function korundChairmanBirthdayDayAt(nowMs: number): number | null {
  const now = Number.isFinite(nowMs) ? Math.trunc(nowMs) : 0;
  if (!Number.isFinite(nowMs)) return null; // #1643 non-finite clock: no ceremony
  const day = utcDayStartMs(now);
  const last = korundChairmanBirthdayAtOrBefore(now);
  const next = korundNextChairmanBirthdayAt(now);
  if (utcDayStartMs(last) === day) return last;
  if (utcDayStartMs(next) === day) return next;
  return null;
}

export type ChairmanBirthdayView = { birthdayAt: number; title: string };

export function readChairmanBirthday(nowMs: number): ChairmanBirthdayView | null {
  const birthdayAt = korundChairmanBirthdayDayAt(nowMs);
  return birthdayAt === null ? null : { birthdayAt, title: CHAIRMAN_BIRTHDAY_TITLE };
}

/** Edition item: title only. `text` is the empty string because NewsItem requires it. `source: 'system'` so the item is not labeled a State Media template. */
export function chairmanBirthdayNewsItems(nowMs: number) {
  const birthdayAt = korundChairmanBirthdayDayAt(nowMs);
  if (birthdayAt === null) return [];
  return [{ id: `korund:chairman-birthday:${birthdayAt}`, title: CHAIRMAN_BIRTHDAY_TITLE, text: '', occurredAt: birthdayAt, source: 'system' as const }];
}
