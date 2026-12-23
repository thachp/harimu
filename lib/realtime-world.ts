/** #1727: the first realtime producer. GET /api/realtime forwards to the WorldRealtime hibernating Durable Object (binding
 *  WORLD_REALTIME, lib/world-realtime-do.ts, ARC ruling 7787289264) behind HARIMU_REALTIME_WORLD_ENABLED (GRAY 137, dense
 *  index 136). Flag off: worker/entry.ts does not take the path.
 *  [ASSUMPTION] topic world is public, like GET /api/world/snapshot: no Clerk session and no Origin check.
 *  [ASSUMPTION] world.snapshot (seq 1, topic world) is the subscribe ack. A frame before it on topic world would take seq 1,
 *  and §7.2 says the snapshot is the first message on that topic. hello, error and pong omit topic.
 *  [ASSUMPTION] world.headline items are the snapshot's current news (world_events). A subscribe emits the current rows once.
 *  The scheduled world tick pushes rows it newly writes to WorldRealtime subscribers (lib/world-tick-cron.ts). A raw insert does not.
 *  [ASSUMPTION] subprotocol harimu.v1 is echoed when offered and not required. The Durable Object closes idle sockets.
 *  [ASSUMPTION] ARC 7790508737: resync reads `topic` and re-sends world.snapshot only, at ++topic seq (it never assigns 1 over a higher seq)
 *  and does not join or leave fan-out. unsubscribe reads `topics` (or one `topic`) and, for world, sets subscribed false with no frame and
 *  keeps the seq. Any other topic is that same bad_topic error unless otherControl handles it, and a later world in that list still applies.
 *  otherControl is unset when city realtime is off, so those frames stay byte-identical. Fan-out skips
 *  subscribed === false; a missing field still counts as subscribed, including sockets that hibernated before this field existed. */
import { flagOn } from './flag-pack.mjs';
import { presenceHeartbeatMs, presenceStaleMs } from './city-presence.ts';
import type { GameDatabase } from './database-contract.ts';
import { buildEnvelope, encodeEnvelope, errorEnvelope, isProtocolTopic, type ProtocolEnvelope } from './protocol-envelope.ts';
import { PROTOCOL_MAX, PROTOCOL_MIN } from './protocol-header.ts';
import { readWorldSnapshot } from './world-snapshot.ts';
import { withOccurredAtUnix } from './world-numeric.ts'; // #1727 item (c)

export const REALTIME_WORLD_FLAG = 'HARIMU_REALTIME_WORLD_ENABLED';
export const REALTIME_PATH = '/api/realtime';
export const WORLD_TOPIC = 'world';
/** Worker → WorldRealtime only. GET /api/realtime never forwards a non-upgrade, so a client cannot post here. */
export const HEADLINE_FANOUT_PATH = '/internal/world-headlines';
export const realtimeWorldEnabled = (env: unknown) => flagOn(env, REALTIME_WORLD_FLAG);
/** #1727: error frames scoped to a topic carry that topic (top-level, as protocol/schemas/v1/error.json allows) while GRAY 143 is on. */
export const REALTIME_ERROR_TOPIC_FLAG = 'HARIMU_REALTIME_ERROR_TOPIC_ENABLED';
export const realtimeErrorTopicEnabled = (env: unknown) => flagOn(env, REALTIME_ERROR_TOPIC_FLAG);

type HeadlineRow = { kind: string; headline: string; detail: string; location: string | null; occurred_at: string };

/** Same object as snapshot `news[]` (buildWorldSnapshot), then occurredAtUnix only when GRAY 139 is on. */
export function worldHeadlineItems(rows: readonly HeadlineRow[], env: unknown) {
  return withOccurredAtUnix(rows.map(row => ({ kind: row.kind, headline: row.headline, detail: row.detail, location: row.location, occurredAt: row.occurred_at })), env);
}

/** Encoded world.headline frames. seq starts at startSeq + 1, so a subscriber whose snapshot was seq 1 continues upward. */
export function worldHeadlineFrames(items: readonly { occurredAt: unknown }[], startSeq: number, at: number): string[] {
  const frames: string[] = [];
  for (let i = 0; i < items.length; i++) frames.push(encodeEnvelope(buildEnvelope('world.headline', items[i], { topic: WORLD_TOPIC, seq: startSeq + i + 1, at })));
  return frames;
}

export type RealtimeSocket = {
  send(data: string): void;
  accept?: () => void;
  addEventListener?(type: string, listener: (event: MessageEvent) => void): void;
};
type Clock = number | (() => number);
type Deps = { env: unknown; db?: GameDatabase; getDatabase?: () => Promise<GameDatabase>; now?: Clock;
  otherTopic?: (topic: unknown, fail: (error: string, reason?: string) => void, at: number) => Promise<boolean>; // #1727 city:<slug>
  otherControl?: (kind: 'resync' | 'unsubscribe', topic: unknown, fail: (error: string, reason?: string) => void, at: number) => Promise<boolean> }; // #1727 city resync/unsubscribe
export type RealtimeCounters = { conn: number; topic: number; subscribed?: boolean };

const atOf = (now?: Clock) => typeof now === 'function' ? now() : (now ?? Math.floor(Date.now() / 1000));

export function attachRealtimeWorld(socket: RealtimeSocket, deps: Deps, counters: RealtimeCounters = { conn: 0, topic: 0 }) {
  const resumed = counters.conn > 0; // the DO keeps counters in the socket attachment; resumed after hibernation: no hello
  const stamp = () => atOf(deps.now);
  const send = (message: ProtocolEnvelope) => socket.send(encodeEnvelope(message));
  const connSeq = () => ++counters.conn;
  const errorTopic = realtimeErrorTopicEnabled(deps.env);
  const fail = (error: string, reason = 'bad_topic', topic?: unknown) => send(errorEnvelope({ error, reason },
    { seq: connSeq(), at: stamp(), ...(errorTopic && isProtocolTopic(topic) ? { topic } : {}) })); // only a valid topic string; else omitted
  const scoped = (topic: unknown) => (error: string, reason?: string) => fail(error, reason, topic); // the fail one requested topic's errors use
  // hello has no topic. Its seq is the connection counter, not the per-topic counter the snapshot uses.
  if (!resumed) {
    socket.accept?.();
    const helloOptions = { seq: connSeq(), at: stamp() };
    send(buildEnvelope('hello', {
      protocol: { min: PROTOCOL_MIN, max: PROTOCOL_MAX }, cityKey: null, topics: [WORLD_TOPIC], heartbeatMs: presenceHeartbeatMs, staleMs: presenceStaleMs,
    }, helloOptions));
  }
  return {
    async onMessage(raw: string) {
      if (raw === 'ping') { send(buildEnvelope('pong', {}, { seq: connSeq(), at: stamp() })); return; }
      let value: unknown;
      try { value = JSON.parse(raw); } catch { fail('Malformed message.', 'malformed'); return; }
      if (!value || typeof value !== 'object' || Array.isArray(value)) { fail('Malformed message.', 'malformed'); return; }
      const msg = value as { type?: unknown; topic?: unknown; topics?: unknown };
      if (msg.type === 'ping') { send(buildEnvelope('pong', {}, { seq: connSeq(), at: stamp() })); return; }
      // #1727 ARC 7790508737. resync's snapshot seq is ++topic, never a reset. unsubscribe only clears fan-out.
      if (msg.type === 'resync' || msg.type === 'unsubscribe') {
        const topics = msg.type === 'resync' ? (msg.topic !== undefined ? [msg.topic] : []) : (Array.isArray(msg.topics) ? msg.topics : (msg.topic !== undefined ? [msg.topic] : []));
        if (topics.length === 0) { fail('A topic is required.'); return; }
        for (const topic of topics) {
          if (topic !== WORLD_TOPIC) { // unset otherControl (city flag off): the same synchronous Unknown topic error
            if (!(deps.otherControl && await deps.otherControl(msg.type, topic, scoped(topic), stamp()))) fail('Unknown topic.', 'bad_topic', topic);
            continue;
          }
          if (msg.type === 'unsubscribe') { counters.subscribed = false; continue; } // no frame; the topic seq stays for a later resync
          const wasLive = counters.topic >= 1 && counters.subscribed !== false;
          if (!wasLive) counters.subscribed = false; // resync does not start live headline fan-out
          const at = stamp();
          const db = deps.db ?? await deps.getDatabase!();
          const snapshot = await readWorldSnapshot(db, deps.env, at);
          send(buildEnvelope('world.snapshot', snapshot, { topic: WORLD_TOPIC, seq: ++counters.topic, at }));
        }
        return;
      }
      if (msg.type !== 'subscribe') return; // skip-unknown: any other client type is not an error
      const topics = Array.isArray(msg.topics) ? msg.topics : (msg.topic !== undefined ? [msg.topic] : []);
      if (topics.length === 0) { fail('A topic is required.'); return; }
      for (const topic of topics) {
        if (topic !== WORLD_TOPIC) { if (!await deps.otherTopic?.(topic, scoped(topic), stamp())) fail('Unknown topic.', 'bad_topic', topic); continue; }
        const at = stamp();
        const db = deps.db ?? await deps.getDatabase!();
        delete counters.subscribed; // a subscribe counts as live again
        counters.topic = 0; // a subscribe starts the topic at seq 1; the snapshot is that first frame
        const snapshot = await readWorldSnapshot(db, deps.env, at);
        const next = () => ++counters.topic;
        send(buildEnvelope('world.snapshot', snapshot, { topic: WORLD_TOPIC, seq: next(), at }));
        // #1727 item (c): occurredAtUnix right after occurredAt on each world.headline when HARIMU_WORLD_NUMERIC_FIELDS_ENABLED is on;
        // flag off returns the same news array, so every frame stays byte-identical.
        const frames = worldHeadlineFrames(withOccurredAtUnix(snapshot.news, deps.env), counters.topic, at);
        for (const frame of frames) socket.send(frame);
        counters.topic += frames.length;
      }
    },
  };
}

/** Node's Response rejects status 101. Workers accepts it when webSocket is set. The stand-in runs only where 101 throws. */
export function upgradeResponse(client: unknown, protocol: string | null): Response {
  const headers = new Headers();
  if (protocol) headers.set('Sec-WebSocket-Protocol', protocol);
  try { return new Response(null, { status: 101, webSocket: client as WebSocket, headers }); }
  catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return { status: 101, headers, body: null, webSocket: client } as unknown as Response;
  }
}

type WorldNamespace = { idFromName(name: string): unknown; get(id: unknown): { fetch(request: Request): Promise<Response> } };
const refuse = (error: string) => Response.json({ error, reason: 'upgrade_required' }, { status: 426, headers: { 'Cache-Control': 'private, no-store' } });
export const offeredProtocol = (request: Request) =>
  request.headers.get('Sec-WebSocket-Protocol')?.split(',').map(part => part.trim()).includes('harimu.v1') ? 'harimu.v1' : null;

/** Best-effort push of world_events rows with id > afterId. No call when there is nothing new or no binding. */
export async function fanoutWorldTickHeadlines(db: GameDatabase, env: unknown, afterId: number, at: number) {
  const selected = await db.prepare('SELECT kind, headline, detail, location, occurred_at FROM world_events WHERE id > ? ORDER BY id').bind(afterId).all<HeadlineRow>();
  const items = worldHeadlineItems(selected.results ?? [], env);
  if (items.length === 0) return;
  const ns = (env as { WORLD_REALTIME?: WorldNamespace } | null)?.WORLD_REALTIME;
  if (!ns) return;
  await ns.get(ns.idFromName(WORLD_TOPIC)).fetch(new Request(`https://world.invalid${HEADLINE_FANOUT_PATH}`, { method: 'POST', body: JSON.stringify({ items, at }) }));
}

/** Flag on: a non-upgrade is 426 before the Durable Object is touched. An upgrade goes to the one WorldRealtime instance. */
export function realtimeUpgrade(request: Request, env: unknown): Response | Promise<Response> {
  if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return refuse('Expected WebSocket upgrade.');
  const ns = (env as { WORLD_REALTIME?: WorldNamespace } | null)?.WORLD_REALTIME;
  if (!ns) return refuse('WebSocket is unavailable.');
  return ns.get(ns.idFromName(WORLD_TOPIC)).fetch(request);
}
