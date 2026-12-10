/** #1655 (docs politics/elections §9.1 Cycle and calendar, Voting row: "Days 116-119 (72 hours)"): the Kindle presidential vote opens on world day 30 and every 120 days after (lib/election-calendars.ts, #918 / #936).
 *  Flag HARIMU_KINDLE_PRESIDENTIAL_NEXT_OPEN_ENABLED (GRAY 121) adds `nextOpen: { at, line, proposal: true }` to the presidential ballot snapshot (GET and the POST responses that share the route's published()) while it is waiting or closed.
 *  Pure: it reuses presidentialWindow / transitionCalendar and adds no schedule, no database read and no write. A label only.
 *  Flag off, an open ballot, a running vote window (even while the snapshot says waiting, e.g. a pending primary), or an unset / malformed cycle start: the snapshot is returned unchanged (same object, no key).
 *  `at` is UTC milliseconds and the line is UTC, formatted like the #1639 and #1644 lines. A clock that is not a safe integer gives no key (#1643). */
import { flagOn } from './flag-pack.mjs';
import { presidentialWindow, transitionCalendar, type CalendarBindings } from './election-calendars.ts';

export const KINDLE_PRESIDENTIAL_NEXT_OPEN_FLAG = 'HARIMU_KINDLE_PRESIDENTIAL_NEXT_OPEN_ENABLED';
export const kindlePresidentialNextOpenEnabled = (env: unknown) => flagOn(env, KINDLE_PRESIDENTIAL_NEXT_OPEN_FLAG);

export type PresidentialNextOpen = { at: number; line: string; proposal: true };

/** proposal: true (new wording). The only number is the derived date; "presidential vote" is the docs' own name for the Voting phase. */
export const presidentialNextOpenLine = (atMs: number) => `The next presidential vote opens ${new Date(atMs).toISOString().slice(0, 16).replace('T', ' ')} UTC.`;

/** The next vote open after `nowSeconds`, in epoch seconds, or null: held or malformed cycle start, a bad clock, or a vote window that is running now. Before day 30 it is the founding open. */
export function nextPresidentialOpen(env: unknown, nowSeconds: number): number | null { // both calendar helpers refuse a clock that is not a safe integer (#1643)
  const calendar = env as CalendarBindings;
  if (presidentialWindow(calendar, nowSeconds) !== null) return null;
  const table = transitionCalendar(calendar, nowSeconds);
  if (table.status !== 'scheduled') return null;
  const at = table.kindle.nextPresidentialAt;
  return Number.isSafeInteger(at) && Number.isSafeInteger(at * 1000) ? at : null; // a running window (the only case where at == now) returned null above
}

export function withPresidentialNextOpen<T extends { status: string }>(snapshot: T, env: unknown, nowSeconds: number): T | (T & { nextOpen: PresidentialNextOpen }) {
  if (!kindlePresidentialNextOpenEnabled(env) || (snapshot.status !== 'waiting' && snapshot.status !== 'closed')) return snapshot;
  const seconds = nextPresidentialOpen(env, nowSeconds);
  if (seconds === null) return snapshot;
  const at = seconds * 1000;
  return { ...snapshot, nextOpen: { at, line: presidentialNextOpenLine(at), proposal: true as const } };
}
