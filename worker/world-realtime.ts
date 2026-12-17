import { DurableObject } from 'cloudflare:workers';
import { getDatabase } from '../lib/db';
import { authenticatedUserId } from '../lib/auth';
import { readCityLocation } from '../lib/city-location';
import { WorldRealtimeCore, type HibernatingSocket, type WorldRealtimeState } from '../lib/world-realtime-do.ts';

/** #1727: the world topic's hibernating Durable Object (binding WORLD_REALTIME). The logic is in lib/world-realtime-do.ts. */
export class WorldRealtime extends DurableObject {
  private readonly core: WorldRealtimeCore;
  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env as never);
    this.core = new WorldRealtimeCore(ctx as unknown as WorldRealtimeState, env, { getDatabase, authenticatedUserId, readCityLocation });
  }
  async fetch(request: Request) { return this.core.fetch(request); }
  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) { await this.core.webSocketMessage(ws as unknown as HibernatingSocket, message); }
  async webSocketClose(ws: WebSocket, code: number) { await this.core.webSocketClose(ws as unknown as HibernatingSocket, code); }
  async webSocketError(ws: WebSocket) { await this.core.webSocketError(ws as unknown as HibernatingSocket); }
  async alarm() { await this.core.alarm(); }
}
