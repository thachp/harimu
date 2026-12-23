import { applyIdempotencyKey } from '@/lib/idempotency-key'; // #1727 §8.3
import { env } from 'cloudflare:workers';
import { authenticatedUserId } from '@/lib/auth';
import { getDatabase } from '@/lib/db';
import { isSameOriginCommand, readCommandObject } from '@/lib/command-request';
import { flagOn } from '@/lib/flag-pack.mjs';
import { visitPermitOpts } from '@/lib/home-move';
import { parseTravelCommand, readTravel, startTravel } from '@/lib/travel';
import { nationFoundationTruceFields } from '@/lib/foundation-truce'; // #1547

export const dynamic = 'force-dynamic';
const privateJson = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
const travelEnabled = () => (env as unknown as { HARIMU_TRAVEL_ENABLED?: string }).HARIMU_TRAVEL_ENABLED === 'true';

// #123: read location + travel state (read-only), and start a journey.
export async function GET(request: Request) {
  const userId = await authenticatedUserId(request);
  if (!userId) return privateJson({ error: 'Sign in required.' }, 401);
  const db = await getDatabase(), now = Math.floor(Date.now() / 1000);
  const enabled = travelEnabled();
  const state = await readTravel(db, userId, now, enabled);
  if (!enabled) return privateJson(state); // #1563: same travel flag gate as GET /api/city; omit nationFoundationTruceFields
  const citizen = await db.prepare('SELECT nation_id FROM citizens WHERE clerk_user_id=?').bind(userId).first<{ nation_id: string | null }>();
  return privateJson({ ...state, ...(await nationFoundationTruceFields(db, citizen?.nation_id, state.location?.cityId, now)) });
}

export async function POST(request: Request) {
  const userId = await authenticatedUserId(request);
  if (!userId) return privateJson({ error: 'Sign in required.' }, 401);
  if (!isSameOriginCommand(request)) return privateJson({ error: 'Same-origin request required.' }, 403);
  let body: Record<string, unknown>;
  try { body = await readCommandObject(request, 1024); } catch { return privateJson({ error: 'Send a start-travel command.', reason: 'bad_request' }, 400); }
  { const idem = applyIdempotencyKey(request, body); if (idem.refusal) return idem.refusal; body = idem.body; } // #1727 §8.3: Idempotency-Key fills an absent requestId, GRAY 133
  const command = parseTravelCommand(body);
  if (!command) return privateJson({ error: 'Send action "start-travel", integer x/y and a requestId.', reason: 'bad_request' }, 400);
  const db = await getDatabase();
  const now = Math.floor(Date.now() / 1000);
  const citizen = flagOn(env, 'HARIMU_INTERNAL_PERMIT_ENABLED')
    ? await db.prepare('SELECT nation_id FROM citizens WHERE clerk_user_id=?').bind(userId).first<{ nation_id: string | null }>()
    : null;
  const permit = citizen?.nation_id ? await visitPermitOpts(db, citizen.nation_id, env) : { enabled: false as const };
  const result = await startTravel(db, userId, command, now, travelEnabled(), permit);
  return result.ok ? privateJson(result) : privateJson({ error: result.error, reason: result.reason }, result.status);
}
