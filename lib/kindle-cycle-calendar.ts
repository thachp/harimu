/** #1720 (docs politics/elections §9.1 Cycle and calendar: Candidacy days 90-97, Primaries days 97-101, Campaign days 101-116): the Kindle government read gains `cycleCalendar`,
 *  the next start of Candidacy, Primaries and Campaign, so the civic deadlines list (lib/government-deadlines.ts) can list "Candidacy opens", "Primaries open" and "Campaign begins".
 *  Flag HARIMU_KINDLE_CYCLE_CALENDAR_ENABLED (GRAY 130). Pure and display only: it reuses the #1639 phase table (lib/kindle-cycle-phase.ts) and the same HARIMU_KINDLE_CYCLE_START_AT anchor,
 *  reads nothing and writes nothing. It opens no primary and moves no schedule (the primary still opens by its own trigger, #307).
 *  [ASSUMPTION, ruled on #1720] Each date is the next start strictly after now, in UTC milliseconds: while a phase runs, its own row shows the following cycle's start (120 days later). Rows are in cycle order
 *  (Candidacy, Primaries, Campaign), not sorted by date. Flag off, any nation but Kindle, or a held, malformed or not-yet-reached anchor or an unsafe instant: the snapshot is returned unchanged (same object, no key). */
import { flagOn } from './flag-pack.mjs';
import { kindleCycleStartAt } from './election-calendars.ts';
import { KINDLE_CYCLE_PHASES, kindleCyclePhase } from './kindle-cycle-phase.ts';

export const KINDLE_CYCLE_CALENDAR_FLAG = 'HARIMU_KINDLE_CYCLE_CALENDAR_ENABLED';
export const kindleCycleCalendarEnabled = (env: unknown) => flagOn(env, KINDLE_CYCLE_CALENDAR_FLAG);

const DAY_MS = 86_400_000;
/** The three phases that have no deadline row yet. Voting is the #1678 row, Certification is Ballot Night, Transition and Governing are the term boundary. */
export const CYCLE_CALENDAR_KEYS = ['candidacy', 'primaries', 'campaign'] as const;
export type CycleCalendarKey = (typeof CYCLE_CALENDAR_KEYS)[number];
export type CycleCalendarPhase = { key: CycleCalendarKey; name: string; at: number };
export type CycleCalendar = { phases: CycleCalendarPhase[] };

/** The next start of each phase strictly after `nowMs`, in cycle order, or null (held, malformed or not-yet-reached anchor, or an unsafe instant). */
export function cycleCalendarPhases(cycleStartSeconds: number | null, nowMs: number): CycleCalendarPhase[] | null {
  const current = kindleCyclePhase(cycleStartSeconds, nowMs);
  const entry = current && KINDLE_CYCLE_PHASES.find(phase => phase.key === current.phase);
  if (!current || !entry) return null;
  const cycleStart = current.startedAt - entry.from * DAY_MS, cycleMs = current.cycleDays * DAY_MS;
  const phases: CycleCalendarPhase[] = [];
  for (const key of CYCLE_CALENDAR_KEYS) {
    const phase = KINDLE_CYCLE_PHASES.find(p => p.key === key);
    if (!phase) return null;
    const first = cycleStart + phase.from * DAY_MS, at = first > nowMs ? first : first + cycleMs;
    if (!Number.isSafeInteger(at)) return null;
    phases.push({ key, name: phase.name, at });
  }
  return phases;
}

/** Flag off, any nation but Kindle, or no calendar: the snapshot is returned unchanged (same object, no key). `nowSeconds` is the read's own clock. */
export function withCycleCalendar<T extends { nationId: string }>(snapshot: T | null, env: unknown, nowSeconds: number): T | (T & { cycleCalendar: CycleCalendar }) | null {
  if (!snapshot || snapshot.nationId !== 'kindle' || !kindleCycleCalendarEnabled(env)) return snapshot;
  const phases = cycleCalendarPhases(kindleCycleStartAt(env as { HARIMU_KINDLE_CYCLE_START_AT?: string }), nowSeconds * 1000);
  return phases ? { ...snapshot, cycleCalendar: { phases } } : snapshot;
}
