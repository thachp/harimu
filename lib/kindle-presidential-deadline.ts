/** #1678 (docs politics/elections §9.1 Cycle and calendar, Voting row: "Days 116-119 (72 hours)"): the Kindle government read gains `presidentialDeadline: { nextAt }`, the next presidential vote open strictly after now,
 *  so the civic deadlines list (lib/government-deadlines.ts) can list it beside Ballot Night (the close) and the mid-term Assembly election (#1662). Flag HARIMU_KINDLE_PRESIDENTIAL_DEADLINE_ENABLED (GRAY 124).
 *  Pure: it reuses transitionCalendar (lib/election-calendars.ts, #918 / #936); no new schedule, no database read, no write. A label only.
 *  [ASSUMPTION, ruled on #1678] While the 72-hour vote window is running the date is the following cycle's open (120 days later); the running vote shows elsewhere (the ballot, Ballot Night).
 *  Flag off, any nation but Kindle, an unset or malformed cycle start, or a clock that gives no safe-integer date: the snapshot is returned unchanged (same object, no key). `nextAt` is UTC milliseconds. */
import { flagOn } from './flag-pack.mjs';
import { KINDLE_CALENDAR, transitionCalendar, type CalendarBindings } from './election-calendars.ts';

export const KINDLE_PRESIDENTIAL_DEADLINE_FLAG = 'HARIMU_KINDLE_PRESIDENTIAL_DEADLINE_ENABLED';
export const kindlePresidentialDeadlineEnabled = (env: unknown) => flagOn(env, KINDLE_PRESIDENTIAL_DEADLINE_FLAG);

export type PresidentialDeadline = { nextAt: number };

/** The next presidential vote open strictly after `nowSeconds`, in UTC ms, or null. transitionCalendar gives the first open at or after now, so at the open instant itself the following cycle is next. */
export function presidentialDeadlineAt(env: unknown, nowSeconds: number): number | null {
  const table = transitionCalendar(env as CalendarBindings, nowSeconds); // held for an unset or malformed cycle start and for a clock that is not a safe integer (#1643)
  if (table.status !== 'scheduled') return null;
  const at = table.kindle.nextPresidentialAt;
  const next = at > nowSeconds ? at : at + KINDLE_CALENDAR.cycleDays * 86_400;
  return Number.isSafeInteger(next * 1000) ? next * 1000 : null;
}

export function withPresidentialDeadline<T extends { nationId: string }>(snapshot: T | null, env: unknown, nowSeconds: number): T | (T & { presidentialDeadline: PresidentialDeadline }) | null {
  if (!snapshot || snapshot.nationId !== 'kindle' || !kindlePresidentialDeadlineEnabled(env)) return snapshot;
  const nextAt = presidentialDeadlineAt(env, nowSeconds);
  return nextAt === null ? snapshot : { ...snapshot, presidentialDeadline: { nextAt } };
}
