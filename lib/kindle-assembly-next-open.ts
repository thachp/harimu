/** #1644 (docs politics/elections §9.1 Cycle and calendar, Governing row: "Mid-term Assembly election at day 60"): GET /api/assembly already returns `nextOpensAt` (epoch seconds, from nextAssemblyOpen, #351).
 *  Flag HARIMU_KINDLE_ASSEMBLY_NEXT_OPEN_ENABLED (GRAY 120) adds `nextOpen: { at, line, proposal: true }` to that snapshot while the election is waiting or closed, so the panel can show the date.
 *  Pure: no schedule of its own, no database read, no write; a label only. Flag off, an open election, or a null/non-integer `nextOpensAt`: the snapshot is returned unchanged (same object, no key).
 *  `nextOpensAt` itself stays in epoch seconds; `at` is UTC milliseconds and the line is UTC, formatted like the #1639 cycle-phase line. */
import { flagOn } from './flag-pack.mjs';

export const KINDLE_ASSEMBLY_NEXT_OPEN_FLAG = 'HARIMU_KINDLE_ASSEMBLY_NEXT_OPEN_ENABLED';
export const kindleAssemblyNextOpenEnabled = (env: unknown) => flagOn(env, KINDLE_ASSEMBLY_NEXT_OPEN_FLAG);

export type AssemblyNextOpen = { at: number; line: string; proposal: true };

/** proposal: true (new wording). The only number is the derived date; "mid-term Assembly election" is the docs' own name. */
export const assemblyNextOpenLine = (atMs: number) => `The next mid-term Assembly election opens ${new Date(atMs).toISOString().slice(0, 16).replace('T', ' ')} UTC.`;

export function withAssemblyNextOpen<T extends { status: string; nextOpensAt: number | null }>(snapshot: T, env: unknown): T | (T & { nextOpen: AssemblyNextOpen }) {
  if (!kindleAssemblyNextOpenEnabled(env) || (snapshot.status !== 'waiting' && snapshot.status !== 'closed')) return snapshot;
  const seconds = snapshot.nextOpensAt;
  if (typeof seconds !== 'number' || !Number.isSafeInteger(seconds) || seconds <= 0 || !Number.isSafeInteger(seconds * 1000)) return snapshot;
  const at = seconds * 1000;
  return { ...snapshot, nextOpen: { at, line: assemblyNextOpenLine(at), proposal: true as const } };
}
