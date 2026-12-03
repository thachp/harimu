import { authenticatedUserId } from '@/lib/auth';
import { isSameOriginCommand } from '@/lib/command-request';
import { env } from 'cloudflare:workers';
import { getDatabase } from '@/lib/db';
import { dormancyEnabled, heartbeat } from '@/lib/dormancy-rules';
import { jobWasReleased, releaseDormantJobs } from '@/lib/dormant-job'; // #1066
import { applySavingsShield, savingsShieldEnabled } from '@/lib/savings-shield';
import { readVerification } from '@/lib/verification';
import { kindleEligibility } from '@/lib/kindle-eligibility';
import { accountElectionEnabled } from '@/lib/preview-election';
import { catchUpEnabled, selectCatchUp } from '@/lib/catch-up'; // #1587
import { newsEditionOptions, readNationalNews } from '@/lib/national-news';

// #739 (ARC): the activity write lives here, not on GET /api/citizen, which stays pure (#205). The client posts once per load.
// Flag HARIMU_DORMANCY_ENABLED off: 404 before any auth or database work. On: last_active_at is bumped at most hourly, and the
// Welcome back info is computed from the prior value, returned only by the request whose guarded UPDATE won (so it shows once).
export const dynamic = 'force-dynamic';
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });

export async function POST(request: Request) {
  if (!dormancyEnabled(env as never)) return json({ error: 'Not found.', reason: 'not_found' }, 404);
  if (!isSameOriginCommand(request)) return json({ error: 'Same-origin request required.' }, 403);
  const userId = await authenticatedUserId(request);
  if (!userId) return json({ error: 'Sign in required.' }, 401);
  const db = await getDatabase(), now = Math.floor(Date.now() / 1000);
  // #1066: release before the bump, while this absence's last_active_at still says Dormant. The raw value is the absence key.
  const prior = await db.prepare('SELECT last_active_at FROM citizens WHERE clerk_user_id=?').bind(userId).first<{ last_active_at: string | null }>();
  await releaseDormantJobs(db, now, userId);
  const result = await heartbeat(db, userId, now);
  // #1587: flag on and a Welcome back already returned: add up to five changes from the citizen's own public nation edition (same options as the news route).
  // Flag off: nothing below runs and the response is byte-identical. A failed read never loses the briefing.
  const respond = async <T extends { welcomeBack: { since: string } | null }>(body: T) => {
    if (!body.welcomeBack || !catchUpEnabled(env as never)) return json(body);
    try {
      const citizen = await db.prepare('SELECT nation_id FROM citizens WHERE clerk_user_id=?').bind(userId).first<{ nation_id: string | null }>();
      const news = citizen?.nation_id ? await readNationalNews(db, citizen.nation_id, now * 1000, newsEditionOptions(env as object, userId)) : null;
      const catchUp = selectCatchUp(news?.items, { sinceMs: Date.parse(body.welcomeBack.since), nowMs: now * 1000 });
      return json(catchUp.length ? { ...body, welcomeBack: { ...body.welcomeBack, catchUp } } : body);
    } catch { return json(body); }
  };
  // #824: on a Welcome back from Dormant or Archived, the Savings Shield credits once per absence. Flag off: not read, not written, no copy change.
  const back = result.welcomeBack;
  if (back && back.status !== 'away') {
    const jobReleased = prior?.last_active_at ? await jobWasReleased(db, userId, prior.last_active_at) : false;
    let shieldCredit: number | undefined;
    if (savingsShieldEnabled(env as never)) {
      const verified = kindleEligibility(await readVerification(userId), { on: accountElectionEnabled(env as never), reason: '' }).eligible;
      const shield = await applySavingsShield(db, userId, Math.floor(Date.parse(back.since) / 1000), now, verified);
      if (shield?.status === 'paid' && !shield.replayed) shieldCredit = shield.creditMinor;
    }
    if (jobReleased || shieldCredit != null) return respond({ ...result, welcomeBack: { ...back, ...(jobReleased ? { jobReleased: true } : {}), ...(shieldCredit != null ? { shield: { creditMinor: shieldCredit } } : {}) } });
  }
  return respond(result);
}
