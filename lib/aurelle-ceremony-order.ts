/** #1677: explicit docs §7.5 order for Aurelle ceremony items that share one instant: Coronation Day, then Hearth Night, then Charter Fair.
 *  Before this the order came only from push order in lib/national-news.ts plus a stable sort (#1637 / #1654 / #1660).
 *  Only these three ceremony items are reordered, and only among themselves inside a run of equal `occurredAt`.
 *  Every other item keeps its slot, so all other edition ordering is unchanged. Pure, no flag, no migration.
 *  #1682: lib/national-news.ts applies this helper for every nation. Outside Aurelle it is a no-op, because only Aurelle items carry the three ceremony id prefixes. */
export const AURELLE_CEREMONY_ID_PREFIXES = ['aurelle:coronation-day:', 'aurelle:hearth-night:', 'aurelle:charter-fair:'] as const;

function ceremonyRank(id: string): number {
  return AURELLE_CEREMONY_ID_PREFIXES.findIndex((prefix) => id.startsWith(prefix));
}

/** `items` must already be sorted newest first. Returns a new array with each run of equal instants re-ranked for the ceremony items only. */
export function orderAurelleCeremonies<T extends { id: string; occurredAt: number }>(items: readonly T[]): T[] {
  const out = [...items];
  let start = 0;
  while (start < out.length) {
    let end = start + 1;
    while (end < out.length && out[end]!.occurredAt === out[start]!.occurredAt) end += 1;
    const slots: number[] = [];
    for (let i = start; i < end; i += 1) if (ceremonyRank(out[i]!.id) >= 0) slots.push(i);
    if (slots.length > 1) {
      const ranked = slots.map((i) => out[i]!).sort((a, b) => ceremonyRank(a.id) - ceremonyRank(b.id));
      slots.forEach((slot, n) => { out[slot] = ranked[n]!; });
    }
    start = end;
  }
  return out;
}
