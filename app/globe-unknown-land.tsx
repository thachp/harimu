'use client';
// #1666 (docs §22.7): on the globe, squares withheld by a fogged GET /api/world/squares body are non-interactive Unknown land.
// Not an overlay toggle. Rides HARIMU_KORUND_MAP_FOG_ENABLED via the body's fogged key. No new flag.
import { useEffect, useState } from 'react';

/** Same words and fill as the country-view cells in app/world-zones.tsx (#1628). */
export const UNKNOWN_LAND = 'Unknown land';
export const unknownLandFill = '#d8d4cc';

type Square = { x?: number; y?: number };
type Body = { width?: unknown; height?: unknown; fogged?: unknown; squares?: Square[] };

/** Holes in the width×height grid. An absent fogged key, or fogged:false, yields nothing (an absent key is not fog). */
export function unknownLandHoles(data: Body | null | undefined): [number, number][] {
  if (!data || data.fogged !== true || !Array.isArray(data.squares)) return [];
  const { width, height } = data;
  if (typeof width !== 'number' || typeof height !== 'number' || !Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) return [];
  const seen = new Set(data.squares.filter(s => s && typeof s.x === 'number' && typeof s.y === 'number').map(s => `${s.x},${s.y}`));
  const holes: [number, number][] = [];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (!seen.has(`${x},${y}`)) holes.push([x, y]);
  return holes;
}

/** One read per mount. GameViewport places the cells with projectOwnershipCells; they stay hidden until that runs. */
export function GlobeUnknownLand() {
  const [body, setBody] = useState<Body | null>(null);
  useEffect(() => {
    let live = true;
    fetch('/api/world/squares').then(r => r.ok ? r.json() as Promise<Body> : null).then(data => {
      if (live && data && typeof data === 'object') setBody(data);
    }).catch(() => {});
    return () => { live = false; };
  }, []);
  const holes = unknownLandHoles(body);
  // The globe cell is 14px at a 10px font (game-shell.css). "Unknown land" does not fit, so the cell keeps the fill.
  // It has no tab stop, role, or click handler, so it is aria-hidden. One legend line carries the words.
  if (!holes.length || !body) return null;
  return <div className="map-unknown" data-width={body.width as number} data-height={body.height as number}>
    <p className="map-unknown-legend"><span aria-hidden="true" style={{ background: unknownLandFill }} />{UNKNOWN_LAND}</p>
    {holes.map(([x, y]) => <span key={`${x},${y}`} hidden data-x={x} data-y={y} aria-hidden="true" style={{ background: unknownLandFill, pointerEvents: 'none' }} />)}
  </div>;
}
