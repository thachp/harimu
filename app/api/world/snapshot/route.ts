import { env } from 'cloudflare:workers';
import { getDatabase } from '@/lib/db';
import { readWorldSnapshot, worldSnapshotCache, worldSnapshotEnabled } from '@/lib/world-snapshot.ts';

/** #1728 ARC D2: public, read-only World Dashboard snapshot. Flag off: 404 before any read. On: stored state only (no advanceWorld), no auth, cached 60 s at the edge. */
export async function GET() {
  if (!worldSnapshotEnabled(env)) return Response.json({ error: 'Not found.', reason: 'not_found' }, { status: 404, headers: { 'Cache-Control': 'private, no-store' } });
  return Response.json(await readWorldSnapshot(await getDatabase(), env), { headers: { 'Cache-Control': worldSnapshotCache } });
}
