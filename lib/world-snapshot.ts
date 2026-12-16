/** #1728 (ARC D2–D5): the public World Dashboard snapshot behind HARIMU_WORLD_SNAPSHOT_ENABLED (GRAY 131). Stored state only: readWorldSimulation,
 *  never advanceWorld, and no writes, so anonymous traffic cannot advance the world. Only what a signed-out viewer of /api/world sees: Korund is
 *  `fogged: true` with no stability figure (D3). Leaders come from leaderPersonas (the 3 live nations; the rest are null, "Coming soon", D4).
 *  Population is the nation band only (D5). The body is the same for every viewer, so it is shared-cacheable for 60 s. */
import type { GameDatabase } from './database-contract.ts';
import { flagOn } from './flag-pack.mjs';
import { leaderPersonas } from './leader-personas.ts';
import { readWorldSquares, mapWidth, mapHeight } from './map-zones.ts';
import { nationIsPreview } from './nation-discovery.ts';
import { populationBands } from './population-bands.ts';
import { readWorldSimulation, type SimulationState } from './world-simulation.ts';
import { cityIdSummaryEnabled, withCapitalCityIds } from './city-summary.ts'; // #1727 item (b)
import { worldNumericFieldsEnabled, withOccurredAtUnix } from './world-numeric.ts'; // #1727 item (c)

export const WORLD_SNAPSHOT_FLAG = 'HARIMU_WORLD_SNAPSHOT_ENABLED';
export const worldSnapshotCache = 'public, s-maxage=60';
export const foggedNations: readonly string[] = ['korund'];
export const worldSnapshotEnabled = (env: unknown) => flagOn(env, WORLD_SNAPSHOT_FLAG);

type NationRow = { id: string; name: string; capital: string; color: string; motto: string };
type EventRow = { kind: string; headline: string; detail: string; location: string | null; occurred_at: string };
type Square = { owner: string | null; feature: string | null };
const leaders: Partial<Record<string, { name: string; office: string }>> = leaderPersonas;

/** Pure: picks the public fields. Nothing here reads, writes or depends on the viewer. */
export function buildWorldSnapshot(sim: SimulationState, nations: readonly NationRow[], counts: Readonly<Record<string, number>>, events: readonly EventRow[], squares: readonly Square[]) {
  const bands = populationBands(nations.map(n => n.id), counts, undefined, id => !nationIsPreview(id));
  const measured = new Map((sim.stability ?? []).flatMap(s => s.kind === 'measured' ? [[s.nationId as string, s.stability] as const] : []));
  return {
    asOf: sim.clock.nowSeconds, gameDay: sim.clock.gameDay,
    nations: nations.map(n => {
      const leader = leaders[n.id];
      return { id: n.id, name: n.name, capital: n.capital, color: n.color, motto: n.motto, ...(bands[n.id] ? { populationBand: bands[n.id] } : {}),
        leader: leader ? { name: leader.name, title: leader.office } : null,
        ...(foggedNations.includes(n.id) ? { fogged: true as const } : { stability: measured.get(n.id) ?? null }) };
    }),
    map: { width: mapWidth, height: mapHeight, owners: squares.map(s => s.owner ?? ''), capitals: squares.flatMap((s, i) => s.feature === 'capital' ? [i] : []) },
    wars: (sim.wars?.wars ?? []).filter(w => w.status !== 'ended').map(w => ({ attacker: w.attacker, defender: w.defender, status: w.status, declaredAt: w.declaredAt })),
    treaties: (sim.treaties?.treaties ?? []).filter(t => t.status === 'in-force').map(t => ({ kind: t.kind, nations: [t.proposer, t.other], endsAt: t.endsAt })),
    priceIndex: sim.reserve?.priceIndex ?? null,
    news: events.map(e => ({ kind: e.kind, headline: e.headline, detail: e.detail, location: e.location, occurredAt: e.occurred_at })),
  };
}
export type WorldSnapshot = ReturnType<typeof buildWorldSnapshot>;

export async function readWorldSnapshot(db: GameDatabase, env: unknown, now = Math.floor(Date.now() / 1000)): Promise<WorldSnapshot> {
  const [sim, nations, counts, events, squares] = await Promise.all([
    readWorldSimulation(db, now, { war: flagOn(env, 'HARIMU_WAR_ENABLED'), diplomacy: flagOn(env, 'HARIMU_DIPLOMACY_ENABLED'), reserve: flagOn(env, 'HARIMU_SPARK_SUPPLY_ENABLED') }),
    db.prepare('SELECT id, name, capital, color, motto FROM nations ORDER BY sort_order').all<NationRow>(),
    db.prepare('SELECT nation_id, COUNT(*) AS citizens FROM citizens WHERE nation_id IS NOT NULL GROUP BY nation_id').all<{ nation_id: string; citizens: number }>(),
    db.prepare('SELECT kind, headline, detail, location, occurred_at FROM world_events ORDER BY sort_order').all<EventRow>(),
    readWorldSquares(db),
  ]);
  const snapshot = buildWorldSnapshot(sim, nations.results, Object.fromEntries(counts.results.map(r => [r.nation_id, Number(r.citizens)])), events.results, squares.squares);
  const withIds = cityIdSummaryEnabled(env) ? { ...snapshot, nations: withCapitalCityIds(snapshot.nations, env) } : snapshot; // #1727 item (b): capitalCityId per nation, flag off returns the same object
  return worldNumericFieldsEnabled(env) ? { ...withIds, news: withOccurredAtUnix(withIds.news, env) } : withIds; // #1727 item (c): occurredAtUnix per news item, flag off returns the same object
}
