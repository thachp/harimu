import { env } from 'cloudflare:workers';
import { getDatabase } from '@/lib/db';
import { isMissingRelation, tolerate } from '@/lib/db-errors';
import { foggedSquares } from '@/lib/korund-map-fog';
import { readWorldSquares, mapWidth, mapHeight } from '@/lib/map-zones';
import { contestedSquares, occupiedSquares, ownershipMap, type OccupationTransfer, type OpenSiege } from '@/lib/map-ownership';

// #82 slice 2: read-only square owners for the Ownership overlay. Behind HARIMU_MAP_OVERLAYS_ENABLED: off is a 404 that opens no database. GET only; it never writes.
// #1381: a signed-in Korund viewer, with the fog flag on, sees owners only on Korund and adjacent squares.
// #1557: with HARIMU_WAR_ENABLED also on, `contested` lists the claim block of each open siege (captured_at IS NULL and the war's ended_at IS NULL). No new flag. A database without the siege tables reads as none.
// #1558: with the same two flags, `occupied` lists squares transferred in an open war (city_capture_squares and war_frontier_transfers) that the capturer still owns. An ended war contributes nothing. No new flag. A database without those tables reads as none.
// #1589: a square is occupied only when that owner is not its pre-war owner (earliest from_nation: timestamp, then city capture before frontier, then id within one table). Ordering is in application code. A retaken square is omitted.
export const dynamic = 'force-dynamic';
const bindings = () => env as unknown as { HARIMU_MAP_OVERLAYS_ENABLED?: string; HARIMU_WAR_ENABLED?: string };
const noSieges = tolerate(isMissingRelation, { results: [] as { city_kind: string; center_x: number; center_y: number }[] });
const noTransfers = tolerate(isMissingRelation, { results: [] as { x: number; y: number; from_nation: string; to_nation: string; moved_at: number; id: string }[] });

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
    const captures = (await db.prepare('SELECT s.x AS x,s.y AS y,s.from_nation AS from_nation,s.to_nation AS to_nation,c.captured_at AS moved_at,c.id AS id FROM city_capture_squares s JOIN city_captures c ON c.id=s.capture_id JOIN wars w ON w.id=c.war_id WHERE w.ended_at IS NULL').all<{ x: number; y: number; from_nation: string; to_nation: string; moved_at: number; id: string }>().catch(noTransfers)).results;
    const battles = (await db.prepare('SELECT t.x AS x,t.y AS y,t.from_nation AS from_nation,t.to_nation AS to_nation,t.transferred_at AS moved_at,t.id AS id FROM war_frontier_transfers t JOIN wars w ON w.id=t.war_id WHERE w.ended_at IS NULL').all<{ x: number; y: number; from_nation: string; to_nation: string; moved_at: number; id: string }>().catch(noTransfers)).results;
    const transfers: OccupationTransfer[] = [];
    for (const row of captures) transfers.push({ x: Number(row.x), y: Number(row.y), fromNation: String(row.from_nation), toNation: String(row.to_nation), at: Number(row.moved_at), source: 'city_capture_squares', id: String(row.id) });
    for (const row of battles) transfers.push({ x: Number(row.x), y: Number(row.y), fromNation: String(row.from_nation), toNation: String(row.to_nation), at: Number(row.moved_at), source: 'war_frontier_transfers', id: String(row.id) });
    body.occupied = occupiedSquares(transfers, squares).filter(([x, y]) => visible.has(`${x},${y}`));
  }
  return Response.json(body, { headers: { 'Cache-Control': view.private ? 'private, no-store' : 'public, max-age=60' } });
}
