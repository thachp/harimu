import { applyIdempotencyKey } from '@/lib/idempotency-key'; // #1727 §8.3
import { travelBlock } from '@/lib/travel';
import { env } from 'cloudflare:workers';
import { authenticatedUserId } from '@/lib/auth';
import { getDatabase } from '@/lib/db';
import { isSameOriginCommand, readCommandObject } from '@/lib/command-request';
import { foundCity, parseFoundingCommand } from '@/lib/city-founding';
import { cityExpeditionTravelEnabled, departCityExpedition } from '@/lib/city-expedition-travel'; // #1537
import { cityImportsFields, citySpecialtyFields, cityCaptureNote, cityCivicUnitNote, cityGovernorFields } from '@/lib/cities'; // #996 / #1001 / #1002 / #1006 / #1007
import { cityTierName, cityTierUnlockFields, cityTierFestivalNote, cityTierPopulationNote } from '@/lib/city-tier'; // #952 / #979 / #984 / #1014
import { flagOn } from '@/lib/flag-pack.mjs'; // #988 / #1003

export const dynamic = 'force-dynamic';
const privateJson = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });

// #124: found a T1 city on Wildlands via the nation's flag-gated stub authority.
export async function POST(request: Request) {
  const userId = await authenticatedUserId(request);
  if (!userId) return privateJson({ error: 'Sign in required.' }, 401);
  const enabled = flagOn(env, 'HARIMU_CITY_FOUNDING_ENABLED');
  // #384 L1: flag off answers before the travel read or the citizen read (same body as foundCity's own refusal).
  if (!enabled) return privateJson({ error: 'City founding is not enabled yet.', reason: 'disabled' }, 403);
  { // #123: location-bound while travelling (QA1 on #264); no-op unless HARIMU_TRAVEL_ENABLED=true.
    const blocked = await travelBlock(await getDatabase(), userId, Math.floor(Date.now() / 1000), (env as unknown as { HARIMU_TRAVEL_ENABLED?: string }).HARIMU_TRAVEL_ENABLED === 'true');
    if (blocked) return privateJson({ error: blocked, reason: 'traveling' }, 409);
  }
  if (!isSameOriginCommand(request)) return privateJson({ error: 'Same-origin request required.' }, 403);
  let body: Record<string, unknown>;
  try { body = await readCommandObject(request, 2048); } catch { return privateJson({ error: 'Send a founding command.', reason: 'bad_request' }, 400); }
  { const idem = applyIdempotencyKey(request, body); if (idem.refusal) return idem.refusal; body = idem.body; } // #1727 §8.3: Idempotency-Key fills an absent requestId, GRAY 133
  const command = parseFoundingCommand(body);
  if (!command) return privateJson({ error: 'Send action, integer x/y, a 2–40 letter city name and a requestId.', reason: 'bad_request' }, 400);
  const db = await getDatabase();
  const citizen = await db.prepare('SELECT nation_id FROM citizens WHERE clerk_user_id=?').bind(userId).first<{ nation_id: string }>();
  const now = Math.floor(Date.now() / 1000);
  const result = cityExpeditionTravelEnabled(env)
    ? await departCityExpedition(db, userId, citizen?.nation_id ?? null, command, now, enabled, env)
    : await foundCity(db, userId, citizen?.nation_id ?? null, command, now, enabled, env);
  if (!result.ok) return privateJson({ error: result.error, reason: result.reason }, result.status);
  if (!('city' in result)) return privateJson(result, 202);
  // #952: flag off keeps the founding body (tier 1, no tier name). Flag on names the stored tier.
  // #979: unlocks flag adds districtSlots + unlocks (and tierName) from the doc table; flag off leaves the body unchanged.
  // #984: festival-note flag adds festivalNote from the Cities tier table; flag off leaves the body unchanged.
  // #996: specialty flag adds specialtyRole/specialtyNote when the city is in the catalog (founded cities omit).
  // #1002: capture-note flag adds captureNote for catalog/outpost cities (founded cities omit until square-zone lookup).
  // #1006: civic-unit flag adds civicUnitNote from the nation map (Aurelle/Meridian omit).
  // #1001: imports flag adds importsNote when the catalog role is Port or Trade zone (founded cities omit).
  // #1014: population-note flag adds populationNote from the Cities tier table; flag off leaves the body unchanged.
  // #1007: governor flag adds governorNote/governorAi from nation + tier (T1: not-yet note).
  const growth = flagOn(env, 'HARIMU_CITY_TIER_GROWTH_ENABLED');
  const unlocksOn = flagOn(env, 'HARIMU_CITY_TIER_UNLOCKS_ENABLED');
  const noteOn = flagOn(env, 'HARIMU_CITY_TIER_FESTIVAL_NOTE_ENABLED');
  const specialtyOn = flagOn(env, 'HARIMU_CITY_SPECIALTY_NOTE_ENABLED');
  const captureOn = flagOn(env, 'HARIMU_CITY_CAPTURE_NOTE_ENABLED');
  const civicOn = flagOn(env, 'HARIMU_CITY_CIVIC_UNIT_NOTE_ENABLED');
  const importsOn = flagOn(env, 'HARIMU_CITY_IMPORTS_NOTE_ENABLED'); // direct string still wins
  const populationOn = flagOn(env, 'HARIMU_CITY_TIER_POPULATION_NOTE_ENABLED'); // #1014
  const governorOn = flagOn(env, 'HARIMU_CITY_GOVERNOR_NOTE_ENABLED');
  const tier = growth ? result.city.tier : 1;
  let city: Record<string, unknown> = growth ? { ...result.city, tier, tierName: cityTierName(tier) } : { ...result.city, tier };
  if (unlocksOn) city = { ...city, ...cityTierUnlockFields(tier) };
  if (noteOn) city = { ...city, festivalNote: cityTierFestivalNote(tier) };
  if (specialtyOn) { const s = citySpecialtyFields(result.city.nationId, result.city.id); if (s) city = { ...city, ...s }; }
  if (captureOn) { const n = cityCaptureNote(result.city.nationId, result.city.id); if (n) city = { ...city, captureNote: n }; }
  if (civicOn) { const n = cityCivicUnitNote(result.city.nationId); if (n) city = { ...city, civicUnitNote: n }; }
  if (importsOn) { const n = cityImportsFields(result.city.nationId, result.city.id); if (n) city = { ...city, ...n }; }
  if (populationOn) city = { ...city, populationNote: cityTierPopulationNote(tier) };
  if (governorOn) city = { ...city, ...cityGovernorFields(result.city.nationId, tier) };
  return privateJson({ ...result, city });
}
