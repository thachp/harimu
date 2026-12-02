import { env } from 'cloudflare:workers';
import { getDatabase } from '@/lib/db';
import { isMissingRelation, tolerate } from '@/lib/db-errors';
import { foggedSquares } from '@/lib/korund-map-fog';
import { readWorldSquares, mapWidth, mapHeight } from '@/lib/map-zones';
import { contestedSquares, ownershipMap, type OpenSiege } from '@/lib/map-ownership';

// #82 slice 2: read-only square owners for the Ownership overlay. Behind HARIMU_MAP_OVERLAYS_ENABLED: off is a 404 that opens no database. GET only; it never writes.
// #1381: a signed-in Korund viewer, with the fog flag on, sees owners only on Korund and adjacent squares.
// #1557: with HARIMU_WAR_ENABLED also on, `contested` lists the claim block of each open siege (captured_at IS NULL and the war's ended_at IS NULL). No new flag. A database without the siege tables reads as none.
export const dynamic = 'force-dynamic';
const bindings = () => env as unknown as { HARIMU_MAP_OVERLAYS_ENABLED?: string; HARIMU_WAR_ENABLED?: string };
const noSieges = tolerate(isMissingRelation, { results: [] as { city_kind: string; center_x: number; center_y: number }[] });

export async function GET(request: Request) {
  if (bindings().HARIMU_MAP_OVERLAYS_ENABLED !== 'true') return Response.json({ error: 'Not found.', reason: 'not_found' }, { status: 404, headers: { 'Cache-Control': 'private, no-store' } });
  const db = await getDatabase();
  const { squares } = await readWorldSquares(db);
  const view = await foggedSquares(request, squares, env, db);
  const body = ownershipMap(mapWidth, mapHeight, view.squares);
  if (bindings().HARIMU_WAR_ENABLED === 'true') {
    const rows = (await db.prepare('SELECT s.city_kind,s.center_x,s.center_y FROM city_sieges s JOIN wars w ON w.id=s.war_id WHERE s.captured_at IS NULL AND w.ended_at IS NULL').all<{ city_kind: string; center_x: number; center_y: number }>().catch(noSieges)).results;
    const visible = new Set(view.squares.map(s => `${s.x},${s.y}`));
    const sieges: OpenSiege[] = [];
    for (const row of rows) if (row.city_kind === 'outpost' || row.city_kind === 'founded') sieges.push({ cityKind: row.city_kind, centre: { x: Number(row.center_x), y: Number(row.center_y) } });
    body.contested = contestedSquares(sieges, { width: mapWidth, height: mapHeight }).filter(([x, y]) => visible.has(`${x},${y}`));
  }
  return Response.json(body, { headers: { 'Cache-Control': view.private ? 'private, no-store' : 'public, max-age=60' } });
}
