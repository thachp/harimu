/** #1639 (docs politics/elections §9.1 Cycle and calendar): which phase of Kindle's 120-day cycle it is today, derived on read from the existing HARIMU_KINDLE_CYCLE_START_AT anchor.
 *  Pure: no database, no write, no migration. A label only: it opens no ballot, gates no action and moves no schedule. Flag HARIMU_KINDLE_CYCLE_PHASE_ENABLED (GRAY 119).
 *  [ASSUMPTION, ruled on #1639] Voting (cycle day 116) starts at the presidential vote open (world day 30 + k x 120, presidentialWindow), so cycle day 0 is 116 days earlier. Transition shows
 *  on days 0-7 of the next cycle (the docs' days 120-127), Governing on days 7-90, Certification on days 119-120. The founding cycle is derived the same way.
 *  No anchor, a malformed anchor, or a time before the anchor: no key. Times are UTC milliseconds like electionClock. */
import { flagOn } from './flag-pack.mjs';
import { KINDLE_CALENDAR, kindleCycleStartAt } from './election-calendars.ts';

export const KINDLE_CYCLE_PHASE_FLAG = 'HARIMU_KINDLE_CYCLE_PHASE_ENABLED';
export const kindleCyclePhaseEnabled = (env: unknown) => flagOn(env, KINDLE_CYCLE_PHASE_FLAG);

const DAY_MS = 86_400_000;
const CYCLE_DAYS = KINDLE_CALENDAR.cycleDays;
/** Voting runs voteHours (3 days) and Certification is the day after the close: days 116-119 and 119-120. */
const VOTING_DAY = CYCLE_DAYS - KINDLE_CALENDAR.voteHours / 24 - 1;
/** The docs' day boundaries (§9.1), as the one table. `from` is the cycle day the phase starts on. */
export const KINDLE_CYCLE_PHASES = Object.freeze([
  { key: 'transition', name: 'Transition', from: 0 },
  { key: 'governing', name: 'Governing', from: 7 },
  { key: 'candidacy', name: 'Candidacy', from: 90 },
  { key: 'primaries', name: 'Primaries', from: 97 },
  { key: 'campaign', name: 'Campaign', from: 101 },
  { key: 'voting', name: 'Voting', from: VOTING_DAY },
  { key: 'certification', name: 'Certification', from: VOTING_DAY + KINDLE_CALENDAR.voteHours / 24 },
] as const);

export type CyclePhase = { phase: string; name: string; cycleDay: number; cycleDays: number; startedAt: number; nextPhase: string; nextPhaseAt: number };
export type CyclePhasePayload = CyclePhase & { line: string; proposal: true };

/** The phase at `nowMs`, or null: held/malformed anchor, a time before the anchor, or a calendar that is not the 120-day, 72-hour one. */
export function kindleCyclePhase(cycleStartSeconds: number | null, nowMs: number): CyclePhase | null {
  if (cycleStartSeconds === null || !Number.isSafeInteger(cycleStartSeconds) || cycleStartSeconds <= 0 || !Number.isSafeInteger(nowMs)) return null;
  if (!Number.isInteger(VOTING_DAY) || VOTING_DAY <= 0 || VOTING_DAY >= CYCLE_DAYS) return null;
  const startMs = cycleStartSeconds * 1000;
  if (!Number.isSafeInteger(startMs) || nowMs < startMs) return null;
  const originMs = startMs + (KINDLE_CALENDAR.foundingElectionDay - VOTING_DAY) * DAY_MS;
  const cycleMs = CYCLE_DAYS * DAY_MS;
  const at = (nowMs - originMs) % cycleMs; // nonnegative: nowMs >= startMs > originMs (the founding vote is day 30, Voting is day 116)
  let i = KINDLE_CYCLE_PHASES.length - 1;
  while (KINDLE_CYCLE_PHASES[i].from * DAY_MS > at) i--;
  const next = KINDLE_CYCLE_PHASES[(i + 1) % KINDLE_CYCLE_PHASES.length];
  const cycleStart = nowMs - at;
  const nextPhaseAt = cycleStart + (next.from === 0 ? CYCLE_DAYS : next.from) * DAY_MS;
  if (!Number.isSafeInteger(nextPhaseAt)) return null;
  const phase = KINDLE_CYCLE_PHASES[i];
  return { phase: phase.key, name: phase.name, cycleDay: Math.floor(at / DAY_MS), cycleDays: CYCLE_DAYS, startedAt: cycleStart + phase.from * DAY_MS, nextPhase: next.name, nextPhaseAt };
}

/** proposal: true (new wording; the payload carries it). The phase names are the docs' own; the numbers are the derived cycle day and the 120-day cycle. */
export const cyclePhaseLine = (p: CyclePhase) =>
  `Election cycle: ${p.name}, cycle day ${p.cycleDay} of ${p.cycleDays}. ${p.nextPhase} begins ${new Date(p.nextPhaseAt).toISOString().slice(0, 16).replace('T', ' ')} UTC.`;

/** Flag off, any nation but Kindle, or no phase: the snapshot is returned unchanged (same object, no key). `nowSeconds` is the read's own clock. */
export function withCyclePhase<T extends { nationId: string }>(snapshot: T | null, env: unknown, nowSeconds: number): T | (T & { cyclePhase: CyclePhasePayload }) | null {
  if (!snapshot || snapshot.nationId !== 'kindle' || !kindleCyclePhaseEnabled(env)) return snapshot;
  const phase = kindleCyclePhase(kindleCycleStartAt(env as { HARIMU_KINDLE_CYCLE_START_AT?: string }), nowSeconds * 1000);
  return phase ? { ...snapshot, cyclePhase: { ...phase, line: cyclePhaseLine(phase), proposal: true as const } } : snapshot;
}
