/** #1662 (docs politics/elections §9.1 Cycle and calendar, Governing row: "Mid-term Assembly election at day 60"): the Kindle government read gains `assemblyDeadline: { nextAt }`, the existing nextAssemblyOpen()
 *  (lib/assembly-rules.ts, #351; the same value the Assembly panel shows as nextOpen, #1644), so the civic deadlines list (lib/government-deadlines.ts) can list the next mid-term Assembly election.
 *  Flag HARIMU_KINDLE_ASSEMBLY_DEADLINE_ENABLED (GRAY 122). Pure: no new schedule, no database read, no write. A label only.
 *  Flag off, any nation but Kindle, the Assembly feature off (HARIMU_KINDLE_ASSEMBLY_ENABLED is not "true"), no date (no cycle start and no future manual open time), or a clock that gives no safe-integer date (NaN, Infinity):
 *  the snapshot is returned unchanged (same object, no key). `nextAt` is UTC milliseconds like the other deadline instants. */
import { flagOn } from './flag-pack.mjs';
import { assemblyEnabled, assemblyTiming, nextAssemblyOpen, type AssemblyBindings } from './assembly';

export const KINDLE_ASSEMBLY_DEADLINE_FLAG = 'HARIMU_KINDLE_ASSEMBLY_DEADLINE_ENABLED';
export const kindleAssemblyDeadlineEnabled = (env: unknown) => flagOn(env, KINDLE_ASSEMBLY_DEADLINE_FLAG);

export type AssemblyDeadline = { nextAt: number };

/** The next mid-term Assembly open in UTC ms, or null. `nowSeconds` is the read's own clock. */
export function assemblyDeadlineAt(env: unknown, nowSeconds: number): number | null {
  const bindings = env as AssemblyBindings;
  if (!assemblyEnabled(bindings)) return null;
  const seconds = nextAssemblyOpen(assemblyTiming(bindings), nowSeconds);
  return seconds !== null && Number.isSafeInteger(seconds) ? seconds * 1000 : null;
}

export function withAssemblyDeadline<T extends { nationId: string }>(snapshot: T | null, env: unknown, nowSeconds: number): T | (T & { assemblyDeadline: AssemblyDeadline }) | null {
  if (!snapshot || snapshot.nationId !== 'kindle' || !kindleAssemblyDeadlineEnabled(env)) return snapshot;
  const nextAt = assemblyDeadlineAt(env, nowSeconds);
  return nextAt === null ? snapshot : { ...snapshot, assemblyDeadline: { nextAt } };
}
