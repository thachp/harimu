/** #1727 (ARC ruling 7787289264): WorldRealtime, the hibernating Durable Object behind GET /api/realtime topic world.
 *  One instance (idFromName('world')); sockets are accepted with ctx.acceptWebSocket. Connect sends hello; a subscribe sends
 *  world.snapshot (seq 1) then world.headline per current news item through attachRealtimeWorld. A text 'ping' gets 'pong'
 *  from the runtime (setWebSocketAutoResponse) without waking the object, and its timestamp counts as activity. The alarm
 *  closes a socket with no client message or auto-response for WORLD_IDLE_MS. A POST to HEADLINE_FANOUT_PATH pushes
 *  world.headline to sockets that count as subscribed (topic seq ≥ 1 and subscribed !== false). Topic seq continues and the idle timer is not refreshed.
 *  [ASSUMPTION] idle close code 4000 reason 'idle', like CityPresence's 4000 'stale'. */
import type { GameDatabase } from './database-contract.ts';
import { attachRealtimeWorld, HEADLINE_FANOUT_PATH, offeredProtocol, upgradeResponse, worldHeadlineFrames, type RealtimeCounters } from './realtime-world.ts';

export const WORLD_IDLE_MS = 5 * 60 * 1000;
export const IDLE_CLOSE_CODE = 4000;

type Attachment = RealtimeCounters & { lastActive: number };
export type HibernatingSocket = { send(data: string): void; close(code?: number, reason?: string): void; serializeAttachment(value: unknown): void; deserializeAttachment(): unknown };
export type WorldRealtimeState = {
  acceptWebSocket(ws: HibernatingSocket): void; getWebSockets(): HibernatingSocket[]; setWebSocketAutoResponse(pair: unknown): void;
  getWebSocketAutoResponseTimestamp(ws: HibernatingSocket): Date | null; storage: { getAlarm(): Promise<number | null>; setAlarm(at: number): Promise<void> };
};
type Globals = { WebSocketPair?: new () => { 0: unknown; 1: HibernatingSocket }; WebSocketRequestResponsePair?: new (request: string, response: string) => unknown };

export class WorldRealtimeCore {
  private readonly nowMs: () => number;
  constructor(private readonly ctx: WorldRealtimeState, private readonly env: unknown, private readonly deps: { getDatabase: () => Promise<GameDatabase>; nowMs?: () => number }) {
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
    const PairCtor = (globalThis as Globals).WebSocketPair;
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket' || !PairCtor) return Response.json({ error: 'Expected WebSocket upgrade.', reason: 'upgrade_required' }, { status: 426 });
    const pair = new PairCtor(), server = pair[1], now = this.nowMs();
    this.ctx.acceptWebSocket(server);
    const attachment: Attachment = { conn: 0, topic: 0, lastActive: now };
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

  private session(ws: HibernatingSocket, counters: RealtimeCounters) {
    return attachRealtimeWorld({ send: data => ws.send(data) }, { env: this.env, getDatabase: this.deps.getDatabase, now: () => Math.floor(this.nowMs() / 1000) }, counters);
  }
}
