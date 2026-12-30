import { flagOn } from './flag-pack.mjs';

/** #1727 §8.1 (harimu-docs client protocol spec): HTTP error envelope behind HARIMU_HTTP_ERROR_ENVELOPE_ENABLED
 *  (GRAY 136, dense index 135; re-pins to GRAY 137 if #1683 merges first). Flag on: every /api/* response carries X-Request-Id, and a JSON error body gains
 *  code, requestId and, on 429 or 503, retryAfter seconds equal to the Retry-After header. Flag off: worker/entry.ts's
 *  apply call returns the response unchanged, so headers and bodies stay byte-identical. */
export const HTTP_ERROR_ENVELOPE_FLAG = 'HARIMU_HTTP_ERROR_ENVELOPE_ENABLED';
export const REQUEST_ID_HEADER = 'X-Request-Id';
/** §8.1's example and §8.2's chat gap, used only when a 429 or 503 carries no delta-seconds Retry-After. */
export const DEFAULT_RETRY_AFTER_SECONDS = 10;

export const httpErrorEnvelopeEnabled = (env: unknown) => flagOn(env, HTTP_ERROR_ENVELOPE_FLAG);

const STATUS_SLUG: Readonly<Record<number, string>> = {
  400: 'bad_request',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not_found',
  409: 'conflict',
  413: 'payload_too_large',
  426: 'upgrade_required',
  429: 'rate_limited',
  500: 'internal_error',
  503: 'unavailable',
};
const NON_JSON_SLUG: Readonly<Record<number, string>> = { 405: 'method_not_allowed' };
const NON_JSON_TEXT: Readonly<Record<number, string>> = { 400: 'Bad Request', 405: 'Method not allowed.', 500: 'Internal Server Error' };
/** #1727: framework errors on every /api/* path are normalized, except /api/admin/*, /api/auth and /api/auth/* (as isBetterAuthPath), /api/realtime and /api/presence/ws.
 *  worker/entry.ts serves the two WebSocket paths only on an exact match; their subpaths fall through to vinext as missing routes. */
function normalizesFrameworkErrors(pathname: string): boolean {
  return pathname.startsWith('/api/') && !pathname.startsWith('/api/admin/') && pathname !== '/api/realtime' && pathname !== '/api/presence/ws'
    && pathname !== '/api/auth' && !pathname.startsWith('/api/auth/');
}

/** [ASSUMPTION] §8.1's code table is not written yet. `chat` for /api/*-chat (the spec example is chat.rate_limited);
 *  otherwise the first /api segment, hyphens as underscores. reason is the existing token, else a status slug. */
export function errorCode(pathname: string, status: number, body: Record<string, unknown>): string {
  const rest = pathname.startsWith('/api/') ? pathname.slice(5) : '';
  const head = rest.split('/')[0] ?? '';
  const namespace = head.endsWith('-chat') ? 'chat' : (/^[a-z][a-z0-9_]*$/.test(head.replaceAll('-', '_')) ? head.replaceAll('-', '_') : 'api');
  const reason = typeof body.reason === 'string' && /^[a-z][a-z0-9_]*$/.test(body.reason) ? body.reason : (STATUS_SLUG[status] ?? `http_${status}`);
  return `${namespace}.${reason}`;
}

function deltaSeconds(raw: string | null): number | null {
  if (raw === null) return null;
  const trimmed = raw.trim();
  return /^[0-9]+$/.test(trimmed) ? Number(trimmed) : null;
}

/** Seconds for a 429 or 503, and whether Retry-After must be written. null when this status has no retryAfter,
 *  or when an existing Retry-After is not delta-seconds (leave that header alone). */
function retryPlan(status: number, headers: Headers, body: Record<string, unknown> | null): { seconds: number; setHeader: boolean } | null {
  if (status !== 429 && status !== 503) return null;
  const header = deltaSeconds(headers.get('Retry-After'));
  if (header !== null) return { seconds: header, setHeader: false };
  const existing = body && typeof body.retryAfter === 'number' && Number.isInteger(body.retryAfter) && body.retryAfter >= 0 ? body.retryAfter : null;
  if (existing !== null) return { seconds: existing, setHeader: headers.get('Retry-After') === null };
  if (headers.get('Retry-After') === null) return { seconds: DEFAULT_RETRY_AFTER_SECONDS, setHeader: true };
  return null;
}

function stamp(response: Response, requestId: string, retryAfterHeader: string | undefined): Response {
  const write = (headers: Headers) => {
    headers.set(REQUEST_ID_HEADER, requestId);
    if (retryAfterHeader !== undefined) headers.set('Retry-After', retryAfterHeader);
  };
  try { write(response.headers); return response; }
  catch {
    const headers = new Headers(response.headers);
    write(headers);
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
}

async function enrich(request: Request, response: Response, requestId: string): Promise<{ text: string | null; retryAfterHeader?: string; synthesized?: boolean }> {
  const type = (response.headers.get('Content-Type') ?? '').toLowerCase();
  const json = response.status >= 400 && type.includes('json');
  let body: Record<string, unknown> | null = null;
  if (json) {
    try {
      const parsed = JSON.parse(await response.clone().text());
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) body = parsed as Record<string, unknown>;
    } catch { /* not JSON; header only */ }
  }
  const retry = retryPlan(response.status, response.headers, body);
  const retryAfterHeader = retry?.setHeader ? String(retry.seconds) : undefined;
  // #1727: a framework error with no JSON body (vinext's empty 405 for an unsupported method, its empty 500 for a thrown
  // route handler, its plain-text 400) becomes the §8.1 JSON envelope, so every /api error body validates against error.json.
  if (!body && response.status >= 400 && request.method !== 'HEAD' && normalizesFrameworkErrors(new URL(request.url).pathname)) {
    const slug = STATUS_SLUG[response.status] ?? NON_JSON_SLUG[response.status] ?? ('http_' + response.status);
    const made: Record<string, unknown> = { error: NON_JSON_TEXT[response.status] ?? 'Request failed.', reason: slug };
    made.code = errorCode(new URL(request.url).pathname, response.status, made);
    if (retry) made.retryAfter = retry.seconds;
    made.requestId = requestId;
    return { text: JSON.stringify(made), retryAfterHeader, synthesized: true };
  }
  if (!body) return { text: null, retryAfterHeader };
  const next: Record<string, unknown> = { ...body };
  let changed = false;
  // #1727 E1: a disabled feature's 404 { enabled: false } gains the §8.1 error fields, keeping enabled. Shape-based, on any path.
  if (response.status === 404 && Object.keys(body).length === 1 && body.enabled === false) {
    next.error = 'Not found.';
    next.reason = 'not_found';
    changed = true;
  }
  if (typeof next.code !== 'string') { next.code = errorCode(new URL(request.url).pathname, response.status, body); changed = true; }
  if (retry && typeof next.retryAfter !== 'number') { next.retryAfter = retry.seconds; changed = true; }
  if (typeof next.requestId !== 'string') { next.requestId = requestId; changed = true; }
  return { text: changed ? JSON.stringify(next) : null, retryAfterHeader };
}

/** Adds the envelope to one response. A 101 upgrade is returned as is: rebuilding it would drop its socket. */
export async function withHttpErrorEnvelope(request: Request, response: Response): Promise<Response> {
  if (response.status === 101) return response;
  const requestId = crypto.randomUUID();
  const enriched = await enrich(request, response, requestId);
  if (enriched.text === null) return stamp(response, requestId, enriched.retryAfterHeader);
  const headers = new Headers(response.headers);
  headers.delete('Content-Length');
  if (enriched.synthesized) headers.set('Content-Type', 'application/json');
  headers.set(REQUEST_ID_HEADER, requestId);
  if (enriched.retryAfterHeader !== undefined) headers.set('Retry-After', enriched.retryAfterHeader);
  return new Response(enriched.text, { status: response.status, statusText: response.statusText, headers });
}

/** Flag off returns the same response object. That is the byte-identical gate. */
export async function applyHttpErrorEnvelope(env: unknown, request: Request, response: Response): Promise<Response> {
  if (!httpErrorEnvelopeEnabled(env)) return response;
  return withHttpErrorEnvelope(request, response);
}
