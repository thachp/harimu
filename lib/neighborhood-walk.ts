/** #1445. NEXT_PUBLIC_HARIMU_NEIGHBORHOOD_WALK is HARIMU_UI_PACK index 71. Only "true" enables it. */
import { cityTierUnlockFields } from './city-tier.ts'; import type { CoResident } from './city-location.ts';
export const NEIGHBORHOOD_WALK_FLAG = 'NEXT_PUBLIC_HARIMU_NEIGHBORHOOD_WALK'; export const emptyResidents: readonly CoResident[] = [];
const districtKey = 'harimu:walk-district';
export function neighborhoodWalkFlag(): string | undefined { try { return process.env.NEXT_PUBLIC_HARIMU_NEIGHBORHOOD_WALK; } catch { return undefined; } }
export function neighborhoodWalkEnabled(value: string | undefined = neighborhoodWalkFlag()): boolean { return value === 'true'; }
/** Spec §15.2. Market is the given label for market/plan depot. A later copy is "Residential 2". */
export const districtTypes = ['Residential', 'Industrial', 'Market', 'Civic', 'Military', 'Sacred'] as const;
export type DistrictName = (typeof districtTypes)[number];
const maxSlots = () => cityTierUnlockFields(4).districtSlots;
export function isDistrictSlot(value: string): boolean { if (!/^\d+$/.test(value)) return false; const index = Number(value); return String(index) === value && index < maxSlots(); }
export function slotCount(slots: number | null | undefined): number { return typeof slots === 'number' && Number.isFinite(slots) ? Math.max(0, Math.min(maxSlots(), Math.floor(slots))) : cityTierUnlockFields(1).districtSlots; }
export function districtLabels(slots: number | null | undefined): string[] { const types = Array.from({ length: slotCount(slots) }, (_, i) => districtTypes[i % districtTypes.length]); return types.map((type, index) => { const seen = types.slice(0, index + 1).filter(item => item === type).length; return seen > 1 ? `${type} ${seen}` : type; }); }
let chosenDistrict: string | null = null;
export function rememberDistrict(index: number) { chosenDistrict = String(index); try { globalThis.sessionStorage.setItem(districtKey, String(index)); } catch { /* the URL param is set once Neighborhood is open */ } }
export function takeDistrictParam(): string | null { const value = chosenDistrict; chosenDistrict = null; return value; }
export function districtIndex(search: string, slots: number | null | undefined): number { const n = slotCount(slots); let stored = ''; try { stored = globalThis.sessionStorage.getItem(districtKey) ?? ''; } catch { stored = ''; } const raw = new URLSearchParams(search).get('district') ?? (stored || null); if (raw == null || !/^\d+$/.test(raw)) return 0; const index = Number(raw); return String(index) === raw && index < n ? index : 0; }
export type Spot = { x: number; z: number };
const ring = (count: number, radius: number, turn = 0): Spot[] => Array.from({ length: count }, (_, i) => { const a = (Math.PI * 2 * i) / Math.max(count, 1) + turn; return { x: Math.cos(a) * radius, z: Math.sin(a) * radius }; });
export function houseSlots(count: number): Spot[] { return ring(Math.max(4, count), 8); }
export function residentSpots(count: number): Spot[] { return ring(count, 3.2, -Math.PI / 2); }
export function nearestResident(x: number, z: number, spots: readonly Spot[], range = 1.7, skip = -1): number { let best = -1, bestD = range * range; spots.forEach((spot, index) => { if (index === skip) return; const d = (spot.x - x) ** 2 + (spot.z - z) ** 2; if (d <= bestD) { bestD = d; best = index; } }); return best; }
export const walkHint = 'W A S D walk · drag to look · E talk · Esc City';
/** Index into the same residents list choose uses, in talk mode and out of it. -1 is the controls hint. */
export function walkTalkPrompt(index: number, residents: readonly { name: string }[]): string { const name = index >= 0 ? residents[index]?.name : undefined; return name != null ? `E · Talk to ${name}` : walkHint; }
export function stepWalk(x: number, z: number, yaw: number, forward: number, strafe: number, houses: readonly Spot[], reach = 1.35, blockers: readonly { x: number; z: number; reach: number }[] = []): Spot {
  let nx = Math.max(-14, Math.min(14, x + (Math.sin(yaw) * forward - Math.cos(yaw) * strafe) * 0.16)), nz = Math.max(-14, Math.min(14, z + (Math.cos(yaw) * forward + Math.sin(yaw) * strafe) * 0.16));
  for (const house of houses) { const dx = nx - house.x, dz = nz - house.z, len = Math.hypot(dx, dz); if (len < reach) { nx = house.x + (len ? dx / len : 1) * reach; nz = house.z + (len ? dz / len : 0) * reach; } }
  for (const block of blockers) { const dx = nx - block.x, dz = nz - block.z, len = Math.hypot(dx, dz); if (len < block.reach) { nx = block.x + (len ? dx / len : 1) * block.reach; nz = block.z + (len ? dz / len : 0) * block.reach; } } return { x: nx, z: nz };
}
export type ResidentCard = { name: string; status: CoResident['status']; kind: 'AI citizen' | 'Citizen'; you: boolean };
export function residentCard(resident: CoResident): ResidentCard { return { name: resident.name, status: resident.status, kind: resident.kind === 'ai' ? 'AI citizen' : 'Citizen', you: resident.you }; }
/** #1714. Capsule centre is 0.7 and the mesh is 0.45 tall plus two 0.22 caps. Pills sit on that top. */
export const walkTagY = 0.7 + (0.45 + 0.44) / 2;
export type WalkTagCamera = { x: number; y: number; z: number; lx: number; ly: number; lz: number; fov: number };
export type WalkTagPlace = { x: number; y: number; show: boolean; depth: number };
export function walkTagText(resident: CoResident): string { const card = residentCard(resident); return `${card.name}${card.you ? ' (you)' : ''} · ${card.kind}`; }
/** Project each capsule top into layer pixels. Behind the camera, or outside the layer, is hidden. */
export function walkTagPositions(camera: WalkTagCamera, spots: readonly Spot[], residents: readonly unknown[], viewport: { width: number; height: number }): WalkTagPlace[] {
  const width = viewport.width, height = viewport.height, aspect = width / Math.max(height, 1);
  let fx = camera.lx - camera.x, fy = camera.ly - camera.y, fz = camera.lz - camera.z; const fl = Math.hypot(fx, fy, fz) || 1; fx /= fl; fy /= fl; fz /= fl;
  let rx = -fz, rz = fx, rl = Math.hypot(rx, rz); if (rl < 1e-8) { rx = 1; rz = 0; rl = 1; } rx /= rl; rz /= rl;
  const ux = -fy * rz, uy = -fz * rx + fx * rz, uz = fy * rx, focal = 1 / Math.tan((camera.fov * Math.PI / 180) / 2);
  return residents.map((_, index) => {
    const spot = spots[index]; if (!spot || !(width > 0) || !(height > 0)) return { x: 0, y: 0, show: false, depth: Infinity };
    const dx = spot.x - camera.x, dy = walkTagY - camera.y, dz = spot.z - camera.z, cx = dx * rx + dz * rz, cy = dx * ux + dy * uy + dz * uz, cz = dx * fx + dy * fy + dz * fz;
    if (cz <= 1e-4) return { x: 0, y: 0, show: false, depth: cz };
    const ndcX = (cx / cz) * (focal / aspect), ndcY = (cy / cz) * focal, x = (ndcX * 0.5 + 0.5) * width, y = (-ndcY * 0.5 + 0.5) * height;
    return { x, y, show: ndcX >= -1 && ndcX <= 1 && ndcY >= -1 && ndcY <= 1, depth: cz };
  });
}
/** #1714 T3. Indices of shown pills that overlap a nearer shown pill, so the farther pill can be hidden. */
export function walkTagHidden(placed: readonly WalkTagPlace[], rects: readonly ({ left: number; top: number; right: number; bottom: number } | null)[]): Set<number> {
  const order = placed.map((_, i) => i).filter(i => placed[i].show && rects[i]).sort((a, b) => placed[a].depth - placed[b].depth), kept: number[] = [], hidden = new Set<number>();
  for (const i of order) { const a = rects[i]!; if (kept.some(j => { const b = rects[j]!; return !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top); })) hidden.add(i); else kept.push(i); }
  return hidden;
}
