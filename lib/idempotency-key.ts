import { env } from 'cloudflare:workers';
import { protocolHeaderEnabled } from './protocol-header.ts';

/** #1727 §8.3 item 3 (ARC ruling 7792393999): `Idempotency-Key: <uuid v4>` as a fallback for the body `requestId` (city chat: the message `id`),
 *  behind the existing HARIMU_PROTOCOL_HEADER_ENABLED (GRAY 133). Flag off: the body is returned as is and the header is ignored.
 *  Flag on: the header must be a strict UUID v4 (trimmed, compared case-insensitively). It fills an absent body id (undefined, null or ''),
 *  lower-cased. A body id that is present is left exactly as sent. Both present and different (case-insensitively), or a malformed header: 400. */
export const IDEMPOTENCY_KEY_HEADER = 'Idempotency-Key';
const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const refuse = (error: string, reason: string) => Response.json({ error, reason }, { status: 400, headers: { 'Cache-Control': 'private, no-store' } });

export type IdempotencyResult = { body: Record<string, unknown>; refusal?: undefined } | { body?: undefined; refusal: Response };

export function applyIdempotencyKey(request: Request, body: Record<string, unknown>, field: 'requestId' | 'id' = 'requestId'): IdempotencyResult {
  if (!protocolHeaderEnabled(env)) return { body };
  const raw = request.headers.get(IDEMPOTENCY_KEY_HEADER);
  if (raw === null) return { body };
  const key = raw.trim();
  if (!uuidV4.test(key)) return { refusal: refuse('Idempotency-Key must be a UUID v4.', 'idempotency_key_invalid') };
  const current = body[field];
  if (current === undefined || current === null || current === '') return { body: { ...body, [field]: key.toLowerCase() } };
  if (typeof current !== 'string' || current.toLowerCase() !== key.toLowerCase()) return { refusal: refuse('Idempotency-Key does not match the request identifier in the body.', 'idempotency_key_mismatch') };
  return { body };
}
