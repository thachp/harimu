/** #1445 slice 6c. NEXT_PUBLIC_HARIMU_CITY_VEHICLE is HARIMU_UI_PACK index 79. Only the exact string "true" enables it.
 *  The chassis footprint stays 0.9 by 1.7. lib/city-drive.ts physics is unchanged. The look follows placeKit: roof style, banner = nationCrest(id).mark.
 *  [ASSUMPTION] Every nation except Aurelle wears a canopy in that roof style. Aurelle is the horse cart from the Nov 18 city-drive mockup.
 *  #1638: the body is 70% of nationCrest(id).field and 30% of brown 0x6d5a45. The pennant stays the mark. Canopy pieces stay cabin cream 0xcbb98a.
 *  #1646: a mark band BAND tall runs along the bottom of the body. The body is shortened by BAND so the two meet and do not overlap. 0.08 is the pre-approved fallback, taken after the far chase-camera design check (0.06 read as a hairline).
 *  #1669: when the mark-to-stone contrast is under 3, a 0.02 KEYLINE (0x33281e) is cut from the band (the body's top and the part's bottom stay put). Low graphics keeps it.
 *  The crest is read from the id placeKit has already resolved, so an unknown id wears Kindle's field. No crest at all stays brown.
 *  sx, sy, sz are world sizes. The vehicle adds no motion of its own, so reduced motion stays the drive's existing camera bob. */
import { capitalProfiles } from './game-art.ts';
import { nationCrest } from './nation-crests.ts';
import { placeKit, type RoofStyle } from './place-kits.ts';

export const CITY_VEHICLE_FLAG = 'NEXT_PUBLIC_HARIMU_CITY_VEHICLE';
export function cityVehicleFlag(): string | undefined { try { return process.env.NEXT_PUBLIC_HARIMU_CITY_VEHICLE; } catch { return undefined; } }
export function cityVehicleEnabled(value: string | undefined = cityVehicleFlag()): boolean { return value === 'true'; }

const BROWN = 0x6d5a45, KEYLINE = 0x33281e, CABIN = 0xcbb98a, CREST = 0.7, BAND = 0.08, KEY = 0.02;
export type VehicleShape = 'box' | 'sphere' | 'cylinder';
export type VehiclePiece = { shape: VehicleShape; x: number; y: number; z: number; sx: number; sy: number; sz: number; color: number };
export type VehicleLook = { id: string; roof: RoofStyle; cart: boolean; banner: string; body: number; pieces: VehiclePiece[] };

/** 70% of the crest field and 30% BROWN per channel. A missing crest (no field) stays BROWN. */
export function vehicleBodyColor(field: string | null | undefined): number {
  if (field === undefined || field === null) return BROWN;
  const n = Number.parseInt(field.slice(1), 16);
  const ch = (shift: number) => Math.round(((n >> shift) & 255) * CREST + ((BROWN >> shift) & 255) * (1 - CREST));
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}
const box = (x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number): VehiclePiece => ({ shape: 'box', x, y, z, sx, sy, sz, color });
const relLum = (n: number) => [16, 8, 0].reduce((sum, shift) => { const s = ((n >> shift) & 255) / 255; return sum + (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4) * (shift === 16 ? 0.2126 : shift === 8 ? 0.7152 : 0.0722); }, 0);
/** Mark against that capital's stone. Under 3 the band reads as the stone (Aurelle, Ilmar, and any other faint pair). */
function faintMark(mark: number, nationId: string): boolean {
  const stone = capitalProfiles[nationId]?.palette.stone;
  if (stone === undefined) return false;
  const [hi, lo] = [relLum(mark), relLum(stone)].sort((a, b) => b - a);
  return (hi + 0.05) / (lo + 0.05) < 3;
}
/** Cut BAND off the bottom. The band is mark and shares the body's x/z size; the body keeps its top. A faint mark gives KEY of that band to a KEYLINE under it. */
function withTrim(part: VehiclePiece, mark: number, faint: boolean): VehiclePiece[] {
  const top = part.y + part.sy / 2, bottom = part.y - part.sy / 2, sy = part.sy - BAND, bandSy = faint ? BAND - KEY : BAND;
  const pieces = [{ ...part, y: top - sy / 2, sy }, box(part.x, bottom + (faint ? KEY : 0) + bandSy / 2, part.z, part.sx, bandSy, part.sz, mark)];
  if (faint) pieces.push(box(part.x, bottom + KEY / 2, part.z, part.sx, KEY, part.sz, KEYLINE));
  return pieces;
}
/** Highest surface at x,z. A sphere uses the shell; a box or wheel uses its top face. */
function coverTop(part: VehiclePiece, x: number, z: number): number | null {
  if (part.shape === 'sphere') {
    const rx = part.sx / 2, ry = part.sy / 2, rz = part.sz / 2, nx = (x - part.x) / rx, nz = (z - part.z) / rz, h2 = 1 - nx * nx - nz * nz;
    return h2 >= 0 ? part.y + ry * Math.sqrt(h2) : null;
  }
  return Math.abs(x - part.x) <= part.sx / 2 && Math.abs(z - part.z) <= part.sz / 2 ? part.y + part.sy / 2 : null;
}
/** Pole and cloth stay together. The pole bottom is the top of whatever piece is actually under it. */
function pennant(parts: VehiclePiece[], mark: number): VehiclePiece[] {
  const x = 0.3, z = -0.4, seat = parts.reduce((top, part) => Math.max(top, coverTop(part, x, z) ?? 0), 0);
  return [box(0.16, seat + 0.32, z, 0.22, 0.14, 0.03, mark), box(x, seat + 0.2, z, 0.04, 0.4, 0.04, BROWN)];
}

/** Flag off returns null, so the drive keeps today's brown box and cabin. Low graphics drops the peak and the upper tier, and keeps the pennant pole with its cloth, the trim band, and the keyline. */
export function vehicleLook(nationId: string, low = false): VehicleLook | null {
  if (!cityVehicleEnabled()) return null;
  const kit = placeKit(nationId), body = vehicleBodyColor(nationCrest(kit.id)?.field), mark = Number.parseInt(kit.banner.slice(1), 16), faint = faintMark(mark, kit.id);
  if (kit.id === 'aurelle') {
    const trimmed = withTrim(box(0, 0.32, -0.2, 0.78, 0.18, 0.94, body), mark, faint), bed = trimmed[0], horse = box(0, 0.32, 0.52, 0.22, 0.16, 0.36, BROWN), head = box(0, 0.44, 0.74, 0.12, 0.12, 0.18, BROWN);
    const legs = [-1, 1].flatMap(side => [0.4, 0.62].map(z => box(side * 0.07, 0.12, z, 0.05, 0.24, 0.05, BROWN)));
    const shafts = [-1, 1].map(side => box(side * 0.15, 0.38, 0.38, 0.04, 0.04, 0.48, BROWN));
    const wheels = [-0.36, 0.36].map(x => ({ shape: 'cylinder' as const, x, y: 0.16, z: -0.2, sx: 0.08, sy: 0.3, sz: 0.3, color: BROWN }));
    const parts = [bed, ...wheels, horse, head, ...legs, ...shafts];
    return { id: kit.id, roof: kit.roof, cart: true, banner: kit.banner, body, pieces: [...parts, ...trimmed.slice(1), ...pennant(parts, mark)] };
  }
  const trimmed = withTrim(box(0, 0.42, 0, 0.9, 0.36, 1.7, body), mark, faint), chassis = trimmed[0];
  const canopy = kit.roof === 'gable' ? [box(0, 0.68, -0.12, 0.7, 0.14, 0.72, CABIN), ...(low ? [] : [box(0, 0.89, -0.12, 0.2, 0.28, 0.7, CABIN)])]
    : kit.roof === 'stepped' ? [box(0, 0.66, -0.1, 0.74, 0.12, 0.76, CABIN), ...(low ? [] : [box(0, 0.8, -0.1, 0.4, 0.16, 0.42, CABIN)])]
    : kit.roof === 'dome' ? [{ shape: 'sphere' as const, x: 0, y: 0.78, z: -0.1, sx: 0.52, sy: 0.36, sz: 0.52, color: CABIN }]
    : [box(0, 0.66, -0.1, 0.72, 0.1, 0.74, CABIN)];
  const parts = [chassis, ...canopy];
  return { id: kit.id, roof: kit.roof, cart: false, banner: kit.banner, body, pieces: [...parts, ...trimmed.slice(1), ...pennant(parts, mark)] };
}
