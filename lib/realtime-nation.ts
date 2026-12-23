/** #1727 A5 (spec §7.2): topic nation:<slug> on GET /api/realtime behind HARIMU_REALTIME_NATION_ENABLED (GRAY 142, dense index 141).
 *  The slug is the public nation id (nations.id, e.g. kindle), checked against the static catalog first so an unknown slug costs no read.
 *  subscribe sends nation.snapshot at seq 1: the nation's public world-snapshot entry, plus the active wars and in-force treaties that
 *  involve it. resync re-sends nation.snapshot at ++seq and does not join anything; unsubscribe sets subscribed false with no frame and
 *  keeps the seq (the world/city conventions, ARC 7790508737). Public: the same for signed-out and signed-in clients, stored state only. */
import type { GameDatabase } from './database-contract.ts';
import { flagOn } from './flag-pack.mjs';
import { buildEnvelope, encodeEnvelope } from './protocol-envelope.ts';
import { readWorldSnapshot, type WorldSnapshot } from './world-snapshot.ts';

export const REALTIME_NATION_FLAG = 'HARIMU_REALTIME_NATION_ENABLED';
export const realtimeNationEnabled = (env: unknown) => flagOn(env, REALTIME_NATION_FLAG);
const NATION_SLUGS: readonly string[] = ['kindle', 'korund', 'aurelle', 'fulmara', 'meridian', 'confluence', 'ilmar', 'hoarvale', 'veldwood', 'varkand'];

/** Per socket, keyed by nation slug. */
export type NationSubscriptions = Record<string, { topic: string; seq: number; subscribed?: boolean }>;
export type NationControl = {
  getDatabase: () => Promise<GameDatabase>; env: unknown; hold: { nations?: NationSubscriptions };
  send: (frame: string) => void; fail: (error: string, reason?: string) => void; at: number;
};

/** nation:<slug> -> slug when the slug is a catalog nation; null otherwise. No read. */
export function nationSlug(topic: unknown): string | null {
  if (typeof topic !== 'string' || !topic.startsWith('nation:')) return null;
  const slug = topic.slice('nation:'.length);
  return NATION_SLUGS.includes(slug) ? slug : null;
}

/** Pure: the public nation snapshot. Only wars and treaties that name this nation. */
export function nationSnapshot(snapshot: WorldSnapshot, slug: string) {
  return {
    asOf: snapshot.asOf, gameDay: snapshot.gameDay,
    nation: snapshot.nations.find(n => n.id === slug) ?? null,
    wars: snapshot.wars.filter(w => w.attacker === slug || w.defender === slug),
    treaties: snapshot.treaties.filter(t => t.nations.includes(slug as (typeof t.nations)[number])),
  };
}

async function sendSnapshot(slug: string, topic: string, sub: NationSubscriptions[string], c: NationControl) {
  const snapshot = await readWorldSnapshot(await c.getDatabase(), c.env, c.at);
  c.send(encodeEnvelope(buildEnvelope('nation.snapshot', nationSnapshot(snapshot, slug), { topic, seq: ++sub.seq, at: c.at })));
}

/** subscribe: nation.snapshot at seq 1 and live. False: not a catalog nation topic (the caller sends its Unknown topic error). */
export async function subscribeNationTopic(topic: unknown, c: NationControl): Promise<boolean> {
  const slug = nationSlug(topic);
  if (!slug) return false;
  const sub = (c.hold.nations ??= {})[slug] = { topic: topic as string, seq: 0 }; // a subscribe starts the topic at seq 1
  await sendSnapshot(slug, topic as string, sub, c);
  return true;
}

/** resync / unsubscribe, matching world: resync sends the snapshot at ++seq; unsubscribe sends nothing and keeps the seq. */
export async function controlNationTopic(kind: 'resync' | 'unsubscribe', topic: unknown, c: NationControl): Promise<boolean> {
  const slug = nationSlug(topic);
  if (!slug) return false;
  const sub = c.hold.nations?.[slug];
  if (kind === 'unsubscribe') { if (sub) sub.subscribed = false; return true; }
  const subs = c.hold.nations ??= {};
  const next = sub ?? (subs[slug] = { topic: topic as string, seq: 0, subscribed: false }); // a first resync does not subscribe
  await sendSnapshot(slug, topic as string, next, c);
  return true;
}
