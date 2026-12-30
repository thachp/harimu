/** #1727 A2 (client-protocol-spec §5.3 item 2): the same-origin checks (isSameOriginCommand, /api/presence/ws) are skipped only for a
 *  request that carries `Authorization: Bearer <non-empty token>` (scheme case-insensitive, RFC 7235) and no Harimu session cookie,
 *  behind HARIMU_BEARER_ORIGIN_BYPASS_ENABLED (GRAY 141, dense index 140). Only the Origin check is skipped: authentication still
 *  runs in the route, so an invalid or missing token is rejected as today. A cookie is "present" when the Cookie header names
 *  __session, a Clerk suffixed __session_<suffix>, or either with a __Secure- prefix. Bindings come from worker/entry.ts, which hands
 *  cloudflare:workers env over when it dispatches; where nothing was handed over the flag reads off. */
import { flagOn } from './flag-pack.mjs';

export const BEARER_ORIGIN_BYPASS_FLAG = 'HARIMU_BEARER_ORIGIN_BYPASS_ENABLED';
const KEY = Symbol.for('harimu.originBypassBindings');
type Holder = { [KEY]?: unknown };
export function setOriginBypassBindings(env: unknown) { (globalThis as Holder)[KEY] = env; }

/** RFC 7235: auth-scheme SP token68, scheme case-insensitive. An empty token or another scheme does not qualify. */
export function bearerToken(request: Request): string | null {
  const m = /^bearer[ \t]+([^ \t].*)$/i.exec(request.headers.get('Authorization') ?? '');
  return m ? m[1] : null;
}

export function hasSessionCookie(request: Request): boolean {
  return (request.headers.get('Cookie') ?? '').split(';').some(part => {
    const name = part.trim().split('=')[0].replace(/^__Secure-/, '');
    return name === '__session' || name.startsWith('__session_');
  });
}

export function bearerOriginBypass(request: Request, env: unknown = (globalThis as Holder)[KEY]): boolean {
  return flagOn(env, BEARER_ORIGIN_BYPASS_FLAG) && bearerToken(request) !== null && !hasSessionCookie(request);
}

/** #1727 O1: the socket rule shared by /api/presence/ws and /api/realtime. A malformed Origin throws here;
 *  WorldRealtime treats that as signed out, while the legacy presence route keeps its existing behavior. */
export function sameOriginSocket(request: Request, bindings: unknown): boolean {
  const origin = request.headers.get('Origin');
  return Boolean(origin && new URL(origin).host === new URL(request.url).host) || bearerOriginBypass(request, bindings);
}
