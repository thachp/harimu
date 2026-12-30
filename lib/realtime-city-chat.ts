/** #1727 C2: live city chat over the existing city:<slug> topic. Internal Worker-to-WorldRealtime path only. */
import type { GameDatabase } from './database-contract.ts';
import { cityChatFlagOn, readCityChatDelivery } from './city-chat.ts';
import { parseShadowMute } from './chat-shadow-mute.ts';
import { flagOn } from './flag-pack.mjs';
import { cityPresenceKey } from './city-presence.ts';
import type { CityEnv, CitySubscriptions } from './realtime-city.ts';
import { buildEnvelope, encodeEnvelope } from './protocol-envelope.ts';

export const CITY_CHAT_FANOUT_PATH = '/internal/city-chat';

type ChatEvent = { kind: 'message'; id: string; nationId: string; cityId: string };
type Attachment = { userId?: string | null; cities?: CitySubscriptions };
type Socket = { send(data: string): void; serializeAttachment(value: unknown): void; deserializeAttachment(): unknown };

export const realtimeCityChatEnabled = (env: unknown): boolean =>
  ['HARIMU_REALTIME_CITY_CHAT_ENABLED', 'HARIMU_REALTIME_WORLD_ENABLED', 'HARIMU_REALTIME_CITY_ENABLED'].every(flag => flagOn(env, flag))
  && cityChatFlagOn(env);

/** Best effort: the stored message remains available over HTTP if live delivery fails. */
export async function publishCityChat(env: unknown, event: ChatEvent): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    if (!realtimeCityChatEnabled(env)) return;
    const ns = (env as CityEnv).WORLD_REALTIME;
    if (!ns) return;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new DOMException('City chat fan-out timed out.', 'TimeoutError')), 500);
    });
    const request = new Request(`https://world-realtime${CITY_CHAT_FANOUT_PATH}`, {
      method: 'POST',
      body: JSON.stringify({ kind: event.kind, id: event.id, nationId: event.nationId, cityId: event.cityId }),
    });
    const send = ns.get(ns.idFromName('world')).fetch(request).then(response => {
      if (!response.ok) throw new Error('City chat fan-out refused.');
    });
    await Promise.race([send, timeout]);
  } catch (error) {
    console.warn('city chat fan-out failed:', error instanceof Error || error instanceof DOMException ? error.name : 'UnknownError');
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

const attachmentOf = (ws: Socket) => (ws.deserializeAttachment() as Attachment | null) ?? {};

function liveSubscription(attachment: Attachment, key: string) {
  const sub = attachment.cities?.[key];
  return attachment.userId && sub && sub.subscribed !== false && sub.seq >= 1 ? sub : undefined;
}

/** Serializes chat deliveries so each one reads the latest stored state in arrival order. */
export class CityChatDeliveries {
  private tail: Promise<void> = Promise.resolve();

  receive(request: Request, env: unknown, getDatabase: () => Promise<GameDatabase>, sockets: () => Socket[], nowMs: () => number): Promise<Response> {
    const next = this.tail
      .then(() => this.deliver(request, env, getDatabase, sockets, nowMs))
      .catch(() => new Response(null, { status: 500 }));
    this.tail = next.then(() => undefined);
    return next;
  }

  private async deliver(request: Request, env: unknown, getDatabase: () => Promise<GameDatabase>, sockets: () => Socket[], nowMs: () => number): Promise<Response> {
    if (!realtimeCityChatEnabled(env)) return new Response(null, { status: 204 });
    const event = await request.json().catch(() => null) as Partial<ChatEvent> | null;
    if (!event || event.kind !== 'message' || typeof event.id !== 'string' || typeof event.nationId !== 'string' || typeof event.cityId !== 'string') {
      return new Response(null, { status: 400 });
    }
    const { id, nationId, cityId } = event;
    const key = cityPresenceKey(nationId, cityId);
    const users = new Set(sockets().map(attachmentOf).filter(a => liveSubscription(a, key)).map(a => a.userId!));
    if (users.size === 0) return new Response(null, { status: 204 });

    const db = await getDatabase();
    const muted = parseShadowMute((env as { HARIMU_CHAT_SHADOW_MUTE?: string }).HARIMU_CHAT_SHADOW_MUTE);
    const delivery = await readCityChatDelivery(db, id, nationId, cityId, [...users], Math.floor(nowMs() / 1000), muted);
    if (!realtimeCityChatEnabled(env)) return new Response(null, { status: 204 });
    const at = Math.floor(nowMs() / 1000);
    for (const ws of sockets()) {
      try {
        const attachment = attachmentOf(ws);
        const sub = liveSubscription(attachment, key);
        const message = attachment.userId ? delivery.get(attachment.userId) : undefined;
        if (!sub || !message) continue;
        const frame = encodeEnvelope(buildEnvelope('chat.message', { nationId, cityId, message }, { topic: sub.topic, seq: sub.seq + 1, at }));
        ws.send(frame);
        sub.seq += 1;
        ws.serializeAttachment(attachment);
      } catch { /* One failed subscriber does not stop the others. */ }
    }
    return new Response(null, { status: 204 });
  }
}
