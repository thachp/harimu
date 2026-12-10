'use client';
import { useEffect, useState } from 'react';
import { useAuth } from '@clerk/nextjs';
import { ReportButton } from './report-button';
import { acquisitionRules, CLIMATE_BIOME_FLAG, listedZoneOrder, SEA_LANES_FLAG, seaLanesListed, zoneLabels, type Zone } from '@/lib/map-zone-labels';
import type { WorldSquare } from '@/lib/map-zones';
import { ownershipStatusLabel, squareListed, type OwnershipMap } from '@/lib/map-ownership';
import { zoneTooltips } from '@/lib/land-copy';
import styles from './world-zones.module.css';

export { CLIMATE_BIOME_FLAG, SEA_LANES_FLAG };
export const zoneOverlayKey = 'harimu:zone-overlay';

export const zoneColors: Record<Zone, string> = { heartland: '#c9893a', frontier: '#d9c46a', wildlands: '#6f9a6b', commons: '#8a6fb8', sea_lanes: '#4a7fa8' };
/** #1628 (ARC): flat neutral fill, not one of the four zone colors. */
export const unknownLandFill = '#d8d4cc';
export const UNKNOWN_LAND = 'Unknown land';
type InspectedSquare = WorldSquare & { terrainBonusPct?: number; fortificationBonusPct?: number; defenseBonusPct?: number; climate?: string };
type Payload = { width: number; height: number; fogged?: boolean; squares: InspectedSquare[] };
export type ZoneGridCell = { kind: 'square'; square: InspectedSquare; column?: number; row?: number } | { kind: 'unknown'; column: number; row: number };
/** #1628: pin to x,y and fill the holes only when the body says fogged. Otherwise the squares stay in payload order with no grid placement (today's auto-flow). */
export function zoneGridCells(data: Payload): ZoneGridCell[] {
  if (data.fogged !== true) return data.squares.map(square => ({ kind: 'square', square }));
  const at = new Map(data.squares.map(square => [`${square.x},${square.y}`, square]));
  const cells: ZoneGridCell[] = [];
  for (let y = 0; y < data.height; y++) for (let x = 0; x < data.width; x++) {
    const square = at.get(`${x},${y}`);
    cells.push(square ? { kind: 'square', square, column: x + 1, row: y + 1 } : { kind: 'unknown', column: x + 1, row: y + 1 });
  }
  return cells;
}
const ownerName = (owner: string | null, names: Record<string, string>) => owner ? names[owner] ?? owner : 'Unclaimed';

/** #1017: build flag NEXT_PUBLIC_HARIMU_ZONE_LEGEND ("true" in preview, "false" in production). */
export const zoneLegendEnabled = (value: string | undefined = process.env.NEXT_PUBLIC_HARIMU_ZONE_LEGEND) => value === 'true';

/** #1617: UI_PACK index 82. Only the exact string "true" shows the population-capacity row. */
export const POPULATION_CAPACITY_FLAG = 'NEXT_PUBLIC_HARIMU_POPULATION_CAPACITY';
export const populationCapacityEnabled = (value: string | undefined = process.env.NEXT_PUBLIC_HARIMU_POPULATION_CAPACITY) => value === 'true';
/** §6.2: a capital, border outpost, or founded city is Dense. Every other feature, including none, is Sparse. */
export const populationCapacityLabel = (feature: string | null | undefined): 'Dense' | 'Sparse' =>
  feature === 'capital' || feature === 'border outpost' || feature === 'city' ? 'Dense' : 'Sparse';

/** #1632: UI_PACK index 83. Only the exact string "true" shows the climate / biome row. The phrase arrives on the square. */
export const climateBiomeEnabled = (value: string | undefined = process.env.NEXT_PUBLIC_HARIMU_CLIMATE_BIOME) => value === 'true';

/** #1675: UI_PACK index 84. Only the exact string "true" lists Sea lanes in the legend. */
export const seaLanesEnabled = (value: string | undefined = process.env.NEXT_PUBLIC_HARIMU_SEA_LANES) => seaLanesListed(value);

/** Zone legend (#66). With #1017 on, each zone also says what it means (docs §6.1, copy from lib/land-copy.ts #338) and the
 *  grid's ★/▲ markers get a key, so the legend never relies on color alone (§23.2). Off: the #66 markup, unchanged. */
export function ZoneLegend({ explained = zoneLegendEnabled(), seaLanes = seaLanesEnabled() }: { explained?: boolean; seaLanes?: boolean }) {
  const order = listedZoneOrder(seaLanes);
  if (!explained) return <ul className={styles.legend} aria-label="Zone legend">{order.map(z => <li key={z}><span style={{ background: zoneColors[z] }} aria-hidden="true" />{zoneLabels[z]}</li>)}</ul>;
  return <ul className={`${styles.legend} ${styles.legendExplained}`} aria-label="Zone legend">
    {order.map(z => <li key={z}><span style={{ background: zoneColors[z] }} aria-hidden="true" /><strong>{zoneLabels[z]}</strong><small>{zoneTooltips[z].text}</small></li>)}
    <li><b aria-hidden="true">★</b><strong>Capital</strong></li>
    <li><b aria-hidden="true">▲</b><strong>Border outpost</strong></li>
  </ul>;
}

/** #1566: client-safe line for the Defense value row. Uses payload percents only; no server imports. Ends as the same total resolveBattle applies. */
export const defenseValueLine = (s: { terrainBonusPct: number; fortificationBonusPct: number }) =>
  s.terrainBonusPct ? `Terrain +${s.terrainBonusPct}%, fortification +${s.fortificationBonusPct}% (defender's capital)` : `Fortification +${s.fortificationBonusPct}% (defender's capital)`;

/** Plain-words inspector fields for one square (#66). #1566 adds Defense value when the squares payload carries the battle points.
 *  #1597: Status (docs §6.2) only when the ownership read says this square is contested, occupied, or both. Unclaimed stays on Owner.
 *  #1617: Population capacity is Dense or Sparse for this square only. A square the payload never sent is not passed here, so it gets no row.
 *  #1632: Climate / biome is the phrase on the square, after Terrain. No phrase, or the flag off, means no row. */
export function squareInspection(square: InspectedSquare, names: Record<string, string> = {}, status?: { contested?: boolean; occupied?: boolean } | null, capacityOn = populationCapacityEnabled(), climateOn = climateBiomeEnabled()) {
  const rows: [string, string][] = [
    ['Zone', zoneLabels[square.zone]], ['Owner', ownerName(square.owner, names)],
  ];
  const line = ownershipStatusLabel(Boolean(status?.contested), Boolean(status?.occupied));
  if (line) rows.push(['Status', line]);
  rows.push(['Terrain', square.terrain]);
  if (climateOn && square.climate) rows.push(['Climate / biome', square.climate]);
  rows.push(['Resource', square.resource ?? 'None'], ['Acquisition', acquisitionRules[square.zone]]);
  if (typeof square.terrainBonusPct === 'number' && typeof square.fortificationBonusPct === 'number' && typeof square.defenseBonusPct === 'number') {
    rows.push(['Defense value', defenseValueLine({ terrainBonusPct: square.terrainBonusPct, fortificationBonusPct: square.fortificationBonusPct })]);
  }
  if (capacityOn) rows.push(['Population capacity', populationCapacityLabel(square.feature)]);
  return rows;
}

export function WorldZones({ nationNames = {} }: { nationNames?: Record<string, string> }) {
  const { isSignedIn } = useAuth();
  const [show, setShowState] = useState(false);
  // #189: remember the Zone overlay choice for the session so it survives leaving and returning to Country.
  useEffect(() => { try { if (sessionStorage.getItem(zoneOverlayKey) === '1') queueMicrotask(() => setShowState(true)); } catch {} }, []);
  const setShow = (value: boolean) => { setShowState(value); try { sessionStorage.setItem(zoneOverlayKey, value ? '1' : '0'); } catch {} };
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState(false);
  const [selected, setSelected] = useState<InspectedSquare | null>(null);
  // #1597: status comes from GET /api/world/ownership, never from the cached squares payload. One read, reused for later squares.
  const [war, setWar] = useState<Pick<OwnershipMap, 'contested' | 'occupied'> | null>(null);
  useEffect(() => {
    if (!selected || war) return;
    let live = true;
    fetch('/api/world/ownership').then(r => r.ok ? r.json() as Promise<Pick<OwnershipMap, 'contested' | 'occupied'>> : null)
      .then(v => { if (live) setWar(v && typeof v === 'object' ? v : {}); }, () => { if (live) setWar({}); });
    return () => { live = false; };
  }, [selected, war]);
  type PosterListing = { poster?: { text: string; mine?: boolean } | null; reportsEnabled?: boolean };
  const [listing, setListing] = useState<PosterListing | null>(null);
  // #1699: visitors have no session. The registry read 401s, so skip it and leave listing null.
  useEffect(() => {
    if (!selected || !isSignedIn) return;
    let live = true;
    fetch(`/api/world/registry?x=${selected.x}&y=${selected.y}`, { cache: 'no-store' })
      .then(r => r.ok ? r.json() as Promise<PosterListing> : null)
      .then(v => { if (live) setListing(v); }, () => { if (live) setListing(null); });
    return () => { live = false; };
  }, [selected, isSignedIn]);
  useEffect(() => {
    if (!show || data) return;
    let active = true;
    queueMicrotask(() => { if (active) setError(false); });
    fetch('/api/world/squares').then(r => r.ok ? r.json() as Promise<Payload> : Promise.reject())
      .then(v => { if (active) { setData(v); setError(false); } }, () => { if (active) setError(true); });
    return () => { active = false; };
  }, [show, data]);
  // world-zones-open is an unscoped global targeted by country-scene.module.css.
  return <section className={show ? `${styles.zones} world-zones-open` : styles.zones} aria-label="World map zones">
    <label className={styles.toggle}><input type="checkbox" checked={show} onChange={e => setShow(e.target.checked)} /> Zone overlay</label>
    {show && <>
      <ZoneLegend />
      {error && <p role="alert">World squares are unavailable right now.</p>}
      {!data && !error && <p role="status">Loading world squares…</p>}
      {data && <div className={styles.grid} style={{ gridTemplateColumns: `repeat(${data.width}, 1fr)` }} role="group" aria-label={`World squares, ${data.width} by ${data.height}`}>
        {zoneGridCells(data).map(cell => cell.kind === 'unknown'
          ? <span key={`unknown-${cell.column}-${cell.row}`} className={styles.unknown} style={{ background: unknownLandFill, gridColumn: cell.column, gridRow: cell.row, pointerEvents: 'none' }}>{UNKNOWN_LAND}</span>
          : <button key={`${cell.square.x},${cell.square.y}`} type="button" className={styles.square} style={{ background: zoneColors[cell.square.zone], ...(cell.column ? { gridColumn: cell.column, gridRow: cell.row } : {}) }}
            aria-pressed={selected?.x === cell.square.x && selected?.y === cell.square.y} onClick={() => { setSelected(cell.square); setListing(null); }}
            aria-label={`Square ${cell.square.x}, ${cell.square.y}: ${zoneLabels[cell.square.zone]}${cell.square.feature ? `, ${cell.square.feature}` : ''}`}>{cell.square.feature === 'capital' ? '★' : cell.square.feature === 'border outpost' ? '▲' : ''}</button>)}
      </div>}
      {selected && <section className={styles.inspector} aria-live="polite" aria-label="Square inspector">
        <h3>Square {selected.x}, {selected.y}{selected.feature ? ` · ${selected.feature}` : ''}</h3>
        <dl>{squareInspection(selected, nationNames, war ? { contested: squareListed(war.contested, selected.x, selected.y), occupied: squareListed(war.occupied, selected.x, selected.y) } : null).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        {listing?.poster?.text ? <p>{listing.poster.text}</p> : null}
        {listing?.reportsEnabled === true && listing.poster && listing.poster.mine !== true ? <ReportButton kind="square-poster" targetId={`${selected.x},${selected.y}`} /> : null}
        <button type="button" onClick={() => { setSelected(null); setListing(null); }}>Close</button>
      </section>}
      <small>Reduced-scale preview map · read-only. Buying, founding cities and war are not available yet.</small>
    </>}
  </section>;
}
