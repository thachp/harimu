import { env } from 'cloudflare:workers';
import { getDatabase } from '@/lib/db';
import { bindBrasswellPortEnv, bindCorvelIslesEnv, bindDaoWorksEnv, bindDunkarPassEnv, bindDunmorrowEnv, bindMarrowMillsEnv, bindRuelWorksEnv, bindThessalyWellsEnv, bindVakkHarborEnv } from '@/lib/cities';
import { cityIdSummaryEnabled, citySummaryCache, readCitySummary } from '@/lib/city-summary.ts';

const notFound = () => Response.json({ error: 'Not found.', reason: 'not_found' }, { status: 404, headers: { 'Cache-Control': 'private, no-store' } });

/** #1727 item (b): public city summary for visitors, GET /api/cities/summary?cityId=<id>. No auth. Flag off: 404 before any read. */
export async function GET(request: Request) {
  if (!cityIdSummaryEnabled(env)) return notFound();
  for (const bind of [bindBrasswellPortEnv, bindCorvelIslesEnv, bindDaoWorksEnv, bindDunkarPassEnv, bindDunmorrowEnv, bindMarrowMillsEnv, bindRuelWorksEnv, bindThessalyWellsEnv, bindVakkHarborEnv]) bind(env); // a flag-gated resident city is found only while its flag is on
  const cityId = new URL(request.url).searchParams.get('cityId') ?? '';
  const summary = await readCitySummary(await getDatabase(), env, cityId);
  if (!summary) return notFound();
  return Response.json(summary, { headers: { 'Cache-Control': citySummaryCache } });
}
