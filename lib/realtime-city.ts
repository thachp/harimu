/** #1727 (ARC ruling 7788465869, slice 2): topic city:<slug> on GET /api/realtime behind HARIMU_REALTIME_CITY_ENABLED (GRAY 140,
 *  dense index 139). <slug> is the bare city slug GET /api/cities/summary takes (resolvePublicCity); the CityPresence Durable
 *  Object stays keyed by presenceKey nationId:cityId (§7.1). A subscribe emits §7.2 city.presence at seq 1 (the current roster),
 *  and each later CityPresence roster change is pushed to the subscribed sockets at seq 2, 3, ... The per-topic seq is
 *  independent of the world topic's. Flag off: nothing here runs, so /api/realtime and /api/presence/ws are byte-identical.
 *  [ASSUMPTION] like /api/presence/ws, a roster is readable only by a signed-in citizen whose current city it is.
 *  [ASSUMPTION] data is the legacy roster plus the ids: {cityId, presenceKey, count, members[{name, nationId}], truncated}.
 *  [ASSUMPTION] ARC 7792520883: resync uses subscribe's auth and re-sends city.presence at ++seq. It does not set or clear
 *  subscribed. A socket with no entry yet gets one with subscribed false, so resync does not start live pushes, and a higher
 *  seq is never put back to 1. Unsubscribe of a resolved city sets subscribed false when an entry exists, sends no frame,
 *  keeps that seq, and does not re-check auth or the current city. An unknown slug is still not a city topic. Re-subscribe
 *  replaces the entry and starts again at seq 1. World counters are not this module's. */
import type { GameDatabase } from './database-contract.ts';
import type { CityLocation } from './city-location.ts';
import { flagOn } from './flag-pack.mjs';
import { cityPresenceKey, presenceRoster, type PresenceMessage } from './city-presence.ts';
import { resolvePublicCity } from './city-summary.ts';
import { buildEnvelope, encodeEnvelope } from './protocol-envelope.ts';

export const REALTIME_CITY_FLAG = 'HARIMU_REALTIME_CITY_ENABLED';
export const realtimeCityEnabled = (env: unknown) => flagOn(env, REALTIME_CITY_FLAG);
/** Internal Durable Object paths. The Worker only ever forwards /api/presence/ws and /api/realtime, so a client cannot reach them. */
export const CITY_ROSTER_PATH = '/__realtime/city-roster';
export const CITY_PUSH_PATH = '/__realtime/city-presence';

type Namespace = { idFromName(name: string): unknown; get(id: unknown): { fetch(request: Request): Promise<Response> } };
export type CityEnv = { CITY_PRESENCE?: Namespace; WORLD_REALTIME?: Namespace };
export type ReadCityLocation = (db: GameDatabase, userId: string, nationId: string, now: number) => Promise<CityLocation>;
/** Per socket, keyed by presenceKey. subscribed false is off the live push list and keeps seq; a missing field stays live. */
export type CitySubscriptions = Record<string, { topic: string; cityId: string; seq: number; subscribed?: boolean }>;
export type CitySubscribe = {
  getDatabase: () => Promise<GameDatabase>; env: unknown; userId: string | null; readCityLocation: ReadCityLocation;
  subs: CitySubscriptions; send: (frame: string) => void; fail: (error: string, reason?: string) => void; at: number;
};

/** city:<slug> to its city and presenceKey; null for another topic or an unknown slug (no read unless the id is a founded city's). */
export async function resolveCityTopic(db: GameDatabase, topic: unknown) {
  if (typeof topic !== 'string' || !topic.startsWith('city:')) return null;
  const city = await resolvePublicCity(db, topic.slice('city:'.length));
  return city ? { topic, cityId: city.cityId, nationId: city.nationId, presenceKey: cityPresenceKey(city.nationId, city.cityId) } : null;
}

/** The presenceKey this session may read: the citizen's current city, as /api/presence/ws joins. Null when signed out or not a citizen. */
export async function readableCityKey(db: GameDatabase, userId: string | null, readCityLocation: ReadCityLocation, now: number) {
  if (!userId) return null;
  const citizen = await db.prepare('SELECT nation_id FROM citizens WHERE clerk_user_id=?').bind(userId).first<{ nation_id: string }>();
  if (!citizen) return null;
  return cityPresenceKey(citizen.nation_id, (await readCityLocation(db, userId, citizen.nation_id, now)).currentCityId);
}

export function cityPresenceFrame(sub: CitySubscriptions[string], presenceKey: string, roster: PresenceMessage, at: number) {
  const data = { cityId: sub.cityId, presenceKey, count: roster.count, members: roster.members, truncated: roster.truncated };
  return encodeEnvelope(buildEnvelope('city.presence', data, { topic: sub.topic, seq: ++sub.seq, at }));
}

export async function readCityRoster(env: unknown, presenceKey: string): Promise<PresenceMessage> {
  const ns = (env as CityEnv | null)?.CITY_PRESENCE;
  if (!ns) return presenceRoster(presenceKey, []);
  const request = new Request(`https://city-presence${CITY_ROSTER_PATH}`, { headers: { 'X-Harimu-Presence-City': presenceKey } });
  return await (await ns.get(ns.idFromName(presenceKey)).fetch(request)).json() as PresenceMessage;
}

/** Handles one subscribe topic. False: not a known city topic (the caller sends its usual Unknown topic error). */
export async function subscribeCityTopic(topic: unknown, c: CitySubscribe): Promise<boolean> {
  if (typeof topic !== 'string' || !topic.startsWith('city:')) return false;
  const db = await c.getDatabase();
  const city = await resolveCityTopic(db, topic);
  if (!city) return false;
  if (!c.userId) { c.fail('Sign in required.', 'unauthorized'); return true; }
  if (await readableCityKey(db, c.userId, c.readCityLocation, c.at) !== city.presenceKey) { c.fail('Only your current city can be followed.', 'forbidden'); return true; }
  const sub = c.subs[city.presenceKey] = { topic, cityId: city.cityId, seq: 0 }; // a subscribe starts the topic at seq 1
  c.send(cityPresenceFrame(sub, city.presenceKey, await readCityRoster(c.env, city.presenceKey), c.at));
  return true;
}

type CityControl = Omit<CitySubscribe, 'subs'> & { hold: { cities?: CitySubscriptions } };

/** #1727 ARC 7792520883. False: not a known city topic (the caller sends its usual Unknown topic error). */
export async function controlCityTopic(kind: 'resync' | 'unsubscribe', topic: unknown, c: CityControl): Promise<boolean> {
  if (typeof topic !== 'string' || !topic.startsWith('city:')) return false;
  const db = await c.getDatabase();
  const city = await resolveCityTopic(db, topic);
  if (!city) return false;
  const sub = c.hold.cities?.[city.presenceKey]; // a rejected topic does not create the cities map
  if (kind === 'unsubscribe') { if (sub) sub.subscribed = false; return true; } // no frame; the topic seq stays
  if (!c.userId) { c.fail('Sign in required.', 'unauthorized'); return true; }
  if (await readableCityKey(db, c.userId, c.readCityLocation, c.at) !== city.presenceKey) { c.fail('Only your current city can be followed.', 'forbidden'); return true; }
  const subs = c.hold.cities ??= {};
  const next = sub ?? (subs[city.presenceKey] = { topic, cityId: city.cityId, seq: 0, subscribed: false }); // first resync does not join live pushes
  c.send(cityPresenceFrame(next, city.presenceKey, await readCityRoster(c.env, city.presenceKey), c.at));
  return true;
}

/** CityPresence side: hand a changed roster to WorldRealtime for its city:<slug> subscribers. Flag off or no binding: nothing. */
export function pushCityRoster(env: unknown, roster: PresenceMessage): Promise<unknown> | null {
  const ns = (env as CityEnv | null)?.WORLD_REALTIME;
  if (!realtimeCityEnabled(env) || !ns) return null;
  const request = new Request(`https://world-realtime${CITY_PUSH_PATH}`, { method: 'POST', body: JSON.stringify(roster) });
  return ns.get(ns.idFromName('world')).fetch(request).catch(() => null);
}
