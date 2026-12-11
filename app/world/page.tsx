import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { worldDashboardEnabled } from '@/lib/world-dashboard';
import { WorldDashboard } from './world-dashboard';
import './world-dashboard.css';

export const metadata: Metadata = { title: 'The world of Harimu, live' };

/** #1728: public, read-only World Dashboard (UX mockup on #1728). Flag off = 404, as /world is today. */
export default function WorldPage() {
  if (!worldDashboardEnabled()) notFound();
  return <WorldDashboard />;
}
