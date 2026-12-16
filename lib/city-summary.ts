/** #1727 ARC item (b), from #1747 items 3–5: a stable city id in world reads and a public city summary for visitors, behind
 *  HARIMU_CITY_ID_SUMMARY_ENABLED (GRAY 135). The city id is the catalog slug `City.id` (lib/cities.ts), never a display name; founded cities keep
 *  their stored world_cities.id. CityPresence is keyed nationId:cityId (spec §7.1), so every id travels with its nationId, and the summary adds
 *  presenceKey. Stored state only: one SELECT of world_cities.tier for a founded city or when tier growth is on; never advanceWorld, never a write.
 *  Public fields only: no presence counts, residents, wallets, locations or founder. */
import type { GameDatabase } from './database-contract.ts';
import { flagOn } from './flag-pack.mjs';
import { capitalCityForNation, cityForNation, outpostCityForNation } from './cities.ts';
import { cityTierUnlockFields } from './city-tier.ts';
import { districtLabels } from './neighborhood-walk.ts';
import { cityPresenceKey } from './city-presence.ts';

export const CITY_ID_SUMMARY_FLAG = 'HARIMU_CITY_ID_SUMMARY_ENABLED';
export const cityIdSummaryEnabled = (env: unknown) => flagOn(env, CITY_ID_SUMMARY_FLAG);
export const citySummaryCache = 'public, s-maxage=60';

const nations = ['kindle', 'korund', 'aurelle', 'fulmara', 'meridian', 'confluence', 'ilmar', 'hoarvale', 'veldwood', 'varkand'] as const;
const foundedId = /^city-([a-z]+)-(\d+)-(\d+)$/;
type Nation = { id: string; capital?: unknown };

/** Flag on: each nation gets capitalCityId, the capital's catalog slug (null if the nation has no catalog capital). Flag off: the same array, untouched. */
export function withCapitalCityIds<T extends Nation>(list: T[], env: unknown): (T | (T & { capitalCityId: string | null }))[] {
  if (!cityIdSummaryEnabled(env)) return list;
  return list.map(n => ({ ...n, capitalCityId: capitalCityForNation(n.id)?.id ?? null }));
}

export type PublicCity = { cityId: string; nationId: string; name: string; capital: boolean; role: string; kind: 'catalog' | 'outpost' | 'founded' };
/** Resolve a city id to a public city: catalog residents (a gated resident only while its flag is on, as cityForNation), frontier outposts, then founded cities. */
export async function resolvePublicCity(db: GameDatabase, cityId: string): Promise<(PublicCity & { tier?: number }) | null> {
  if (!/^[a-z0-9-]{1,64}$/.test(cityId)) return null;
  for (const nationId of nations) {
    const catalog = cityForNation(nationId, cityId);
    if (catalog) return { cityId: catalog.id, nationId, name: catalog.name, capital: catalog.capital, role: catalog.role, kind: 'catalog' };
    const outpost = outpostCityForNation(nationId);
    if (outpost?.id === cityId) return { cityId: outpost.id, nationId, name: outpost.name, capital: false, role: outpost.role, kind: 'outpost' };
  }
  const m = foundedId.exec(cityId);
  if (!m || !(nations as readonly string[]).includes(m[1])) return null;
  const row = await db.prepare('SELECT id, nation_id, name, tier FROM world_cities WHERE id=?').bind(cityId).first<{ id: string; nation_id: string; name: string; tier: number }>();
  if (!row || row.nation_id !== m[1]) return null;
  return { cityId: row.id, nationId: row.nation_id, name: row.name, capital: false, role: 'Founded city', kind: 'founded', tier: Number(row.tier) };
}

export async function readCitySummary(db: GameDatabase, env: unknown, cityId: string) {
  const city = await resolvePublicCity(db, cityId);
  if (!city) return null;
  let tier = 1;
  if (city.kind === 'founded') tier = city.tier ?? 1;
  else if (flagOn(env, 'HARIMU_CITY_TIER_GROWTH_ENABLED')) {
    const row = await db.prepare('SELECT tier FROM world_cities WHERE id=?').bind(city.cityId).first<{ tier: number }>();
    if (row) tier = Number(row.tier);
  }
  const { tierName, districtSlots } = cityTierUnlockFields(tier);
  return { cityId: city.cityId, nationId: city.nationId, presenceKey: cityPresenceKey(city.nationId, city.cityId), name: city.name, capital: city.capital,
    role: city.role, kind: city.kind, tier, tierName, districtSlots, districts: districtLabels(districtSlots) };
}
