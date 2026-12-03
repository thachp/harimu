/** #1445 slice 3. NEXT_PUBLIC_HARIMU_CITY_DRIVE is HARIMU_UI_PACK index 73. Only "true" enables it.
 *  Slice 6b: NEXT_PUBLIC_HARIMU_CITY_KITS is HARIMU_UI_PACK index 78. Only "true" enables it. */
import { districtLabels, rememberDistrict } from './neighborhood-walk.ts';
import { placeKit, roofPose, type PlaceKit } from './place-kits.ts';
export const CITY_DRIVE_FLAG = 'NEXT_PUBLIC_HARIMU_CITY_DRIVE';
export function cityDriveFlag(): string | undefined { try { return process.env.NEXT_PUBLIC_HARIMU_CITY_DRIVE; } catch { return undefined; } }
export function cityDriveEnabled(value: string | undefined = cityDriveFlag()): boolean { return value === 'true'; }
/** Roof words and the width and height numbers live in place-kits. They are [ASSUMPTION]s, same as slice 6a. */
export const CITY_KITS_FLAG = 'NEXT_PUBLIC_HARIMU_CITY_KITS';
export function cityKitsFlag(): string | undefined { try { return process.env.NEXT_PUBLIC_HARIMU_CITY_KITS; } catch { return undefined; } }
export function cityKitsEnabled(value: string | undefined = cityKitsFlag()): boolean { return value === 'true'; }
export function cityDriveKit(nationId: string): PlaceKit | null { return cityKitsEnabled() ? placeKit(nationId) : null; }
export type CityPiece = { sx: number; sy: number; sz: number; y: number };
export type CityNear = { wall: CityPiece; roof: CityPiece; sphere: boolean; cap: CityPiece | null };
/** [ASSUMPTION] Neighbours sit on a 1.55 grid, so a kit footprint wider than 1.45 reads as one slab. No kit stays 1. */
export function cityFootprintScale(block: { w: number }, kit: PlaceKit | null): number {
  if (!kit || !(block.w > 0)) return 1;
  return Math.min(kit.width, 1.45 / block.w);
}
/** No kit is today's near block: the same box and flat roof slab. The block's x and z stay put. Height and roof style stay the kit's. A roof or cap wider than 1.5 is scaled down on x and z. */
const roofFit = (piece: CityPiece): CityPiece => { const span = Math.max(piece.sx, piece.sz); if (!(span > 1.5)) return piece; const k = 1.5 / span; return { sx: Math.min(1.5, piece.sx * k), sy: piece.sy, sz: Math.min(1.5, piece.sz * k), y: piece.y }; };
export function cityNearPose(block: { w: number; d: number; h: number }, kit: PlaceKit | null, low = false): CityNear {
  if (!kit) return { wall: { sx: block.w, sy: block.h, sz: block.d, y: block.h / 2 }, roof: { sx: block.w * 1.12, sy: 0.36, sz: block.d * 1.12, y: block.h + 0.2 }, sphere: false, cap: null };
  const span = cityFootprintScale(block, kit), w = block.w * span, d = block.d * span, h = block.h * kit.height, pose = roofPose(kit.roof, w, h, low);
  return { wall: { sx: w, sy: h, sz: d, y: h / 2 }, roof: roofFit(pose.piece), sphere: pose.sphere, cap: pose.cap ? roofFit(pose.cap) : null };
}
/** Far blocks use the same capped wall as the near block when a kit is on, and today's unscaled box when it is off. */
export function cityFarPose(block: { w: number; d: number; h: number }, kit: PlaceKit | null): CityPiece {
  if (!kit) return { sx: block.w, sy: block.h, sz: block.d, y: block.h / 2 };
  return cityNearPose(block, kit).wall;
}
export type Spot = { x: number; z: number };
export type Block = Spot & { w: number; d: number; h: number };
export type Gate = Spot & { label: string };
const ang = (i: number, n: number) => (Math.PI * 2 * i) / Math.max(n, 1) - Math.PI / 2;
export function gateLayout(slots: number | null | undefined): Gate[] {
  const labels = districtLabels(slots);
  return labels.map((label, i) => { const a = ang(i, labels.length); return { label, x: Math.sin(a) * 15, z: Math.cos(a) * 15 }; });
}
export function cityBlocks(low = false, riverX = 8): Block[] {
  const rays = [6, 8].flatMap(n => Array.from({ length: n }, (_, i) => ang(i, n))).filter(ray => Math.min(Math.abs(Math.sin(ray)), Math.abs(Math.cos(ray))) > 0.2), blocks: Block[] = [];
  for (let ix = -8; ix <= 8; ix++) for (let iz = -8; iz <= 8; iz++) {
    const x = ix * 1.55, z = iz * 1.55, dist = Math.hypot(x, z), a = Math.atan2(x, z);
    if (!x || !z || Math.abs(x - riverX) < 1.5 || dist < 3.3 || dist > 12.5 || rays.some(ray => { let d = Math.abs(a - ray); if (d > Math.PI) d = Math.PI * 2 - d; return dist * Math.sin(d) < 1.05; })) continue;
    blocks.push({ x, z, w: 1.2, d: 1.2, h: 0.65 + (1 - dist / 13) * 1.85 });
  }
  if (blocks.length % 2) blocks.pop(); return low ? blocks.filter((_, i) => i % 2 === 0) : blocks;
}
export function driveStep(x: number, z: number, yaw: number, throttle: number, steer: number, blocks: readonly Block[], scale = 1): { x: number; z: number; yaw: number } {
  const nextYaw = yaw - Math.max(-1, Math.min(1, steer)) * 0.05;
  let nx = x + Math.sin(nextYaw) * throttle * 0.26, nz = z + Math.cos(nextYaw) * throttle * 0.26;
  for (const block of blocks) {
    const dx = nx - block.x, dz = nz - block.z, min = (block.w * scale) / 2 + 0.35, len = Math.hypot(dx, dz);
    if (len < min) { nx = block.x + (len ? dx / len : 1) * min; nz = block.z + (len ? dz / len : 0) * min; }
  }
  return { x: Math.max(-17.5, Math.min(17.5, nx)), z: Math.max(-17.5, Math.min(17.5, nz)), yaw: nextYaw };
}
export function gateHit(x: number, z: number, gates: readonly Spot[], radius = 1.75): number {
  let best = -1, bestD = radius * radius;
  gates.forEach((gate, index) => { const d = (gate.x - x) ** 2 + (gate.z - z) ** 2; if (d <= bestD) { bestD = d; best = index; } });
  return best;
}
export function minimapPoint(x: number, z: number, size: number, span = 18): { x: number; y: number } {
  const half = size / 2; return { x: half + (x / span) * (half - 6), y: half - (z / span) * (half - 6) };
}
/** Drive-here with no scene, and a reduced-motion cut, use the walk row's talk guard. */
export function driveEntry(talk: boolean, onWalk: (() => void) | undefined, enter: () => void) { if (talk) onWalk?.(); enter(); }
export function driveToward(x: number, z: number, yaw: number, gate: Spot): { steer: number; throttle: number } {
  let diff = Math.atan2(gate.x - x, gate.z - z) - yaw; while (diff > Math.PI) diff -= Math.PI * 2; while (diff < -Math.PI) diff += Math.PI * 2;
  return { steer: Math.max(-1, Math.min(1, -diff * 4)), throttle: Math.abs(diff) < 0.35 ? 1 : 0 };
}
const headingGap = (x: number, z: number, yaw: number, gate: Spot) => { let diff = Math.atan2(gate.x - x, gate.z - z) - yaw; while (diff > Math.PI) diff -= Math.PI * 2; while (diff < -Math.PI) diff += Math.PI * 2; return diff; };
const castClear = (x: number, z: number, yaw: number, blocks: readonly Block[], scale: number, steps: number) => {
  let px = x, pz = z, travelled = 0;
  for (let i = 0; i < steps; i++) {
    px += Math.sin(yaw) * 0.35; pz += Math.cos(yaw) * 0.35;
    for (const block of blocks) { const min = (block.w * scale) / 2 + 0.35; if (Math.hypot(px - block.x, pz - block.z) < min) return travelled; }
    travelled += 0.35;
  }
  return travelled;
};
/** [ASSUMPTION] Positive is right (yaw decreases). The open side is the one whose casts at 0.5, 1 and 1.5 rad travel farther. */
export function driveOpenSteer(x: number, z: number, yaw: number, blocks: readonly Block[], scale = 1): number {
  let left = 0, right = 0;
  for (const turn of [0.5, 1, 1.5]) { left += castClear(x, z, yaw + turn, blocks, scale, 8); right += castClear(x, z, yaw - turn, blocks, scale, 8); }
  if (left === right) return 0;
  return left > right ? -1 : 1;
}
export type DriveChase = { stuck: number; best: number; side: number };
export const driveChaseStart = (): DriveChase => ({ stuck: 0, best: Infinity, side: 0 });
/** [ASSUMPTION] Kits-on autopilot. driveToward until the gate distance fails to drop by 0.02 for 45 frames, then hold a steer toward the open side. A clear heading resumes driveToward. 480 stalled frames drops the chase. */
export function driveChase(x: number, z: number, yaw: number, gate: Spot, blocks: readonly Block[], scale: number, prev: DriveChase): { steer: number; throttle: number; next: DriveChase; drop: boolean } {
  const dist = Math.hypot(gate.x - x, gate.z - z);
  let { stuck, best, side } = prev;
  if (dist < best - 0.02) { best = dist; stuck = 0; side = 0; } else stuck += 1;
  if (stuck >= 480) return { steer: 0, throttle: 0, next: driveChaseStart(), drop: true };
  const aim = driveToward(x, z, yaw, gate);
  if (stuck < 45) return { steer: aim.steer, throttle: aim.throttle, next: { stuck, best, side }, drop: false };
  if (!side) side = driveOpenSteer(x, z, yaw, blocks, scale) || (headingGap(x, z, yaw, gate) > 0 ? -1 : 1);
  const next = { stuck, best, side };
  if (castClear(x, z, yaw, blocks, scale, 6) >= 1.4) { const gap = Math.abs(headingGap(x, z, yaw, gate)); return { steer: aim.steer, throttle: gap < 0.6 ? 1 : aim.throttle, next, drop: false }; }
  return { steer: side, throttle: 1, next, drop: false };
}
type Ask = { index: number };
const waits = new Set<(ask: Ask) => void>();
export function driveHere(index: number): boolean { if (!waits.size) return false; for (const fn of waits) fn({ index }); return true; }
export function onDriveHere(fn: (ask: Ask) => void): () => void { waits.add(fn); return () => { waits.delete(fn); }; }
export function enterDistrict(index: number, onView: (view: 'neighborhood') => void) { rememberDistrict(index); onView('neighborhood'); }
/** The square place opens the existing square scene. The drive listens and steps aside. */
export const citySquareEvent = 'harimu-square-open';
export function openCitySquare(): void { try { if (typeof window !== 'undefined') window.dispatchEvent(new Event(citySquareEvent)); } catch { /* no window */ } }
