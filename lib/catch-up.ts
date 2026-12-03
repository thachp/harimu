/** #1587 (docs §11.2 morning brief step 1, Decision 118): "Since you were away" on the Welcome back card, up to five changes over at most seven real days.
 *  Pure: the caller passes the citizen's own nation edition items (already public) and the two clocks. No database, no storage, no scoring.
 *  [ASSUMPTION] (ARC approved): a "meaningful change" is any item already in the citizen's nation edition inside the window. Flag HARIMU_CATCH_UP_ENABLED. */
import { flagOn } from './flag-pack.mjs';

export const CATCH_UP_FLAG = 'HARIMU_CATCH_UP_ENABLED';
export const catchUpEnabled = (env: unknown) => flagOn(env, CATCH_UP_FLAG);
/** Decision 118, verbatim: up to five changes, looking back at most seven days. */
export const CATCH_UP_MAX_ITEMS = 5;
export const CATCH_UP_MAX_DAYS = 7;
export type CatchUpItem = { id: string; title: string; occurredAt: number };
/** All copy is new wording: proposal. Neutral on purpose: no "you missed", no urgency (the docs promise no missed-day penalty). */
export const catchUpCopy = { heading: 'Since you were away', proposal: true } as const;

/** Newest first, ties by id (code-point order), one row per id, at most five. Window start is max(since, now - 7 days); both ends are inclusive
 *  and an item dated after `nowMs` is never a past change. All times are epoch milliseconds, like NewsItem.occurredAt. Same input, same output. */
export function selectCatchUp(items: readonly { id?: unknown; title?: unknown; occurredAt?: unknown }[] | null | undefined, clock: { sinceMs: number; nowMs: number }): CatchUpItem[] {
  const nowMs = Number(clock?.nowMs);
  if (!Array.isArray(items) || !Number.isFinite(nowMs)) return [];
  const sevenDays = nowMs - CATCH_UP_MAX_DAYS * 86_400_000, sinceMs = Number(clock.sinceMs);
  const startMs = Number.isFinite(sinceMs) ? Math.max(sinceMs, sevenDays) : sevenDays;
  const seen = new Set<string>(), picked: CatchUpItem[] = [];
  for (const item of items) {
    const at = Number(item?.occurredAt);
    if (typeof item?.id !== 'string' || typeof item.title !== 'string' || !item.id || !item.title || !Number.isFinite(at) || at < startMs || at > nowMs || seen.has(item.id)) continue;
    seen.add(item.id); picked.push({ id: item.id, title: item.title, occurredAt: at });
  }
  picked.sort((a, b) => b.occurredAt - a.occurredAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return picked.slice(0, CATCH_UP_MAX_ITEMS);
}
