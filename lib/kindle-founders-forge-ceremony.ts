/** #1663: Kindle Founders' Forge Day ceremony on the #1145 clock (docs §7.1 holidays: "Founders' Forge Day: anniversary of the Republic; open-market fair").
 *  Derive on read from the #1145 instants, same real-UTC-day window as #1616 / #1623 / #1626 / #1637 / #1645. No new clock, flag, table or copy.
 *  ARC on #1663 (copy option two): the #209 festival catalog entry `founders-forge-day` in lib/festival-copy.ts, verbatim, source 'deterministic', no kind.
 *  A non-finite clock or instant emits nothing (#1643). The #1145 anchor itself is not a Founders' Forge Day: the first one is one cycle after it.
 *  Ceremony only: no open-market fair, stalls, bonus or spending. Market Bell (#1164) is its own follow-up. */
import { nationFestivalCopy } from './festival-copy.ts';
import { KINDLE_FOUNDERS_FORGE_MS, kindleNextFoundersForgeDayAt } from './kindle-founders-forge-day.ts';
import { utcDayStartMs } from './korund-production-drive.ts';
import { VARKAND_CHAIR_ANCHOR_MS } from './varkand-directorate.ts';

/** The Founders' Forge Day instant whose real UTC day contains `nowMs`, or null on any other day (and for a non-finite clock, #1643). */
export function kindleFoundersForgeDayAt(nowMs: number): number | null {
  if (!Number.isFinite(nowMs)) return null; // #1643 non-finite clock: no ceremony
  const now = Math.trunc(nowMs);
  const day = utcDayStartMs(now);
  const next = kindleNextFoundersForgeDayAt(now);
  const last = next - KINDLE_FOUNDERS_FORGE_MS;
  // `last` is the anchor itself before the first Founders' Forge Day, and the anchor is not one.
  if (last > VARKAND_CHAIR_ANCHOR_MS && utcDayStartMs(last) === day) return last;
  if (utcDayStartMs(next) === day) return next;
  return null;
}

function foundersForgeCopy(): { title: string; text: string } {
  const row = nationFestivalCopy.kindle.find((item) => item.id === 'founders-forge-day');
  return { title: row?.name ?? '', text: row?.text ?? '' };
}

/** One Kindle Press item for a Founders' Forge Day instant. A non-finite instant emits nothing. */
export function kindleFoundersForgeItem(at: number | null) {
  if (at === null || !Number.isFinite(at)) return [];
  return [{ id: `kindle:founders-forge-day:${at}`, ...foundersForgeCopy(), occurredAt: at, source: 'deterministic' as const }];
}

/** One Kindle Press item on Founders' Forge Day's UTC day, else none. */
export function kindleFoundersForgeNewsItems(nowMs: number) {
  return kindleFoundersForgeItem(kindleFoundersForgeDayAt(nowMs));
}
