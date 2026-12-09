/** #1623: People's Congress approval ceremony on the #1170 clock (docs §7.4: "People's Congress: an approval ceremony"; "meets to approve, not to choose").
 *  Derive on read from the #1170 instants, same UTC-day window as #1616 / #1608. No new clock, flag, table, copy, ballots, or Unrest.
 *  Wires the existing korund-congress State Media template. Quotas, medals, Standing, Stability and plan math stay unchanged. */
import { KORUND_PEOPLES_CONGRESS_CYCLE_MS, korundNextPeoplesCongressAt } from './korund-peoples-congress.ts';
import { utcDayStartMs } from './korund-production-drive.ts';
import { pressPack } from './press-templates.ts';

export function korundPeoplesCongressAtOrBefore(nowMs: number): number {
  return korundNextPeoplesCongressAt(nowMs) - KORUND_PEOPLES_CONGRESS_CYCLE_MS;
}

export function korundPeoplesCongressDayAt(nowMs: number): number | null {
  const now = Number.isFinite(nowMs) ? Math.trunc(nowMs) : 0;
  if (!Number.isFinite(nowMs)) return null; // #1643 non-finite clock: no ceremony
  const day = utcDayStartMs(now);
  const last = korundPeoplesCongressAtOrBefore(now);
  const next = korundNextPeoplesCongressAt(now);
  if (utcDayStartMs(last) === day) return last;
  if (utcDayStartMs(next) === day) return next;
  return null;
}

export type PeoplesCongressView = { congressAt: number; title: string; text: string };

function congressTemplate(): { title: string; text: string } {
  const row = pressPack('korund')?.templates.find((item) => item.id === 'korund-congress');
  return { title: row?.headline ?? '', text: row ? row.body.join(' ') : '' };
}

export function readPeoplesCongress(nowMs: number): PeoplesCongressView | null {
  const congressAt = korundPeoplesCongressDayAt(nowMs);
  return congressAt === null ? null : { congressAt, ...congressTemplate() };
}

export function peoplesCongressNewsItems(nowMs: number) {
  const congressAt = korundPeoplesCongressDayAt(nowMs);
  if (congressAt === null) return [];
  return [{ id: `korund:peoples-congress:${congressAt}`, ...congressTemplate(), occurredAt: congressAt, source: 'deterministic' as const, kind: 'template' as const }];
}
