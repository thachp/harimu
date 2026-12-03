/** #1578 (docs Moderation & Safety §21.3 "account suspension", Anti-Cheat §20 Penalties; follow-up to #1517 / #1532): operator var HARIMU_ACCOUNT_SUSPENSION,
 *  comma-separated entries `citizenId@startISO..endISO`. The end is required (a suspension is temporary) and a window may last at most 90 days.
 *  While start <= now < end the Worker (worker/entry.ts, before any route) refuses the account's POST/PUT/PATCH/DELETE to /api/* with 403 account_suspended.
 *  GET and HEAD are never refused (the citizen can still read why and use GET /api/account/export). /api/auth/* and /api/world-id/* are not gated.
 *  Parser copied from lib/chat-ban.ts (not shared, so the seven chat routes stay untouched): same id pattern, 90-entry cap, reserved words, ISO 8601 with a zone
 *  and whole seconds, no overlapping windows of one id, empty entries ignored. A malformed var fails safe: it suspends nobody and logs one warning.
 *  Unset or "": the gate does no work at all (no auth call). No flag, no migration; preview-only var (unset in production suspends nobody). No imports. */
export const suspensionIdPattern = /^[A-Za-z0-9_-]{1,64}$/;
export const ACCOUNT_SUSPENSION_MAX_IDS = 90;
export const ACCOUNT_SUSPENSION_MAX_SECONDS = 90 * 86400;
export const accountSuspensionReason = 'account_suspended';
export type SuspensionWindow = { from: number; to: number };
const isoPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:\d{2})$/;
const reservedWords = new Set(['all', 'true', 'false']);

const time = (text: string | undefined): number => { const ms = text !== undefined && isoPattern.test(text) ? Date.parse(text) : NaN; return Number.isFinite(ms) ? Math.floor(ms / 1000) : NaN; };
type Parsed = { problem: string | null; entries: Map<string, SuspensionWindow[]> };
function parse(raw: unknown): Parsed {
  const entries = new Map<string, SuspensionWindow[]>(), fail = (problem: string): Parsed => ({ problem, entries: new Map() });
  if (raw === undefined || raw === null) return { problem: null, entries };
  if (typeof raw !== 'string') return fail('must be a string');
  const parts = raw.split(',').map(part => part.trim()).filter(Boolean);
  if (parts.length > ACCOUNT_SUSPENSION_MAX_IDS) return fail(`must list at most ${ACCOUNT_SUSPENSION_MAX_IDS} entries`);
  for (const part of parts) {
    if (reservedWords.has(part.toLowerCase())) return fail('must list citizenId@start..end entries, not "all", "true" or "false"');
    const at = part.lastIndexOf('@');
    if (at < 0) return fail('must give every entry a window (citizenId@start..end); bare ids are refused');
    const id = part.slice(0, at), [startText, endText, extra] = part.slice(at + 1).split('..');
    if (!suspensionIdPattern.test(id) || reservedWords.has(id.toLowerCase())) return fail('must use citizen ids of [A-Za-z0-9_-], 1-64 characters');
    if (endText === undefined) return fail('must give every suspension an end time (citizenId@start..end); a suspension is temporary');
    const from = time(startText), to = time(endText);
    if (extra !== undefined || Number.isNaN(from) || Number.isNaN(to)) return fail('must use ISO 8601 times with a zone and whole seconds (id@2026-10-23T07:00:00Z..2026-10-24T07:00:00Z)');
    if (to <= from) return fail('must put the end time after the start time (inverted window)');
    if (to - from > ACCOUNT_SUSPENSION_MAX_SECONDS) return fail('must keep every window to at most 90 days');
    entries.set(id, [...(entries.get(id) ?? []), { from, to }]);
  }
  for (const windows of entries.values()) {
    windows.sort((a, b) => a.from - b.from);
    for (let i = 1; i < windows.length; i++) if (windows[i].from < windows[i - 1].to) return fail('must not overlap two windows of the same citizen');
  }
  return { problem: null, entries };
}
/** The one rule: null when usable, otherwise the reason. */
export function accountSuspensionListProblem(raw: unknown): string | null { return parse(raw).problem; }
/** citizenId -> windows (sorted, non-overlapping). Malformed: empty map (suspends nobody) and one warning. */
export function parseAccountSuspension(raw: unknown, warn: (message: string) => void = message => console.warn(message)): ReadonlyMap<string, readonly SuspensionWindow[]> {
  const { problem, entries } = parse(raw);
  if (problem) { warn(`HARIMU_ACCOUNT_SUSPENSION is malformed (${problem}); account suspension disabled (suspends nobody).`); return new Map(); }
  return entries;
}
/** The end (unix seconds) of the window containing `now` (start <= now < end), or null. */
export const accountSuspendedUntil = (map: ReadonlyMap<string, readonly SuspensionWindow[]>, userId: string, now: number): number | null =>
  (map.get(userId) ?? []).find(w => now >= w.from && now < w.to)?.to ?? null;

export const suspensionGatedMethods: ReadonlySet<string> = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
/** The path vinext routes on (QA1 on #1582): each segment percent-decoded on its own, / # ? and backslash re-escaped so they stay inside a segment, then dot segments
 *  and empty segments resolved. null for a malformed escape (vinext answers 400; the gate treats it as gated). */
export function routePathname(pathname: string): string | null {
  const out: string[] = [];
  for (const raw of pathname.split('/')) {
    let segment: string;
    try { segment = decodeURIComponent(raw).replace(/[/#?\\]/g, ch => encodeURIComponent(ch)); } catch { return null; }
    if (segment === '' || segment === '.') continue;
    if (segment === '..') out.pop(); else out.push(segment);
  }
  return `/${out.join('/')}`;
}
/** True for a request the gate may refuse: a mutating method whose raw OR decoded route path is under /api/ (a malformed escape counts as gated), except raw
 *  /api/auth/* and /api/world-id/*. The exemption stays on the raw path: it is what the Better Auth and World ID branches in worker/entry.ts see. */
export const suspensionGates = (method: string, pathname: string): boolean => {
  if (!suspensionGatedMethods.has(method.toUpperCase())) return false;
  if (/^\/api\/(auth|world-id)(\/|$)/.test(pathname)) return false;
  const routed = routePathname(pathname);
  return pathname.startsWith('/api/') || routed === null || routed.startsWith('/api/');
};
/** Parses the var once per request. null when it lists nobody (unset, "", blank, or malformed): the caller then makes no auth call. */
export const activeSuspensions = (raw: unknown, warn?: (message: string) => void): ReadonlyMap<string, readonly SuspensionWindow[]> | null => {
  if (raw === undefined || raw === null || raw === '') return null;
  const map = parseAccountSuspension(raw, warn);
  return map.size ? map : null;
};
/** The 403 body for a suspended account (plus one structured log line, never the request body), or null. */
export function accountSuspensionRefusal(map: ReadonlyMap<string, readonly SuspensionWindow[]>, userId: string, now: number, method: string, pathname: string, log: (line: string) => void = line => console.info(line)): { reason: 'account_suspended'; error: string } | null {
  const until = accountSuspendedUntil(map, userId, now);
  if (until === null) return null;
  log(JSON.stringify({ event: 'account_suspension_refused', citizenId: userId, method: method.toUpperCase(), path: pathname }));
  return { reason: accountSuspensionReason, error: `This account is suspended until ${new Date(until * 1000).toISOString().replace('.000Z', 'Z')}.` };
}
/** The Worker gate: a 403 Response for a suspended account's mutating /api request, else null. `authenticate` is called only when the request is gated AND the var lists someone. */
export async function accountSuspensionGate(request: Request, raw: unknown, now: number, authenticate: (request: Request) => Promise<string | null>): Promise<Response | null> {
  const pathname = new URL(request.url).pathname;
  if (!suspensionGates(request.method, pathname)) return null;
  const map = activeSuspensions(raw);
  if (!map) return null;
  const userId = await authenticate(request);
  const refusal = userId ? accountSuspensionRefusal(map, userId, now, request.method, pathname) : null;
  return refusal ? Response.json(refusal, { status: 403, headers: { 'Cache-Control': 'private, no-store' } }) : null;
}
