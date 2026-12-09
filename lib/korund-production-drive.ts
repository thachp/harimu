/** #1608: Production Drive during the quarterly Quota Rally (docs daily loops §11.5; Korund holidays table: "Quota Rally: quarterly production drives").
 *  Derive on read from the #1116 Rally instants. No new clock, flag, table, or copy. The Drive window is the real UTC day of each Rally timestamp.
 *  The collective goal reuses the existing weekly work-unit food quota (#41). Medals and Standing stay the #737/#994 weekly path. Stability bonus is deferred. */
import { KORUND_QUOTA_RALLY_INTERVAL_MS, korundNextQuotaRallyAt } from './korund-plan-calendar.ts';
import { pressPack } from './press-templates.ts';

const DAY_MS = 86_400_000;

export const utcDayStartMs = (ms: number) => Math.floor((Number.isFinite(ms) ? Math.trunc(ms) : 0) / DAY_MS) * DAY_MS;

export function korundQuotaRallyAtOrBefore(nowMs: number): number {
  return korundNextQuotaRallyAt(nowMs) - KORUND_QUOTA_RALLY_INTERVAL_MS;
}

/** Rally instant whose real UTC day covers `nowMs`, or null when that day is not a Rally day. */
export function korundProductionDriveRallyAt(nowMs: number): number | null {
  const now = Number.isFinite(nowMs) ? Math.trunc(nowMs) : 0;
  if (!Number.isFinite(nowMs)) return null; // #1643 non-finite clock: no ceremony
  const day = utcDayStartMs(now);
  const last = korundQuotaRallyAtOrBefore(now);
  const next = korundNextQuotaRallyAt(now);
  if (utcDayStartMs(last) === day) return last;
  if (utcDayStartMs(next) === day) return next;
  return null;
}

/** Most recent Rally whose UTC day has already ended, or null while that day is still open or the Rally is still ahead. */
export function korundClosedProductionDriveRallyAt(nowMs: number): number | null {
  const now = Number.isFinite(nowMs) ? Math.trunc(nowMs) : 0;
  const last = korundQuotaRallyAtOrBefore(now);
  return utcDayStartMs(last) + DAY_MS <= now ? last : null;
}

export type ProductionDriveView = { rallyAt: number; title: string; text: string };

function driveTemplate(id: 'korund-drive-open' | 'korund-drive-close'): { title: string; text: string } {
  const row = pressPack('korund')?.templates.find((item) => item.id === id);
  return { title: row?.headline ?? '', text: row ? row.body.join(' ') : '' };
}

export function readProductionDrive(nowMs: number): ProductionDriveView | null {
  const rallyAt = korundProductionDriveRallyAt(nowMs);
  return rallyAt === null ? null : { rallyAt, ...driveTemplate('korund-drive-open') };
}

export function productionDriveNewsItems(nowMs: number) {
  const items: { id: string; title: string; text: string; occurredAt: number; source: 'deterministic'; kind: 'template' }[] = [];
  const openAt = korundProductionDriveRallyAt(nowMs);
  if (openAt !== null) {
    items.push({ id: `korund:drive-open:${openAt}`, ...driveTemplate('korund-drive-open'), occurredAt: openAt, source: 'deterministic', kind: 'template' });
    return items;
  }
  const closedAt = korundClosedProductionDriveRallyAt(nowMs);
  if (closedAt !== null) {
    items.push({ id: `korund:drive-close:${closedAt}`, ...driveTemplate('korund-drive-close'), occurredAt: utcDayStartMs(closedAt) + DAY_MS, source: 'deterministic', kind: 'template' });
  }
  return items;
}
