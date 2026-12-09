/** #1637: Aurelle Coronation Day ceremony on the #1191 clock (docs §7.5: "Coronation Day"; Highspire "hosts Coronation Day").
 *  Derive on read from the #1191 instants, same UTC-day window as #1616 / #1623 / #1626. No new clock, flag, table, copy or rite.
 *  Wires the existing aurelle-coronation Court Gazette template, unchanged. Favor, charters, ranks, Stability and debasement stay unchanged.
 *  (lib/aurelle-coronation-day.ts is the #1191 date clock; this file adds only the day-of window and the Gazette item.) */
import { AURELLE_CORONATION_DAY_CYCLE_MS, aurelleNextCoronationDayAt } from './aurelle-coronation-day.ts';
import { utcDayStartMs } from './korund-production-drive.ts';
import { pressPack } from './press-templates.ts';

export function aurelleCoronationDayAtOrBefore(nowMs: number): number {
  return aurelleNextCoronationDayAt(nowMs) - AURELLE_CORONATION_DAY_CYCLE_MS;
}

/** The Coronation Day instant whose real UTC day contains `nowMs`, or null on any other day. */
export function aurelleCoronationDayAt(nowMs: number): number | null {
  const now = Number.isFinite(nowMs) ? Math.trunc(nowMs) : 0;
  if (!Number.isFinite(nowMs)) return null; // #1643 non-finite clock: no ceremony
  const day = utcDayStartMs(now);
  const last = aurelleCoronationDayAtOrBefore(now);
  const next = aurelleNextCoronationDayAt(now);
  if (utcDayStartMs(last) === day) return last;
  if (utcDayStartMs(next) === day) return next;
  return null;
}

function coronationTemplate(): { title: string; text: string } {
  const row = pressPack('aurelle')?.templates.find((item) => item.id === 'aurelle-coronation');
  return { title: row?.headline ?? '', text: row ? row.body.join(' ') : '' };
}

/** One Court Gazette item on Coronation Day's UTC day, else none. */
export function aurelleCoronationDayNewsItems(nowMs: number) {
  const coronationAt = aurelleCoronationDayAt(nowMs);
  if (coronationAt === null) return [];
  return [{ id: `aurelle:coronation-day:${coronationAt}`, ...coronationTemplate(), occurredAt: coronationAt, source: 'deterministic' as const, kind: 'decree' as const }];
}
