/** #1727 build (a), from the Godot spike's protocol needs (#1747 item 2): the protocol message envelope
 *  `{ type, version, seq, at, payload }`, the `error` message type, and the skip-unknown rule.
 *  The shape is the spike's (client-godot/README.md on #1747). harimu-docs#42 §7.2 writes the socket envelope as
 *  `{ v, type, topic, seq, at, data }`; see the [ASSUMPTION] on #1727. Behind HARIMU_PROTOCOL_ENVELOPE_ENABLED (GRAY 134, dense index 133),
 *  which reserves the switch for the first sender: nothing sends envelopes yet, so no HTTP response changes.
 *  Pure: no imports, no env, no DB. */

export const PROTOCOL_ENVELOPE_FLAG = 'HARIMU_PROTOCOL_ENVELOPE_ENABLED';
export const ERROR_MESSAGE_TYPE = 'error';

export type ProtocolEnvelope<P = unknown> = {
  /** Dotted message name, e.g. `world.snapshot`. */
  type: string;
  /** Schema version of this `type`, an integer from 1. */
  version: number;
  /** Order within one stream: the snapshot is 0, events increase. */
  seq: number;
  /** Server time, Unix seconds. */
  at: number;
  payload: P;
};

/** Payload of the `error` message type: today's HTTP error fields. */
export type ProtocolErrorPayload = { error: string; reason?: string; status?: number };

const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const isCount = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const isVersion = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
const isType = (value: unknown): value is string => typeof value === 'string' && /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$/.test(value);

export function buildEnvelope<P>(type: string, payload: P, options: { seq: number; at: number; version?: number }): ProtocolEnvelope<P> {
  const message = { type, version: options.version ?? 1, seq: options.seq, at: options.at, payload };
  const problem = envelopeProblem(message);
  if (problem) throw new TypeError(`invalid protocol envelope: ${problem}`);
  return message;
}

export function errorEnvelope(payload: ProtocolErrorPayload, options: { seq: number; at: number; version?: number }): ProtocolEnvelope<ProtocolErrorPayload> {
  if (!isRecord(payload) || typeof payload.error !== 'string') throw new TypeError('invalid protocol error: error must be a string');
  if (payload.reason !== undefined && typeof payload.reason !== 'string') throw new TypeError('invalid protocol error: reason must be a string');
  if (payload.status !== undefined && !isCount(payload.status)) throw new TypeError('invalid protocol error: status must be an HTTP status');
  const clean: ProtocolErrorPayload = { error: payload.error, ...(payload.reason !== undefined ? { reason: payload.reason } : {}), ...(payload.status !== undefined ? { status: payload.status } : {}) };
  return buildEnvelope(ERROR_MESSAGE_TYPE, clean, options);
}

/** null when the value is a well-formed envelope, otherwise why not. Unknown extra fields are allowed (Section 6: clients ignore unknown fields). */
export function envelopeProblem(value: unknown): string | null {
  if (!isRecord(value)) return 'not an object';
  if (!isType(value.type)) return 'type must be a dotted lower-case name';
  if (!isVersion(value.version)) return 'version must be an integer from 1';
  if (!isCount(value.seq)) return 'seq must be an integer from 0';
  if (!isCount(value.at)) return 'at must be Unix seconds';
  if (!('payload' in value)) return 'payload is missing';
  return null;
}

export function encodeEnvelope(message: ProtocolEnvelope): string {
  const problem = envelopeProblem(message);
  if (problem) throw new TypeError(`invalid protocol envelope: ${problem}`);
  return JSON.stringify({ type: message.type, version: message.version, seq: message.seq, at: message.at, payload: message.payload });
}

export type DecodeResult =
  | { ok: true; message: ProtocolEnvelope }
  | { ok: false; skip: true; reason: 'unknown_type' | 'newer_version'; type: string; version: number }
  | { ok: false; skip: false; reason: 'malformed'; problem: string };

/** Decodes one JSON text frame. `known` maps each supported type to the newest version the receiver understands.
 *  Skip-unknown: an unknown type, or a known type at a newer version, is skipped and never guessed at. */
export function decodeEnvelope(text: string, known: Readonly<Record<string, number>>): DecodeResult {
  let value: unknown;
  try { value = JSON.parse(text); } catch { return { ok: false, skip: false, reason: 'malformed', problem: 'not JSON' }; }
  const problem = envelopeProblem(value);
  if (problem) return { ok: false, skip: false, reason: 'malformed', problem };
  const message = value as ProtocolEnvelope;
  const supported = Object.prototype.hasOwnProperty.call(known, message.type) ? known[message.type] : undefined;
  if (supported === undefined) return { ok: false, skip: true, reason: 'unknown_type', type: message.type, version: message.version };
  if (message.version > supported) return { ok: false, skip: true, reason: 'newer_version', type: message.type, version: message.version };
  return { ok: true, message: { type: message.type, version: message.version, seq: message.seq, at: message.at, payload: message.payload } };
}
