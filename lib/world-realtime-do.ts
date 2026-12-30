/** #1727 (ARC ruling 7787289264): WorldRealtime, the hibernating Durable Object behind GET /api/realtime topic world.
 *  One instance (idFromName('world')); sockets are accepted with ctx.acceptWebSocket. Connect sends hello; a subscribe sends
 *  world.snapshot (seq 1) then world.headline per current news item through attachRealtimeWorld. A text 'ping' gets 'pong'
 *  from the runtime (setWebSocketAutoResponse) without waking the object, and its timestamp counts as activity. The alarm
 *  closes a socket with no client message or auto-response for WORLD_IDLE_MS. A POST to HEADLINE_FANOUT_PATH pushes
 *  world.headline to sockets that count as subscribed (topic seq ≥ 1 and subscribed !== false). Topic seq continues and the idle timer is not refreshed.
 *  A city:<slug> subscribe, resync, or unsubscribe (GRAY 140) keeps a per-socket city seq in cities. Resync does not change
 *  subscribed. Unsubscribe sets it false so a roster push skips that city. A missing subscribed stays live.
 *  [ASSUMPTION] idle close code 4000 reason 'idle', like CityPresence's 4000 'stale'. */
import type { GameDatabase } from './database-contract.ts';
import { attachRealtimeWorld, HEADLINE_FANOUT_PATH, offeredProtocol, upgradeResponse, worldHeadlineFrames, type RealtimeCounters } from './realtime-world.ts';
import { CITY_PUSH_PATH, cityPresenceFrame, controlCityTopic, realtimeCityEnabled, subscribeCityTopic, type CitySubscriptions, type ReadCityLocation } from './realtime-city.ts';
import type { PresenceMessage } from './city-presence.ts';
import { CITY_CHAT_FANOUT_PATH, CityChatDeliveries, realtimeCityChatEnabled } from './realtime-city-chat.ts';
import { sameOriginSocket } from './origin-bypass.ts';
import { controlNationTopic, realtimeNationEnabled, subscribeNationTopic, type NationSubscriptions } from './realtime-nation.ts';

export const WORLD_IDLE_MS = 5 * 60 * 1000;
export const IDLE_CLOSE_CODE = 4000;

type Attachment = RealtimeCounters & { lastActive: number; userId?: string | null; cities?: CitySubscriptions; nations?: NationSubscriptions };
type Deps = { getDatabase: () => Promise<GameDatabase>; nowMs?: () => number; authenticatedUserId?: (request: Request) => Promise<string | null>; readCityLocation?: ReadCityLocation };
export type HibernatingSocket = { send(data: string): void; close(code?: number, reason?: string): void; serializeAttachment(value: unknown): void; deserializeAttachment(): unknown };
export type WorldRealtimeState = {
  acceptWebSocket(ws: HibernatingSocket): void; getWebSockets(): HibernatingSocket[]; setWebSocketAutoResponse(pair: unknown): void;
  getWebSocketAutoResponseTimestamp(ws: HibernatingSocket): Date | null; storage: { getAlarm(): Promise<number | null>; setAlarm(at: number): Promise<void> };
};
type Globals = { WebSocketPair?: new () => { 0: unknown; 1: HibernatingSocket }; WebSocketRequestResponsePair?: new (request: string, response: string) => unknown };

export class WorldRealtimeCore {
  private readonly nowMs: () => number;
  private readonly cityChat = new CityChatDeliveries();
  constructor(private readonly ctx: WorldRealtimeState, private readonly env: unknown, private readonly deps: Deps) {
    this.nowMs = deps.nowMs ?? Date.now;
    const AutoPair = (globalThis as Globals).WebSocketRequestResponsePair;
    if (AutoPair) ctx.setWebSocketAutoResponse(new AutoPair('ping', 'pong'));
  }

  async fetch(request: Request): Promise<Response> {
    if (request.method === 'POST' && new URL(request.url).pathname === HEADLINE_FANOUT_PATH) {
      const body = await request.json().catch(() => null) as { items?: unknown; at?: unknown } | null;
      const items = Array.isArray(body?.items) ? body.items.filter((item): item is { occurredAt: unknown } => !!item && typeof item === 'object' && !Array.isArray(item)) : [];
      const at = typeof body?.at === 'number' && Number.isSafeInteger(body.at) && body.at >= 0 ? body.at : Math.floor(this.nowMs() / 1000);
      this.deliverHeadlines(items, at);
      return new Response(null, { status: 204 });
    }
    if (request.method === 'POST' && new URL(request.url).pathname === CITY_CHAT_FANOUT_PATH && realtimeCityChatEnabled(this.env)) {
      return this.cityChat.receive(request, this.env, this.deps.getDatabase, () => this.ctx.getWebSockets(), this.nowMs);
    }
    if (new URL(request.url).pathname === CITY_PUSH_PATH && realtimeCityEnabled(this.env)) return this.pushCity(await request.json().catch(() => null) as PresenceMessage | null); // a bad body pushes nothing, as HEADLINE_FANOUT_PATH
    const PairCtor = (globalThis as Globals).WebSocketPair;
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket' || !PairCtor) return Response.json({ error: 'Expected WebSocket upgrade.', reason: 'upgrade_required' }, { status: 426 });
    const pair = new PairCtor(), server = pair[1], now = this.nowMs();
    this.ctx.acceptWebSocket(server);
    const attachment: Attachment = { conn: 0, topic: 0, lastActive: now };
    if (realtimeCityEnabled(this.env)) { // #1727 city:<slug> needs a citizen; O1: a refused Origin leaves the socket signed out
      let allowed = false;
      try { allowed = sameOriginSocket(request, this.env); } catch { /* A malformed Origin is signed out; public topics still work. */ }
      attachment.userId = allowed ? await this.deps.authenticatedUserId?.(request) ?? null : null;
    }
    this.session(server, attachment); // hello; no read
    server.serializeAttachment(attachment);
    if (await this.ctx.storage.getAlarm() === null) await this.ctx.storage.setAlarm(now + WORLD_IDLE_MS);
    return upgradeResponse(pair[0], offeredProtocol(request));
  }

  async webSocketMessage(ws: HibernatingSocket, message: string | ArrayBuffer) {
    const attachment = { ...this.attachment(ws), lastActive: this.nowMs() };
    try { await this.session(ws, attachment).onMessage(typeof message === 'string' ? message : ''); }
    finally { ws.serializeAttachment(attachment); }
  }

  async webSocketClose(ws: HibernatingSocket, code: number) { try { ws.close(code === 1005 || code === 1006 ? 1000 : code, 'bye'); } catch {} }
  async webSocketError(ws: HibernatingSocket) { try { ws.close(1011, 'error'); } catch {} }

  /** Closes each socket idle for WORLD_IDLE_MS and re-arms for the next one to go idle. No database read. */
  async alarm() {
    const now = this.nowMs();
    let next = Infinity;
    for (const ws of this.ctx.getWebSockets()) {
      const last = this.lastActive(ws);
      if (now - last >= WORLD_IDLE_MS) { try { ws.close(IDLE_CLOSE_CODE, 'idle'); } catch {} continue; }
      next = Math.min(next, last + WORLD_IDLE_MS);
    }
    if (next !== Infinity) await this.ctx.storage.setAlarm(next);
  }

  lastActive(ws: HibernatingSocket) { // the later of the last client message and the last runtime auto-response (ping)
    const auto = this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0;
    return Math.max(this.attachment(ws).lastActive, auto);
  }

  private attachment(ws: HibernatingSocket): Attachment {
    return { conn: 0, topic: 0, lastActive: 0, ...(ws.deserializeAttachment() as Partial<Attachment> | null) };
  }

  private session(ws: HibernatingSocket, counters: Attachment) {
    const { getDatabase, readCityLocation } = this.deps, send = (data: string) => ws.send(data);
    const otherTopic = realtimeCityEnabled(this.env) && readCityLocation ? (topic: unknown, fail: (error: string, reason?: string) => void, at: number) =>
      subscribeCityTopic(topic, { getDatabase, env: this.env, userId: counters.userId ?? null, readCityLocation, subs: counters.cities ??= {}, send, fail, at }) : undefined;
    const otherControl = realtimeCityEnabled(this.env) && readCityLocation ? (kind: 'resync' | 'unsubscribe', topic: unknown, fail: (error: string, reason?: string) => void, at: number) =>
      controlCityTopic(kind, topic, { getDatabase, env: this.env, userId: counters.userId ?? null, readCityLocation, hold: counters, send, fail, at }) : undefined;
    let [nationTopic, nationControl] = [otherTopic, otherControl];
    if (realtimeNationEnabled(this.env)) {
      // #1727 A5: nation:<slug> first, then city:<slug>; with the nation flag off the city hooks are passed unchanged.
      nationTopic = async (topic, fail, at) => await subscribeNationTopic(topic, { getDatabase, env: this.env, hold: counters, send, fail, at }) || (otherTopic ? await otherTopic(topic, fail, at) : false);
      nationControl = async (kind, topic, fail, at) => await controlNationTopic(kind, topic, { getDatabase, env: this.env, hold: counters, send, fail, at }) || (otherControl ? await otherControl(kind, topic, fail, at) : false);
    }
    return attachRealtimeWorld({ send }, { env: this.env, getDatabase, now: () => Math.floor(this.nowMs() / 1000), otherTopic: nationTopic, otherControl: nationControl }, counters);
  }

  /** #1727: a CityPresence roster change, as city.presence at the next seq to each socket subscribed to that city. No read. */
  async pushCity(roster: PresenceMessage | null) {
    if (!roster || typeof roster.cityKey !== 'string') return new Response(null, { status: 204 });
    const at = Math.floor(this.nowMs() / 1000);
    for (const ws of this.ctx.getWebSockets()) {
      const attachment = this.attachment(ws), sub = attachment.cities?.[roster.cityKey];
      if (!sub || sub.subscribed === false) continue; // a missing subscribed stays live, including attachments from before this field
      try { ws.send(cityPresenceFrame(sub, roster.cityKey, roster, at)); ws.serializeAttachment(attachment); } catch {}
    }
    return new Response(null, { status: 204 });
  }

  /** Live subscribers only (topic seq ≥ 1, the snapshot, and not unsubscribed). One socket's send failure does not stop the others. */
  private deliverHeadlines(items: readonly { occurredAt: unknown }[], at: number) {
    if (items.length === 0) return;
    for (const ws of this.ctx.getWebSockets()) {
      const next = this.attachment(ws);
      if (next.topic < 1 || next.subscribed === false) continue; // absent subscribed stays live, so older attachments still fan out
      try {
        for (const frame of worldHeadlineFrames(items, next.topic, at)) {
          ws.send(frame);
          next.topic += 1;
          ws.serializeAttachment(next);
        }
      } catch { /* this subscriber */ }
    }
  }
}
