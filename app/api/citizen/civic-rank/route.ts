import { applyIdempotencyKey } from '@/lib/idempotency-key'; // #1727 §8.3
import { env } from 'cloudflare:workers';
import { authenticatedUserId } from '@/lib/auth';
import { getDatabase } from '@/lib/db';
import { readCivicRank } from '@/lib/civic-rank';
import { civicRankFlagOn } from '@/lib/civic-rank-rules';
import { isSameOriginCommand, readCommandObject } from '@/lib/command-request';
import { readCityLocation } from '@/lib/city-location';
import { travelBlock } from '@/lib/travel';
import { uuidPattern } from '@/lib/square-chat-validation';
import { chatBanRefusal } from '@/lib/chat-ban';
import { postCityChatBinds, postCityChatSql } from '@/lib/city-chat';
import { publishCityChat } from '@/lib/realtime-city-chat';
import { rankBragEnabled, rankBragLine } from '@/lib/rank-brag';

// #741: read-only civic rank (Kindle). Flag off: 404 before auth or any database read. GET only; it never writes.
export const dynamic = 'force-dynamic';
const privateJson = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
export async function GET(request: Request) {
  if (!civicRankFlagOn(env)) return privateJson({ error: 'Not found.', reason: 'not_found' }, 404);
  const userId = await authenticatedUserId(request);
  if (!userId) return privateJson({ error: 'Sign in required.' }, 401);
  const db = await getDatabase();
  const citizen = await db.prepare('SELECT nation_id FROM citizens WHERE clerk_user_id=?').bind(userId).first<{ nation_id: string | null }>();
  return privateJson({ civicRank: await readCivicRank(db, userId, citizen?.nation_id) });
}

// #1600: POST {action:'share-rank', id} posts one server-composed rank line to the caller's current city chat (lib/city-chat limits, ban and shadow-mute apply). Flags off: 404 before auth or any read. Client text is never read.
export async function POST(request: Request) {
  if (!rankBragEnabled(env)) return privateJson({ error: 'Not found.', reason: 'not_found' }, 404);
  if (!isSameOriginCommand(request)) return privateJson({ error: 'Same-origin request required.' }, 403);
  let body: Record<string, unknown>;
  try { body = await readCommandObject(request, 1024); } catch { return privateJson({ error: 'Invalid request.' }, 400); }
  { const idem = applyIdempotencyKey(request, body, 'id'); if (idem.refusal) return idem.refusal; body = idem.body; } // #1727 §8.3: share-rank's message id is its request key
  if (body.action !== 'share-rank' || typeof body.id !== 'string' || !uuidPattern.test(body.id)) return privateJson({ error: 'Invalid request.' }, 400);
  const userId = await authenticatedUserId(request);
  if (!userId) return privateJson({ error: 'Sign in required.' }, 401);
  const db = await getDatabase(), id = body.id.toLowerCase(), t = Math.floor(Date.now() / 1000);
  const nationId = (await db.prepare('SELECT nation_id FROM citizens WHERE clerk_user_id=?').bind(userId).first<{ nation_id: string | null }>())?.nation_id;
  if (nationId !== 'kindle') return privateJson({ error: 'Only Kindle citizens have a civic rank to share.' }, 403);
  const text = rankBragLine((await readCivicRank(db, userId, nationId))?.rank);
  if (!text) return privateJson({ error: 'Your rank is not yet one to share.', reason: 'nothing_to_share' }, 409);
  const vars = env as unknown as { HARIMU_CHAT_BAN?: string; HARIMU_TRAVEL_ENABLED?: string };
  const banned = chatBanRefusal(vars.HARIMU_CHAT_BAN, userId, t, 'city'); if (banned) return privateJson(banned, 403);
  const blocked = await travelBlock(db, userId, t, vars.HARIMU_TRAVEL_ENABLED === 'true'); if (blocked) return privateJson({ error: blocked, reason: 'traveling' }, 409);
  const { currentCityId } = await readCityLocation(db, userId, nationId, t);
  const prior = await db.prepare('SELECT user_id,body,city_id,deleted FROM city_chat_messages WHERE id=?').bind(id).first<{ user_id: string; body: string; city_id: string; deleted: number }>();
  if (prior) return prior.user_id === userId && prior.body === text && prior.city_id === currentCityId && !prior.deleted ? privateJson({ shared: true, text, cityId: currentCityId }) : privateJson({ error: 'Request already used.' }, 409);
  await db.prepare('INSERT OR IGNORE INTO square_handles(user_id,handle) VALUES (?,?)').bind(userId, `Citizen-${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`).run();
  const done = await db.prepare(postCityChatSql).bind(...postCityChatBinds(id, text, t, userId, nationId, currentCityId)).run();
  if (done.meta.changes) await publishCityChat(env, { kind: 'message', id, nationId, cityId: currentCityId });
  return done.meta.changes ? privateJson({ shared: true, text, cityId: currentCityId }) : privateJson({ error: 'Wait 10 seconds between messages; limit 20 per hour.', reason: 'rate_limited' }, 429);
}
