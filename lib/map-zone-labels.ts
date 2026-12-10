/** Zone vocabulary of the world map (#66, docs 6.1/6.2), split out of lib/map-zones.ts (#491). Import-free on purpose: lib/map-zones.ts now imports the nation registry, which plain-Node component tests cannot resolve (extensionless imports), and app/world-zones.tsx only needs these labels. */
export type Zone = 'heartland' | 'frontier' | 'wildlands' | 'commons' | 'sea_lanes';
export const zoneOrder: readonly Zone[] = ['heartland', 'frontier', 'wildlands', 'commons', 'sea_lanes'];
export const zoneLabels: Record<Zone, string> = { heartland: 'Heartland', frontier: 'Frontier', wildlands: 'Wildlands', commons: 'The Commons', sea_lanes: 'Sea lanes' };
/** #1632: NEXT_PUBLIC client flag, HARIMU_UI_PACK index 83. One definition; the squares route and the inspector both use it. */
export const CLIMATE_BIOME_FLAG = 'NEXT_PUBLIC_HARIMU_CLIMATE_BIOME';
/** #1675: NEXT_PUBLIC client flag, HARIMU_UI_PACK index 84. Adds sea_lanes to the published zone list. The CHECK is not gated. */
export const SEA_LANES_FLAG = 'NEXT_PUBLIC_HARIMU_SEA_LANES';
export const seaLanesListed = (value: string | undefined) => value === 'true';
/** Flag off keeps today's four-zone order. Flag on appends sea_lanes. */
export const listedZoneOrder = (on: boolean): readonly Zone[] => on ? zoneOrder : zoneOrder.filter(z => z !== 'sea_lanes');
const publish = (record: Record<Zone, string>, on: boolean): Record<string, string> => {
  if (on) return record;
  const out: Record<string, string> = {};
  for (const z of zoneOrder) if (z !== 'sea_lanes') out[z] = record[z];
  return out;
};
export const acquisitionRules: Record<Zone, string> = {
  heartland: 'Never capturable',
  frontier: 'Purchasable when unclaimed; transferable by treaty; capturable in war',
  wildlands: 'Purchasable when unclaimed from the World Registry, or claimed by founding a city',
  commons: 'Cannot be bought. Claimed only by war or treaty (or a joint-development agreement)',
  sea_lanes: 'Not ownable',
};
export const publishedZoneLabels = (on: boolean) => publish(zoneLabels, on);
export const publishedAcquisitionRules = (on: boolean) => publish(acquisitionRules, on);
