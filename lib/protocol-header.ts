import { flagOn, flagValue } from './flag-pack.mjs';

/** #1744 (harimu-docs#42 §6, ARC A3): the Harimu-Protocol handshake behind HARIMU_PROTOCOL_HEADER_ENABLED (GRAY 133, dense index 132).
 *  Flag on: every /api/* response carries `Harimu-Protocol: 1`, GET /api/version gains `protocol` and `features`, and a request whose
 *  `Harimu-Protocol` header is present but not a supported version gets 426 protocol_unsupported. Flag off: worker/entry.ts never calls in here. */
export const PROTOCOL_HEADER_FLAG = 'HARIMU_PROTOCOL_HEADER_ENABLED';
export const PROTOCOL_HEADER = 'Harimu-Protocol';
export const PROTOCOL_MIN = 1;
export const PROTOCOL_MAX = 1;
export const protocolHeaderEnabled = (env: unknown) => flagOn(env, PROTOCOL_HEADER_FLAG);

/** /api and everything under it. */
export const isApiPath = (pathname: string) => pathname === '/api' || pathname.startsWith('/api/');

/** The public, client-relevant flags a client may rely on instead of probing for 404. Env only: no DB read, no write, no advanceWorld. */
export const PROTOCOL_FEATURES: Readonly<Record<string, string>> = {
  worldSnapshot: 'HARIMU_WORLD_SNAPSHOT_ENABLED',
  mapOverlays: 'HARIMU_MAP_OVERLAYS_ENABLED',
  mvpJobTypes: 'HARIMU_MVP_JOB_TYPES_ENABLED',
  worldAges: 'HARIMU_WORLD_AGES_ENABLED',
  faithFestivalHud: 'HARIMU_FAITH_FESTIVAL_HUD_ENABLED',
  worldAtlasReads: 'HARIMU_WORLD_ATLAS_READS_ENABLED',
  realtimePresence: 'HARIMU_REALTIME_PRESENCE',
};
/** #1727 capability key -> the existing GRAY flag that gates it: realtimeWorld GRAY 137, citySummary GRAY 135, worldNumericFields GRAY 139, httpErrorEnvelope GRAY 136, realtimeCity GRAY 140. */
export const PROTOCOL_CAPABILITIES: Readonly<Record<string, string>> = {
  realtimeWorld: 'HARIMU_REALTIME_WORLD_ENABLED',
  citySummary: 'HARIMU_CITY_ID_SUMMARY_ENABLED',
  worldNumericFields: 'HARIMU_WORLD_NUMERIC_FIELDS_ENABLED',
  httpErrorEnvelope: 'HARIMU_HTTP_ERROR_ENVELOPE_ENABLED',
  // #1727 / #1729 (ARC ruling 7790574720): realtimeCity GRAY 140. Not the legacy realtimePresence (/api/presence/ws).
  realtimeCity: 'HARIMU_REALTIME_CITY_ENABLED',
  // #1727 A2: bearerOriginBypass GRAY 141.
  bearerOriginBypass: 'HARIMU_BEARER_ORIGIN_BYPASS_ENABLED',
  // #1727 A5: realtimeNation GRAY 142.
  realtimeNation: 'HARIMU_REALTIME_NATION_ENABLED',
  // #1727: realtimeErrorTopic GRAY 143.
  realtimeErrorTopic: 'HARIMU_REALTIME_ERROR_TOPIC_ENABLED',
  realtimeCityChat: 'HARIMU_REALTIME_CITY_CHAT_ENABLED',
};
export function protocolFeatures(env: unknown): Record<string, boolean> {
  const features: Record<string, boolean> = Object.fromEntries(Object.entries(PROTOCOL_FEATURES).map(([key, flag]) => [key, flagValue(env, flag) === 'true']));
  // ARC (Godot client): `world-read-pure` is listed, true, only when GRAY 132 (HARIMU_SCHEDULED_WORLD_TICK_ENABLED) is on, i.e. GET /api/world
  // reads the scheduled tick's state (readWorldSimulation) instead of advancing the clock. GRAY 132 off: the key is absent, so the map is unchanged.
  if (flagOn(env, 'HARIMU_SCHEDULED_WORLD_TICK_ENABLED')) features['world-read-pure'] = true;
  // #1727 (ARC ruling 7788465869, SDE4): four capability keys, each listed as true only when its own GRAY flag is on, the same
  // pattern as `world-read-pure`. A flag that is off omits its key (never false), so the map is unchanged while all four are off.
  for (const [key, flag] of Object.entries(PROTOCOL_CAPABILITIES)) if (flagOn(env, flag)) features[key] = true;
  return features;
}

/** null when the request has no Harimu-Protocol header or names a supported version; otherwise the 426 refusal. */
export function protocolRefusal(request: Request): Response | null {
  const asked = request.headers.get(PROTOCOL_HEADER);
  if (asked === null) return null;
  // #1748: only the canonical digit string counts, so "01", "+1" and "1.0" are unsupported.
  const canonical = asked.trim();
  const version = /^(0|[1-9][0-9]*)$/.test(canonical) ? Number(canonical) : NaN;
  if (version >= PROTOCOL_MIN && version <= PROTOCOL_MAX) return null;
  return Response.json({ error: 'Unsupported Harimu-Protocol version.', reason: 'protocol_unsupported', min: PROTOCOL_MIN, max: PROTOCOL_MAX },
    { status: 426, headers: { 'Cache-Control': 'private, no-store', [PROTOCOL_HEADER]: String(PROTOCOL_MAX) } });
}

async function withVersionCapabilities(response: Response, env: unknown): Promise<Response> {
  if (response.status !== 200 || !(response.headers.get('Content-Type') ?? '').includes('application/json')) return response;
  let body: unknown;
  try { body = await response.clone().json(); } catch { return response; }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return response;
  const headers = new Headers(response.headers);
  headers.delete('Content-Length');
  return new Response(JSON.stringify({ ...body, protocol: { min: PROTOCOL_MIN, max: PROTOCOL_MAX }, features: protocolFeatures(env) }), { status: response.status, statusText: response.statusText, headers });
}

/** Adds `Harimu-Protocol: 1` to an /api/* response (and the capabilities to GET /api/version; HEAD /api/version gets the same headers and no body, #1748). A 101 upgrade is returned as is: rebuilding it would drop its socket. */
export async function withProtocolHeader(request: Request, response: Response, env: unknown): Promise<Response> {
  if (response.status === 101) return response;
  const url = new URL(request.url);
  const out = request.method === 'GET' && url.pathname === '/api/version' ? await withVersionCapabilities(response, env) : response;
  try { out.headers.set(PROTOCOL_HEADER, String(PROTOCOL_MAX)); return out; }
  catch {
    const copy = new Response(out.body, out);
    copy.headers.set(PROTOCOL_HEADER, String(PROTOCOL_MAX));
    return copy;
  }
}
