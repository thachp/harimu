/** #1654: Aurelle Hearth Night ceremony on the #1146 clock (docs §7.5: "Hearth Night: the Kinward Rite's blessing of the houses"; Dunmorrow "Hosts Hearth Night").
 *  Derive on read from the #1146 instants, same UTC-day window as #1637. No new clock, flag, table, copy or blessing.
 *  Wires the existing aurelle-hearth-night Court Gazette template, unchanged (ARC on #1654). On a day shared with Coronation Day both items
 *  appear with separate ids, Coronation Day first (lib/national-news.ts pushes the Coronation Day item before this one).
 *  (lib/aurelle-hearth-night.ts is the #1146 date clock; this file adds only the day-of window and the Gazette item.) */
import { AURELLE_HEARTH_NIGHT_CYCLE_MS, aurelleNextHearthNightAt } from './aurelle-hearth-night.ts';
import { utcDayStartMs } from './korund-production-drive.ts';
import { pressPack } from './press-templates.ts';

export function aurelleHearthNightAtOrBefore(nowMs: number): number {
  return aurelleNextHearthNightAt(nowMs) - AURELLE_HEARTH_NIGHT_CYCLE_MS;
}

/** The Hearth Night instant whose real UTC day contains `nowMs`, or null on any other day (and for a non-finite clock, #1643). */
export function aurelleHearthNightAt(nowMs: number): number | null {
  const now = Number.isFinite(nowMs) ? Math.trunc(nowMs) : 0;
  if (!Number.isFinite(nowMs)) return null; // #1643 non-finite clock: no ceremony
  const day = utcDayStartMs(now);
  const last = aurelleHearthNightAtOrBefore(now);
  const next = aurelleNextHearthNightAt(now);
  if (utcDayStartMs(last) === day) return last;
  if (utcDayStartMs(next) === day) return next;
  return null;
}

function hearthNightTemplate(): { title: string; text: string } {
  const row = pressPack('aurelle')?.templates.find((item) => item.id === 'aurelle-hearth-night');
  return { title: row?.headline ?? '', text: row ? row.body.join(' ') : '' };
}

/** One Court Gazette item on Hearth Night's UTC day, else none. */
export function aurelleHearthNightNewsItems(nowMs: number) {
  const hearthNightAt = aurelleHearthNightAt(nowMs);
  if (hearthNightAt === null) return [];
  return [{ id: `aurelle:hearth-night:${hearthNightAt}`, ...hearthNightTemplate(), occurredAt: hearthNightAt, source: 'deterministic' as const, kind: 'decree' as const }];
}
