/** #1727 build (a), from the Godot spike's protocol needs (#1747 item 2): the protocol message envelope, the `error` message type,
 *  and the skip-unknown rule. ARC ruling on #1750 (https://github.com/thachp/harimu/pull/1750#issuecomment-7779307722):
 *  follow harimu-docs#42 §7.2 exactly, `{ v, type, topic, seq, at, data }`. `v` is the protocol major version and `topic` is the subscription.
 *  There is no per-type version: changes inside a type are additive, and a breaking change gets a new `type` or a bump to `v`.
 *  Behind HARIMU_PROTOCOL_ENVELOPE_ENABLED (GRAY 134, dense index 133), which reserves the switch for the first sender:
 *  nothing sends envelopes yet, so no HTTP response changes. Pure: no imports, no env, no DB. */

export const PROTOCOL_ENVELOPE_FLAG = 'HARIMU_PROTOCOL_ENVELOPE_ENABLED';
export const PROTOCOL_MAJOR = 1;
export const ERROR_MESSAGE_TYPE = 'error';
/** Server message types from harimu-docs#42 §7.2, plus `world.snapshot` and `world.headline` on topic `world`
 *  (ARC ruling on #1727: https://github.com/thachp/harimu/issues/1727#issuecomment-7780007164). */
export const KNOWN_MESSAGE_TYPES: readonly string[] = Object.freeze([
  'hello', 'city.presence', 'chat.message', 'chat.deleted', 'market.changed', 'world.clock', 'world.snapshot', 'world.headline',
  'war.changed', 'election.changed', 'notice', 'resync', 'error',
]);

export type ProtocolEnvelope<D = unknown> = {
  /** Protocol major version (Section 6). */
  v: number;
  /** Event name, dotted: `hello`, `city.presence`, ..., `error`. */
  type: string;
  /** Subscription it belongs to. Optional: §7.2 does not say it is required, and its `hello` example has none. */
  topic?: string;
  /** Per-topic sequence number, starting at 1 for every subscription; the snapshot is seq 1 (ARC ruling on #1727). */
  seq: number;
  /** Server time, Unix seconds. */
  at: number;
  /** Payload defined by the schema for `type` at version `v`. */
  data: D;
};

/** Payload of the `error` message type: today's HTTP error fields. */
export type ProtocolErrorData = { error: string; reason?: string; status?: number };

const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const isCount = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
/** seq starts at 1 (ARC ruling on #1727); seq 0 is not reserved. */
const isSeq = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
const isHttpStatus = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 100 && value <= 599;
/** QA1 nit 1 on #1752: world.snapshot and world.headline are messages on topic `world` (§7.2 type row, ARC ruling on #1727). */
export const WORLD_TOPIC_TYPES: readonly string[] = Object.freeze(['world.snapshot', 'world.headline']);
const ERROR_DATA_KEYS: readonly string[] = ['error', 'reason', 'status'];
const isMajor = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
const isType = (value: unknown): value is string => typeof value === 'string' && /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$/.test(value);
/** `world`, `player:me`, `city:<id>`, `region:<id>`, `nation:<id>` (A5), plus `chat:city` from the client subscribe example. */
const isTopic = (value: unknown): value is string => typeof value === 'string' && /^[a-z][a-z0-9_-]*(:[A-Za-z0-9_.-]+)*$/.test(value);

export function buildEnvelope<D>(type: string, data: D, options: { seq: number; at: number; topic?: string; v?: number }): ProtocolEnvelope<D> {
  // undefined data would be dropped by JSON.stringify, so the decoder would reject our own output; send {} instead.
  const message: ProtocolEnvelope<D> = { v: options.v ?? PROTOCOL_MAJOR, type, ...(options.topic !== undefined ? { topic: options.topic } : {}), seq: options.seq, at: options.at, data: (data === undefined ? {} : data) as D };
  const problem = envelopeProblem(message);
  if (problem) throw new TypeError(`invalid protocol envelope: ${problem}`);
  return message;
}

export function errorEnvelope(data: ProtocolErrorData, options: { seq: number; at: number; topic?: string; v?: number }): ProtocolEnvelope<ProtocolErrorData> {
  if (!isRecord(data) || typeof data.error !== 'string') throw new TypeError('invalid protocol error: error must be a string');
  if (data.reason !== undefined && typeof data.reason !== 'string') throw new TypeError('invalid protocol error: reason must be a string');
  if (data.status !== undefined && !isHttpStatus(data.status)) throw new TypeError('invalid protocol error: status must be an HTTP status');
  const clean: ProtocolErrorData = { error: data.error, ...(data.reason !== undefined ? { reason: data.reason } : {}), ...(data.status !== undefined ? { status: data.status } : {}) };
  return buildEnvelope(ERROR_MESSAGE_TYPE, clean, options);
}

/** null when the value is a well-formed envelope, otherwise why not. Unknown extra fields are allowed (Section 6: clients ignore unknown fields). */
export function envelopeProblem(value: unknown): string | null {
  if (!isRecord(value)) return 'not an object';
  if (!isMajor(value.v)) return 'v must be an integer from 1';
  if (!isType(value.type)) return 'type must be a dotted lower-case name';
  if (value.topic !== undefined && !isTopic(value.topic)) return 'topic must be a topic name';
  if (!isSeq(value.seq)) return 'seq must be an integer from 1';
  if (!isCount(value.at)) return 'at must be Unix seconds';
  if (!('data' in value) || value.data === undefined) return 'data is missing';
  return null;
}

/** null when an `error` message's data is { error: string, reason?: string, status?: integer 100–599 } with no other keys, otherwise why not
 *  (QA1 nit 2 on #1752). */
export function errorDataProblem(data: unknown): string | null {
  if (!isRecord(data)) return 'error data must be an object';
  if (typeof data.error !== 'string') return 'error data.error must be a string';
  if (data.reason !== undefined && typeof data.reason !== 'string') return 'error data.reason must be a string';
  if (data.status !== undefined && !isHttpStatus(data.status)) return 'error data.status must be an HTTP status (integer 100 to 599)';
  const extra = Object.keys(data).find(key => !ERROR_DATA_KEYS.includes(key));
  if (extra !== undefined) return `error data has an unknown key: ${extra}`;
  return null;
}

/** null when a supported world.snapshot or world.headline is well-formed, otherwise why not. Its data must be an object.
 *  A topic, when present, must be `world`. An absent topic is accepted: §7.2 does not make topic required and its hello example carries none. */
export function worldMessageProblem(m: ProtocolEnvelope): string | null {
  if (m.topic !== undefined && m.topic !== 'world') return `${m.type} belongs to topic world`;
  if (!isRecord(m.data)) return `${m.type} data must be an object`;
  return null;
}

export function encodeEnvelope(message: ProtocolEnvelope): string {
  const problem = envelopeProblem(message);
  if (problem) throw new TypeError(`invalid protocol envelope: ${problem}`);
  return JSON.stringify({ v: message.v, type: message.type, ...(message.topic !== undefined ? { topic: message.topic } : {}), seq: message.seq, at: message.at, data: message.data });
}

export type DecodeResult =
  | { ok: true; message: ProtocolEnvelope }
  | { ok: false; skip: true; reason: 'unknown_type' | 'newer_major'; type: string; v: number }
  | { ok: false; skip: false; reason: 'malformed'; problem: string };

/** Decodes one JSON text frame. `known` lists the types the receiver understands; `supportedMajor` is the newest protocol major it supports.
 *  Skip-unknown: an unknown type, or a `v` above the supported major, is skipped and never guessed at. */
export function decodeEnvelope(text: string, known: Iterable<string>, supportedMajor: number = PROTOCOL_MAJOR): DecodeResult {
  let value: unknown;
  try { value = JSON.parse(text); } catch { return { ok: false, skip: false, reason: 'malformed', problem: 'not JSON' }; }
  const problem = envelopeProblem(value);
  if (problem) return { ok: false, skip: false, reason: 'malformed', problem };
  const m = value as ProtocolEnvelope;
  if (m.v > supportedMajor) return { ok: false, skip: true, reason: 'newer_major', type: m.type, v: m.v };
  const types = known instanceof Set ? known : new Set(known);
  if (!types.has(m.type)) return { ok: false, skip: true, reason: 'unknown_type', type: m.type, v: m.v };
  // Per-type data check for supported messages only: a skipped message is never inspected further.
  if (m.type === ERROR_MESSAGE_TYPE) { const problem = errorDataProblem(m.data); if (problem) return { ok: false, skip: false, reason: 'malformed', problem }; }
  if (WORLD_TOPIC_TYPES.includes(m.type)) { const problem = worldMessageProblem(m); if (problem) return { ok: false, skip: false, reason: 'malformed', problem }; }
  return { ok: true, message: { v: m.v, type: m.type, ...(m.topic !== undefined ? { topic: m.topic } : {}), seq: m.seq, at: m.at, data: m.data } };
}
