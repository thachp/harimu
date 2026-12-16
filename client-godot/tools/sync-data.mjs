// #1729. Copies the static walk tables from the TypeScript source into client-godot/data/*.json.
// node --experimental-strip-types client-godot/tools/sync-data.mjs          writes the JSON
// node --experimental-strip-types client-godot/tools/sync-data.mjs --check  exits 1 if the JSON drifted from the TS
import { readFileSync, writeFileSync } from 'node:fs';
import { capitalProfiles } from '../../lib/game-art.ts';
import { nationCrests, crestEdge } from '../../lib/nation-crests.ts';
import { landmarkBlock, placeKit, placeNationIds, poleBlock, walkCamera } from '../../lib/place-kits.ts';

const hex = n => `#${n.toString(16).padStart(6, '0')}`;
export function tables() {
  const ids = placeNationIds;
  const profiles = Object.fromEntries(ids.map(id => { const p = capitalProfiles[id]; return [id, { capital: p.capital, spacing: p.spacing, landmark: p.landmark, palette: Object.fromEntries(Object.entries(p.palette).map(([k, v]) => [k, hex(v)])), scene: { sky: p.scene.sky, ground: hex(p.scene.ground), road: hex(p.scene.road), hemisphereGround: p.scene.hemisphereGround, sun: p.scene.sun, sunIntensity: p.scene.sunIntensity } }]; }));
  const kits = { walkCamera, landmarkBlock, poleBlock, kits: Object.fromEntries(ids.map(id => { const kit = { ...placeKit(id) }; delete kit.id; return [id, kit]; })) };
  const crests = { edge: crestEdge, crests: Object.fromEntries(ids.map(id => { const c = nationCrests[id]; return [id, { field: c.field, mark: c.mark, accent: c.accent }]; })) };
  return { 'capital_profiles.json': profiles, 'place_kits.json': kits, 'nation_crests.json': crests };
}
const dir = new URL('../data/', import.meta.url), text = value => `${JSON.stringify(value, null, 2)}\n`;
export function drift() { return Object.entries(tables()).filter(([name, value]) => { try { return readFileSync(new URL(name, dir), 'utf8') !== text(value); } catch { return true; } }).map(([name]) => name); }
if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.argv.includes('--check')) { const bad = drift(); if (bad.length) { console.error(`Drifted from TS: ${bad.join(', ')}`); process.exit(1); } console.log('data/*.json match the TS source'); }
  else { for (const [name, value] of Object.entries(tables())) writeFileSync(new URL(name, dir), text(value)); console.log('wrote', Object.keys(tables()).join(', ')); }
}
