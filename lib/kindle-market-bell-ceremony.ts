/** #1671: Kindle Market Bell ceremony on the #1164 clock (docs §7.1 holidays: "Market Bell: stock-exchange opening anniversary").
 *  Derive on read from the #1164 instants, same real-UTC-day window as #1616 / #1623 / #1626 / #1637 / #1645 / #1663. No new clock, flag, table or copy.
 *  ARC on #1671: the #209 festival catalog entry `market-bell` in lib/festival-copy.ts, verbatim, source 'deterministic', no kind, id kindle:market-bell:<at>.
 *  A non-finite clock or instant emits nothing (#1643). The #1164 anchor itself is not a Market Bell: the first one is one cycle after it.
 *  Market Bell and Founders' Forge Day share every instant (same 30-day cycle, same anchor). Push order is Ballot Night, Founders' Forge Day,
 *  then Market Bell (lib/national-news.ts). Ceremony only: no bell, market event, price move, bonus or spending. */
import { nationFestivalCopy } from './festival-copy.ts';
import { KINDLE_MARKET_BELL_MS, kindleNextMarketBellAt } from './kindle-market-bell.ts';
import { utcDayStartMs } from './korund-production-drive.ts';
import { VARKAND_CHAIR_ANCHOR_MS } from './varkand-directorate.ts';

/** The Market Bell instant whose real UTC day contains `nowMs`, or null on any other day (and for a non-finite clock, #1643). */
export function kindleMarketBellAt(nowMs: number): number | null {
  if (!Number.isFinite(nowMs)) return null; // #1643 non-finite clock: no ceremony
  const now = Math.trunc(nowMs);
  const day = utcDayStartMs(now);
  const next = kindleNextMarketBellAt(now);
  const last = next - KINDLE_MARKET_BELL_MS;
  // `last` is the anchor itself before the first Market Bell, and the anchor is not one.
  if (last > VARKAND_CHAIR_ANCHOR_MS && utcDayStartMs(last) === day) return last;
  if (utcDayStartMs(next) === day) return next;
  return null;
}

function marketBellCopy(): { title: string; text: string } {
  const row = nationFestivalCopy.kindle.find((item) => item.id === 'market-bell');
  return { title: row?.name ?? '', text: row?.text ?? '' };
}

/** One Kindle Press item for a Market Bell instant. A non-finite instant emits nothing. */
export function kindleMarketBellItem(at: number | null) {
  if (at === null || !Number.isFinite(at)) return [];
  return [{ id: `kindle:market-bell:${at}`, ...marketBellCopy(), occurredAt: at, source: 'deterministic' as const }];
}

/** One Kindle Press item on Market Bell's UTC day, else none. */
export function kindleMarketBellNewsItems(nowMs: number) {
  return kindleMarketBellItem(kindleMarketBellAt(nowMs));
}
