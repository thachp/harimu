/** #82 slice 2: the Ownership overlay. Pure helpers for the read-only GET /api/world/ownership.
 *  #1557: contested squares are the claim block of each open siege (docs §6.2). No writes.
 *  #1558: occupied squares were transferred in an open war and the capturer still owns them. No writes.
 *  #1589: that owner must differ from the square's pre-war owner, so a square lost and retaken is omitted. No writes. */
import { claimSquares, type CityKind, type Point } from './siege.ts';

export type OwnershipMap = { width: number; height: number; cells: [number, number, string][]; totals: { nationId: string; squares: number }[]; contested?: [number, number][]; occupied?: [number, number][] };
export type OpenSiege = { cityKind: CityKind; centre: Point };
export type OccupationTransfer = { x: number; y: number; fromNation: string; toNation: string; at: number; source: 'city_capture_squares' | 'war_frontier_transfers'; id: string };

/** Only owned squares, as [x, y, nation]; totals sorted by squares, then nation id. */
export function ownershipMap(width: number, height: number, squares: readonly { x: number; y: number; owner: string | null }[]): OwnershipMap {
  const cells: [number, number, string][] = [], counts = new Map<string, number>();
  for (const { x, y, owner } of squares) if (owner) { cells.push([x, y, owner]); counts.set(owner, (counts.get(owner) ?? 0) + 1); }
  const totals = [...counts].map(([nationId, n]) => ({ nationId, squares: n })).sort((a, b) => b.squares - a.squares || a.nationId.localeCompare(b.nationId));
  return { width, height, cells, totals };
}

/** Claim-block squares of open sieges, clipped to the grid by claimSquares, each [x, y] once, sorted by x then y. */
export function contestedSquares(sieges: readonly OpenSiege[], bounds: { width: number; height: number }): [number, number][] {
  const seen = new Set<string>(), out: [number, number][] = [];
  for (const siege of sieges) for (const { x, y } of claimSquares(siege.cityKind, siege.centre, bounds)) {
    const key = `${x},${y}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push([x, y]);
  }
  return out.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

/** Earliest transfer first. Id is only compared within one table: the two tables' ids are not one sequence. */
const byOccupation = (a: OccupationTransfer, b: OccupationTransfer) => a.at - b.at || (a.source === b.source ? 0 : a.source === 'city_capture_squares' ? -1 : 1) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Open-war squares the capturer still owns, except one whose current owner is its pre-war owner (the earliest fromNation). Each [x, y] once, sorted by x then y. */
export function occupiedSquares(transfers: readonly OccupationTransfer[], squares: readonly { x: number; y: number; owner: string | null }[]): [number, number][] {
  const owner = new Map(squares.map(square => [`${square.x},${square.y}`, square.owner]));
  const preWar = new Map<string, string>(), seen = new Set<string>(), out: [number, number][] = [];
  for (const transfer of [...transfers].sort(byOccupation)) {
    const key = `${transfer.x},${transfer.y}`;
    if (!preWar.has(key)) preWar.set(key, transfer.fromNation);
    if (seen.has(key) || owner.get(key) !== transfer.toNation || preWar.get(key) === owner.get(key)) continue;
    seen.add(key);
    out.push([transfer.x, transfer.y]);
  }
  return out.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

