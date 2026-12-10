/** #1674: the Aurelle Court Gazette edition shows the Court Gazette lines the game already wrote (docs §27 MVP "royal gazette (Aurelle)", §18.2 "the Herald announces decrees with ceremony").
 *  Succession (#613), the palace coup, the Rising and Crown debasement each insert a `world_events` row of kind 'court-gazette'; until now only the visitor city noticeboard read them.
 *  ARC on #1674: newest 6 rows, headline and detail copied verbatim, kind 'decree', source 'system', id aurelle:gazette:<world_events.id>. Read only: no write, no table, no migration, no new copy.
 *  Rides HARIMU_AURELLE_COURT_GAZETTE_EDITION_ENABLED (GRAY 123); the caller never reaches this reader with the flag off, so the edition makes no extra query. */
import type { GameDatabase } from './database-contract';

export const AURELLE_COURT_GAZETTE_EDITION_LIMIT = 6;
type GazetteRow = { id: number | string; headline: string; detail: string; occurred_at: string };

/** The newest stored Court Gazette rows as edition items. A row whose time does not parse is skipped, so no item carries a non-finite instant. */
export async function aurelleCourtGazetteNewsItems(db: GameDatabase) {
  // The writers store occurred_at as ISO text only, which is why the LIMIT is applied before the parse below.
  const rows = await db.prepare("SELECT id, headline, detail, occurred_at FROM world_events WHERE kind = 'court-gazette' ORDER BY occurred_at DESC, id DESC LIMIT ?")
    .bind(AURELLE_COURT_GAZETTE_EDITION_LIMIT).all<GazetteRow>();
  return rows.results.flatMap((row) => {
    const occurredAt = Date.parse(row.occurred_at);
    if (!Number.isFinite(occurredAt)) return [];
    return [{ id: `aurelle:gazette:${row.id}`, title: row.headline, text: row.detail, occurredAt, source: 'system' as const, kind: 'decree' as const }];
  });
}
