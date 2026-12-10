/** #1660: Aurelle Charter Fair ceremony on the #1197 clock (docs §7.5: "Charter Fair: royal charters are granted").
 *  Derive on read from the #1197 instants, same UTC-day window as #1637 / #1654. No new clock, flag, table, copy or charter grant.
 *  Wires the existing aurelle-charter-fair Court Gazette template, unchanged (ARC on #1660). On a shared day the §7.5 row order applies:
 *  Coronation Day, then Hearth Night, then Charter Fair, each with its own id (lib/national-news.ts pushes this item after Hearth Night).
 *  (lib/aurelle-charter-fair.ts is the #1197 date clock; this file adds only the day-of window and the Gazette item.) */
import { AURELLE_CHARTER_FAIR_CYCLE_MS, aurelleNextCharterFairAt } from './aurelle-charter-fair.ts';
import { utcDayStartMs } from './korund-production-drive.ts';
import { pressPack } from './press-templates.ts';

export function aurelleCharterFairAtOrBefore(nowMs: number): number {
  return aurelleNextCharterFairAt(nowMs) - AURELLE_CHARTER_FAIR_CYCLE_MS;
}

/** The Charter Fair instant whose real UTC day contains `nowMs`, or null on any other day (and for a non-finite clock, #1643). */
export function aurelleCharterFairAt(nowMs: number): number | null {
  const now = Number.isFinite(nowMs) ? Math.trunc(nowMs) : 0;
  if (!Number.isFinite(nowMs)) return null; // #1643 non-finite clock: no ceremony
  const day = utcDayStartMs(now);
  const last = aurelleCharterFairAtOrBefore(now);
  const next = aurelleNextCharterFairAt(now);
  if (utcDayStartMs(last) === day) return last;
  if (utcDayStartMs(next) === day) return next;
  return null;
}

function charterFairTemplate(): { title: string; text: string } {
  const row = pressPack('aurelle')?.templates.find((item) => item.id === 'aurelle-charter-fair');
  return { title: row?.headline ?? '', text: row ? row.body.join(' ') : '' };
}

/** One Court Gazette item on Charter Fair's UTC day, else none. */
export function aurelleCharterFairNewsItems(nowMs: number) {
  const charterFairAt = aurelleCharterFairAt(nowMs);
  if (charterFairAt === null) return [];
  return [{ id: `aurelle:charter-fair:${charterFairAt}`, ...charterFairTemplate(), occurredAt: charterFairAt, source: 'deterministic' as const, kind: 'decree' as const }];
}
