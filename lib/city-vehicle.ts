/** #1445 slice 6c. NEXT_PUBLIC_HARIMU_CITY_VEHICLE is HARIMU_UI_PACK index 79. Only the exact string "true" enables it.
 *  The chassis footprint stays 0.9 by 1.7. lib/city-drive.ts physics is unchanged. The look follows placeKit: roof style, banner = nationCrest(id).mark.
 *  [ASSUMPTION] Every nation except Aurelle wears a canopy in that roof style. Aurelle is the horse cart from the Nov 18 city-drive mockup.
 *  [ASSUMPTION] Body colour is 58% of today's brown 0x6d5a45 and 42% of the banner. Canopy pieces stay today's cabin cream 0xcbb98a.
 *  sx, sy, sz are world sizes. The vehicle adds no motion of its own, so reduced motion stays the drive's existing camera bob. */
import { placeKit, type RoofStyle } from './place-kits.ts';

export const CITY_VEHICLE_FLAG = 'NEXT_PUBLIC_HARIMU_CITY_VEHICLE';
export function cityVehicleFlag(): string | undefined { try { return process.env.NEXT_PUBLIC_HARIMU_CITY_VEHICLE; } catch { return undefined; } }
export function cityVehicleEnabled(value: string | undefined = cityVehicleFlag()): boolean { return value === 'true'; }

const BROWN = 0x6d5a45, CABIN = 0xcbb98a;
export type VehicleShape = 'box' | 'sphere' | 'cylinder';
export type VehiclePiece = { shape: VehicleShape; x: number; y: number; z: number; sx: number; sy: number; sz: number; color: number };
export type VehicleLook = { id: string; roof: RoofStyle; cart: boolean; banner: string; body: number; pieces: VehiclePiece[] };

export function vehicleBodyColor(banner: string): number {
  const n = Number.parseInt(banner.slice(1), 16);
  const ch = (shift: number) => Math.round(((n >> shift) & 255) * 0.42 + ((BROWN >> shift) & 255) * 0.58);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}
const box = (x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number): VehiclePiece => ({ shape: 'box', x, y, z, sx, sy, sz, color });

/** Flag off returns null, so the drive keeps today's brown box and cabin. Low graphics drops the peak, the upper tier, and the pennant pole. */
export function vehicleLook(nationId: string, low = false): VehicleLook | null {
  if (!cityVehicleEnabled()) return null;
  const kit = placeKit(nationId), body = vehicleBodyColor(kit.banner), mark = Number.parseInt(kit.banner.slice(1), 16);
  const pennant = [box(0.16, 1.02, -0.4, 0.22, 0.14, 0.03, mark), ...(low ? [] : [box(0.3, 0.9, -0.4, 0.04, 0.4, 0.04, BROWN)])];
  if (kit.id === 'aurelle') {
    const bed = box(0, 0.32, -0.2, 0.78, 0.18, 0.94, body), horse = box(0, 0.22, 0.54, 0.26, 0.4, 0.48, BROWN);
    const wheels = [-0.36, 0.36].map(x => ({ shape: 'cylinder' as const, x, y: 0.16, z: -0.2, sx: 0.08, sy: 0.3, sz: 0.3, color: BROWN }));
    return { id: kit.id, roof: kit.roof, cart: true, banner: kit.banner, body, pieces: [bed, ...wheels, horse, ...pennant] };
  }
  const chassis = box(0, 0.42, 0, 0.9, 0.36, 1.7, body);
  const canopy = kit.roof === 'gable' ? [box(0, 0.68, -0.12, 0.7, 0.14, 0.72, CABIN), ...(low ? [] : [box(0, 0.89, -0.12, 0.2, 0.28, 0.7, CABIN)])]
    : kit.roof === 'stepped' ? [box(0, 0.66, -0.1, 0.74, 0.12, 0.76, CABIN), ...(low ? [] : [box(0, 0.8, -0.1, 0.4, 0.16, 0.42, CABIN)])]
    : kit.roof === 'dome' ? [{ shape: 'sphere' as const, x: 0, y: 0.78, z: -0.1, sx: 0.52, sy: 0.36, sz: 0.52, color: CABIN }]
    : [box(0, 0.66, -0.1, 0.72, 0.1, 0.74, CABIN)];
  return { id: kit.id, roof: kit.roof, cart: false, banner: kit.banner, body, pieces: [chassis, ...canopy, ...pennant] };
}
