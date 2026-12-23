import { applyIdempotencyKey } from '@/lib/idempotency-key'; // #1727 §8.3
import { env } from 'cloudflare:workers';
import { authenticatedUserId } from '@/lib/auth';
import { getDatabase } from '@/lib/db';
import { isSameOriginCommand, readCommandObject } from '@/lib/command-request';
import { uuidPattern, validSquareText } from '@/lib/square-chat-validation';
import { isShadowMuted, logShadowMuted, parseShadowMute } from '@/lib/chat-shadow-mute';
import { chatBanRefusal } from '@/lib/chat-ban';
import { blockDmSql, dmBlockCopy, dmBlockOn, dmBlockedByMe, dmBlockedEitherWaySql, dmChatFlagOn, dmConversationId, postDmChatBinds, postDmChatSql, readDmChat, unblockDmSql } from '@/lib/dm-chat';

// #881 part 3: DMs. Flag HARIMU_DM_CHAT_ENABLED off: 404 before auth or any DB access.
export const dynamic = 'force-dynamic';
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
const vars = () => env as unknown as { HARIMU_CHAT_BAN?: string; HARIMU_CHAT_SHADOW_MUTE?: string; HARIMU_REPORTS_ENABLED?: string };
const now = () => Math.floor(Date.now() / 1000);
async function citizen(request: Request) {
  const userId = await authenticatedUserId(request);
  if (!userId) return { error: json({ error: 'Sign in required.' }, 401) };
  const db = await getDatabase();
  const nationId = (await db.prepare('SELECT nation_id FROM citizens WHERE clerk_user_id=?').bind(userId).first<{ nation_id: string | null }>())?.nation_id;
  if (!nationId) return { error: json({ error: 'Enroll in a nation first.' }, 403) };
  return { userId, db };
}
const peerOf = (value: unknown) => typeof value === 'string' && value.length > 0 && value.length <= 128 ? value : null;
const view = async (db: Awaited<ReturnType<typeof getDatabase>>, userId: string, peerId: string, t: number) =>
  json({ ...await readDmChat(db, userId, peerId, t, parseShadowMute(vars().HARIMU_CHAT_SHADOW_MUTE)), reportsEnabled: vars().HARIMU_REPORTS_ENABLED === 'true', blockedByMe: await dmBlockedByMe(db, userId, peerId) }); // #1516

export async function GET(request: Request) {
  if (!dmChatFlagOn(env)) return json({ error: 'Not found.', reason: 'not_found' }, 404);
  const c = await citizen(request); if (c.error) return c.error;
  const peerId = peerOf(new URL(request.url).searchParams.get('peer'));
  if (!peerId || peerId === c.userId) return json({ error: 'Choose another citizen to message.' }, 400);
  if (!(await c.db.prepare('SELECT 1 AS ok FROM citizens WHERE clerk_user_id=? AND nation_id IS NOT NULL').bind(peerId).first()))
    return json({ error: 'That citizen is not available.' }, 404);
  return view(c.db, c.userId, peerId, now());
}
export async function POST(request: Request) {
  if (!dmChatFlagOn(env)) return json({ error: 'Not found.', reason: 'not_found' }, 404);
  if (!isSameOriginCommand(request)) return json({ error: 'Same-origin request required.' }, 403);
  let body: Record<string, unknown>;
  try { body = await readCommandObject(request, 4096); } catch (e) { return json({ error: e instanceof Error && e.message === 'Request too large.' ? 'Request too large.' : 'Invalid request.' }, e instanceof Error && e.message === 'Request too large.' ? 413 : 400); }
  if (body.action !== 'delete' && body.action !== 'block' && body.action !== 'unblock') { const idem = applyIdempotencyKey(request, body, 'id'); if (idem.refusal) return idem.refusal; body = idem.body; } // #1727 §8.3: a post's message id is its request key; delete/block/unblock do not mint a message
  const c = await citizen(request); if (c.error) return c.error;
  const { db, userId } = c, t = now(), peerId = peerOf(body.peer);
  if (!peerId || peerId === userId) return json({ error: 'Choose another citizen to message.' }, 400);
  if (body.action === 'block' && dmBlockOn(env)) { // #1516: idempotent; no message id; not gated by #1517/#790
    const done = await db.prepare(blockDmSql).bind(userId, t, peerId, userId).run();
    if (!done.meta.changes && !(await db.prepare('SELECT 1 AS ok FROM citizens WHERE clerk_user_id=? AND nation_id IS NOT NULL').bind(peerId).first()))
      return json({ error: 'That citizen is not available.' }, 404);
    return view(db, userId, peerId, t);
  }
  if (body.action === 'unblock' && dmBlockOn(env)) { await db.prepare(unblockDmSql).bind(userId, peerId).run(); return view(db, userId, peerId, t); }
  if (typeof body.id !== 'string' || !uuidPattern.test(body.id)) return json({ error: 'Invalid message.' }, 400);
  const id = body.id.toLowerCase();
  if (body.action === 'delete') {
    const done = await db.prepare("UPDATE dm_chat_messages SET deleted=1,body='[removed]' WHERE id=? AND sender_id=? AND deleted=0").bind(id, userId).run();
    if (!done.meta.changes) return json({ error: 'Message unavailable.' }, 404);
    return view(db, userId, peerId, t);
  }
  if (body.action !== 'post') return json({ error: 'Unknown action.' }, 400);
  if (!validSquareText(body.text)) return json({ error: 'Use 1–280 plain-text characters.' }, 400);
  const text = body.text.trim(), conversationId = dmConversationId(userId, peerId);
  type Prior = { sender_id: string; body: string; deleted: number };
  const same = (row: Prior | null) => row && row.sender_id === userId && row.body === text && !row.deleted;
  const banned = chatBanRefusal(vars().HARIMU_CHAT_BAN, userId, t, 'dm'); if (banned) return json(banned, 403); // #1517
  const prior = await db.prepare('SELECT sender_id,body,deleted FROM dm_chat_messages WHERE id=?').bind(id).first<Prior>();
  if (prior) return same(prior) ? view(db, userId, peerId, t) : json({ error: 'Request already used.' }, 409);
  await db.prepare('INSERT OR IGNORE INTO square_handles(user_id,handle) VALUES (?,?)').bind(userId, `Citizen-${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`).run();
  const result = await db.prepare(postDmChatSql).bind(...postDmChatBinds(id, conversationId, text, t, userId, peerId)).run();
  if (!result.meta.changes) {
    const replay = await db.prepare('SELECT sender_id,body,deleted FROM dm_chat_messages WHERE id=?').bind(id).first<Prior>();
    if (replay && !same(replay)) return json({ error: 'Request already used.' }, 409); // another citizen won the same id
    if (!replay && !(await db.prepare('SELECT nation_id FROM citizens WHERE clerk_user_id=?').bind(userId).first<{ nation_id: string | null }>())?.nation_id)
      return json({ error: 'Enroll in a nation first.' }, 403);
    if (!replay && !(await db.prepare('SELECT nation_id FROM citizens WHERE clerk_user_id=?').bind(peerId).first<{ nation_id: string | null }>())?.nation_id)
      return json({ error: 'That citizen is not available.' }, 404);
    if (!replay && await db.prepare(dmBlockedEitherWaySql).bind(userId, peerId, peerId, userId).first())
      return json({ error: dmBlockCopy.refusal, reason: 'dm_blocked' }, 403); // #1516: same line whichever side blocked
    if (!replay) return json({ error: 'Wait 10 seconds between messages; limit 20 per hour.', reason: 'rate_limited' }, 429);
  } else if (isShadowMuted(parseShadowMute(vars().HARIMU_CHAT_SHADOW_MUTE), userId, t)) logShadowMuted(userId, id); // #790
  return view(db, userId, peerId, t);
}
