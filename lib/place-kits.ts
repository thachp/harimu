/** #1445 slice 6a. Per-nation building recipes for the place scenes.
 *  NEXT_PUBLIC_HARIMU_PLACE_KITS is HARIMU_UI_PACK index 77. Only the exact string "true" enables it.
 *  Landmark and spacing are capitalProfiles. The banner is nationCrest(id).mark.
 *  Roof words other than Ilmar's documented glass domes, and the width and height numbers, are [ASSUMPTION]s. */
import { capitalProfiles } from './game-art.ts';
import { nationCrest } from './nation-crests.ts';

export const PLACE_KITS_FLAG = 'NEXT_PUBLIC_HARIMU_PLACE_KITS';
export function placeKitsFlag(): string | undefined { try { return process.env.NEXT_PUBLIC_HARIMU_PLACE_KITS; } catch { return undefined; } }
export function placeKitsEnabled(value: string | undefined = placeKitsFlag()): boolean { return value === 'true'; }

export type RoofStyle = 'gable' | 'flat' | 'stepped' | 'dome';
export type PlaceKit = { id: string; roof: RoofStyle; width: number; height: number; spacing: number; landmark: 'fountain' | 'spire' | 'forum' | 'beacon'; banner: string };
export type RoofPiece = { sx: number; sy: number; sz: number; y: number };
export type RoofPose = { sphere: boolean; piece: RoofPiece; cap: RoofPiece | null };

/** Massing read from art direction §24. Spacing stays the profile's own number. */
const mass: Record<string, { roof: RoofStyle; width: number; height: number }> = {
  kindle: { roof: 'flat', width: 1.12, height: 0.86 },
  confluence: { roof: 'gable', width: 0.74, height: 1.28 },
  meridian: { roof: 'flat', width: 1.34, height: 0.72 },
  korund: { roof: 'stepped', width: 1.2, height: 1.46 },
  aurelle: { roof: 'stepped', width: 0.66, height: 1.7 },
  ilmar: { roof: 'dome', width: 1, height: 0.94 },
  hoarvale: { roof: 'gable', width: 1.16, height: 0.7 },
  varkand: { roof: 'flat', width: 1.4, height: 0.62 },
  veldwood: { roof: 'gable', width: 0.9, height: 1.1 },
  fulmara: { roof: 'gable', width: 0.62, height: 1.52 },
};
export const placeNationIds = Object.keys(capitalProfiles);

export function placeKit(nationId: string): PlaceKit {
  const id = Object.hasOwn(mass, nationId) && Object.hasOwn(capitalProfiles, nationId) ? nationId : 'kindle';
  const shape = mass[id], profile = capitalProfiles[id];
  return { id, roof: shape.roof, width: shape.width, height: shape.height, spacing: profile.spacing, landmark: profile.landmark, banner: nationCrest(id)?.mark ?? '#f6ead3' };
}
export function kitSignature(kit: PlaceKit) { return [kit.roof, kit.width, kit.height, kit.spacing, kit.landmark, kit.banner].join('|'); }

export type HouseShape = { x: number; z: number; wall: [number, number, number]; wallY: number; roof: [number, number, number]; roofY: number; sphere: [number, number, number] | null };
/** Flag off returns today's walk plot: the same box sizes, centres and place. */
export function housePlot(house: { x: number; z: number }, kit: PlaceKit | null): HouseShape {
  if (!kit) return { x: house.x, z: house.z, wall: [1.7, 1.3, 1.5], wallY: 0.75, roof: [1.9, 0.45, 1.7], roofY: 1.55, sphere: null };
  const w = kit.width, wallH = 1.3 * kit.height, wall: [number, number, number] = [1.7 * w, wallH, 1.5 * w], wallY = 0.1 + wallH / 2, top = 0.1 + wallH, x = house.x * kit.spacing, z = house.z * kit.spacing;
  if (kit.roof === 'dome') { const sy = 0.72 * w; return { x, z, wall, wallY, roof: [1, 1, 1], roofY: top + sy * 0.2, sphere: [1.2 * w, sy, 1.05 * w] }; }
  const rh = kit.roof === 'gable' ? 0.64 : kit.roof === 'stepped' ? 0.26 : 0.2, roof: [number, number, number] = kit.roof === 'gable' ? [0.72 * w, rh, 1.75 * w] : kit.roof === 'stepped' ? [1.45 * w, rh, 1.25 * w] : [1.95 * w, rh, 1.75 * w];
  return { x, z, wall, wallY, roof, roofY: top + rh / 2, sphere: null };
}
/** Distance from a plot centre the walk must keep. The flag-off plot is exactly 1.35. A dome uses the sphere's x and z extents. */
export function plotReach(shape: HouseShape): number {
  if (!shape.sphere && shape.wall[0] === 1.7 && shape.wall[1] === 1.3 && shape.wall[2] === 1.5 && shape.roof[0] === 1.9 && shape.roof[1] === 0.45 && shape.roof[2] === 1.7) return 1.35;
  const spanX = shape.sphere ? shape.sphere[0] : Math.max(shape.wall[0], shape.roof[0]), spanZ = shape.sphere ? shape.sphere[2] : Math.max(shape.wall[2], shape.roof[2]);
  return Math.max(1.35, Math.hypot(spanX / 2, spanZ / 2) + 0.22);
}
/** Placeholder sizes (#1708). Every top stays under the 1.7 walk camera. Low graphics keeps every landmark piece and drops only the banner cloth. */
export const walkCamera = 1.7;
export const landmarkBlock = { x: 0, z: 0, reach: 0.7 };
/** The crest banner pole stands at (0.95, 0) (#1708). */
export const poleBlock = { x: 0.95, z: 0, reach: 0.2 };
export type LandmarkPiece = { shape: 'box' | 'cylinder'; sx: number; sy: number; sz: number; x: number; y: number; z: number; color: number };
export function landmarkPieces(landmark: PlaceKit['landmark'], palette: { stone: number; trim: number }): LandmarkPiece[] {
  const { stone, trim } = palette, box = (sx: number, sy: number, sz: number, y: number, color: number): LandmarkPiece => ({ shape: 'box', sx, sy, sz, x: 0, y, z: 0, color }), cyl = (sx: number, sz: number, sy: number, x: number, y: number, color: number): LandmarkPiece => ({ shape: 'cylinder', sx, sy, sz, x, y, z: 0, color });
  const parts = landmark === 'fountain' ? [cyl(0.58, 0.58, 0.22, 0, 0.11, stone), cyl(0.05, 0.05, 1.28, 0, 0.86, trim)]
    : landmark === 'spire' ? [box(0.5, 0.28, 0.5, 0.14, stone), cyl(0.02, 0.14, 1.2, 0, 0.88, trim)]
    : landmark === 'forum' ? [cyl(0.08, 0.08, 1.38, -0.28, 0.69, stone), cyl(0.08, 0.08, 1.38, 0.28, 0.69, stone), box(0.72, 0.12, 0.2, 1.44, trim)]
    : [box(0.46, 0.4, 0.46, 0.2, stone), cyl(0.12, 0.12, 1.1, 0, 0.95, trim)];
  return parts;
}
/** Roof cap for a wall of footprint `w` whose top is `h`. `y` is the mesh centre. Low graphics drops the second piece. */
export function roofPose(roof: RoofStyle, w: number, h: number, low: boolean): RoofPose {
  const box = (sx: number, sy: number, sz: number, y: number): RoofPiece => ({ sx, sy, sz, y });
  if (roof === 'dome') return { sphere: true, piece: box(w * 0.92, w * 0.55, w * 0.92, h + w * 0.16), cap: null };
  if (roof === 'gable') return { sphere: false, piece: box(w * 0.42, 0.48, w, h + (low ? 0.24 : 0.36)), cap: low ? null : box(w * 1.08, 0.12, w * 1.08, h + 0.06) };
  if (roof === 'stepped') return { sphere: false, piece: box(w * 0.98, 0.2, w * 0.98, h + 0.1), cap: low ? null : box(w * 0.55, 0.18, w * 0.55, h + 0.29) };
  return { sphere: false, piece: box(w * 1.08, 0.16, w * 1.08, h + 0.08), cap: null };
}
