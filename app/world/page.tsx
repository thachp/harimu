import { env } from 'cloudflare:workers';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { getDatabase } from '@/lib/db';
import { worldDashboardEnabled, worldDashboardUnavailable } from '@/lib/world-dashboard';
import { readWorldSnapshot, worldSnapshotEnabled, type WorldSnapshot } from '@/lib/world-snapshot.ts';
import { WorldDashboard } from './world-dashboard';
import './world-dashboard.css';

/** Per request: vinext must not prerender a stale snapshot. Flag off still calls notFound() before any read. */
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'The world of Harimu, live' };

/** #1727: the snapshot is in the first HTML via the same lib as GET /api/world/snapshot (no self-fetch).
 *  UI pack off stays notFound() before any read. Snapshot flag off or a thrown read is one plain line.
 *  Header and nav stay in WorldDashboard and are not edited here. */
export default async function WorldPage() {
  if (!worldDashboardEnabled()) notFound();
  let snap: WorldSnapshot | null = null;
  if (worldSnapshotEnabled(env)) {
    try { snap = await readWorldSnapshot(await getDatabase(), env); }
    catch { snap = null; }
  }
  if (!snap) return <p className="world-dash">{worldDashboardUnavailable}</p>;
  return <WorldDashboard initial={snap} />;
}
