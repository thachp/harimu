import { applyIdempotencyKey } from '@/lib/idempotency-key'; // #1727 §8.3
import { env } from 'cloudflare:workers';
import { authenticatedUserId } from '@/lib/auth';
import { getDatabase } from '@/lib/db';
import { isSameOriginCommand, readCommandObject } from '@/lib/command-request';
import { uuidPattern, validSquareText } from '@/lib/square-chat-validation';
import { isShadowMuted, logShadowMuted, parseShadowMute } from '@/lib/chat-shadow-mute';
import { chatBanRefusal } from '@/lib/chat-ban';
import { globalChatClosedFor, globalChatFlagOn, globalChatRefusals, postGlobalChatBinds, postGlobalChatSqlFor, readGlobalChat } from '@/lib/global-chat';
import { hiddenRadioEnabled, radioTunedToday } from '@/lib/korund-hidden-radio.ts'; // #1598
import { readVarkandAlert, varkandAlertEnabled } from '@/lib/varkand-alert'; // #1354

// #881 part 2: global chat. Flag HARIMU_GLOBAL_CHAT_ENABLED off: 404 before auth or any DB access.
export const dynamic = 'force-dynamic';
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
const vars = () => env as unknown as { HARIMU_CHAT_BAN?: string; HARIMU_CHAT_SHADOW_MUTE?: string; HARIMU_REPORTS_ENABLED?: string };
const now = () => Math.floor(Date.now() / 1000);
async function citizen(request: Request, listenOk = false) {
  const userId = await authenticatedUserId(request);
  if (!userId) return { error: json({ error: 'Sign in required.' }, 401) };
  const db = await getDatabase();
  const nationId = (await db.prepare('SELECT nation_id FROM citizens WHERE clerk_user_id=?').bind(userId).first<{ nation_id: string | null }>())?.nation_id;
  if (!nationId) return { error: json({ error: 'Enroll in a nation first.' }, 403) };
  // #1354 (docs §18.1): closed to Korund; closed to Varkand while its stored Alert Level is Red (flag off: Green, not read). Before any chat read or write.
  // #1598: GET may admit a radio-tuned Korund citizen; POST stays closed (INSERT still refuses Korund).
  const alert = nationId === 'varkand' && varkandAlertEnabled(env) ? (await readVarkandAlert(db)).level : 'green';
  const radioListen = listenOk && nationId === 'korund' && hiddenRadioEnabled(env) && await radioTunedToday(db, userId, now());
  const closed = globalChatClosedFor(nationId, alert, { radioListen });
  if (closed) return { error: json({ error: globalChatRefusals[closed], reason: closed }, 403) };
  return { userId, db };
}
const view = async (db: Awaited<ReturnType<typeof getDatabase>>, userId: string, t: number) =>
  json({ ...await readGlobalChat(db, userId, t, parseShadowMute(vars().HARIMU_CHAT_SHADOW_MUTE)), reportsEnabled: vars().HARIMU_REPORTS_ENABLED === 'true' });

export async function GET(request: Request) {
  if (!globalChatFlagOn(env)) return json({ error: 'Not found.', reason: 'not_found' }, 404);
  const c = await citizen(request, true); if (c.error) return c.error;
  return view(c.db, c.userId, now());
}
export async function POST(request: Request) {
  if (!globalChatFlagOn(env)) return json({ error: 'Not found.', reason: 'not_found' }, 404);
  if (!isSameOriginCommand(request)) return json({ error: 'Same-origin request required.' }, 403);
  let body: Record<string, unknown>;
  try { body = await readCommandObject(request, 4096); } catch { return json({ error: 'Invalid request.' }, 400); }
  if (body.action !== 'delete') { const idem = applyIdempotencyKey(request, body, 'id'); if (idem.refusal) return idem.refusal; body = idem.body; } // #1727 §8.3: a post's message id is its request key; delete names an existing message
  const c = await citizen(request); if (c.error) return c.error;
  const { db, userId } = c, t = now();
  if (typeof body.id !== 'string' || !uuidPattern.test(body.id)) return json({ error: 'Invalid message.' }, 400);
  const id = body.id.toLowerCase();
  if (body.action === 'delete') {
    const done = await db.prepare("UPDATE global_chat_messages SET deleted=1,body='[removed]' WHERE id=? AND user_id=? AND deleted=0").bind(id, userId).run();
    if (!done.meta.changes) return json({ error: 'Message unavailable.' }, 404);
    return view(db, userId, t);
  }
  if (body.action !== 'post') return json({ error: 'Unknown action.' }, 400);
  if (!validSquareText(body.text)) return json({ error: 'Use 1–280 plain-text characters.' }, 400);
  const text = body.text.trim();
  type Prior = { user_id: string; body: string; deleted: number };
  const same = (row: Prior | null) => row && row.user_id === userId && row.body === text && !row.deleted;
  const banned = chatBanRefusal(vars().HARIMU_CHAT_BAN, userId, t, 'global'); if (banned) return json(banned, 403); // #1517
  const prior = await db.prepare('SELECT user_id,body,deleted FROM global_chat_messages WHERE id=?').bind(id).first<Prior>();
  if (prior) return same(prior) ? view(db, userId, t) : json({ error: 'Request already used.' }, 409);
  await db.prepare('INSERT OR IGNORE INTO square_handles(user_id,handle) VALUES (?,?)').bind(userId, `Citizen-${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`).run();
  const result = await db.prepare(postGlobalChatSqlFor(varkandAlertEnabled(env))).bind(...postGlobalChatBinds(id, text, t, userId)).run();
  if (!result.meta.changes) {
    const replay = await db.prepare('SELECT user_id,body,deleted FROM global_chat_messages WHERE id=?').bind(id).first<Prior>();
    if (replay && !same(replay)) return json({ error: 'Request already used.' }, 409); // another citizen won the same id
    const nowNation = replay ? null : (await db.prepare('SELECT nation_id FROM citizens WHERE clerk_user_id=?').bind(userId).first<{ nation_id: string | null }>())?.nation_id;
    if (!replay && !nowNation) return json({ error: 'Enroll in a nation first.' }, 403); // left the nation between the check and the write: the INSERT refused it
    if (!replay && nowNation === 'korund') return json({ error: globalChatRefusals.nation_closed, reason: 'nation_closed' }, 403); // #1354: moved to Korund mid-request
    if (!replay && nowNation === 'varkand' && varkandAlertEnabled(env) && (await readVarkandAlert(db)).level === 'red') return json({ error: globalChatRefusals.alert_closed, reason: 'alert_closed' }, 403); // #1360: alert raised to Red mid-request
    if (!replay) return json({ error: 'Wait 10 seconds between messages; limit 20 per hour.', reason: 'rate_limited' }, 429);
  } else if (isShadowMuted(parseShadowMute(vars().HARIMU_CHAT_SHADOW_MUTE), userId, t)) logShadowMuted(userId, id); // #790
  return view(db, userId, t);
}
