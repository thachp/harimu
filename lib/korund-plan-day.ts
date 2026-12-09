/** #1616: Plan Day ceremony on the Five-Year Plan clock (docs holidays table: "Plan Day: the start of each Five-Year Plan"; §12.11).
 *  Derive on read from the #1116 Plan Day instants, same UTC-day window as #1608. No new clock, flag, table, copy, or Plan Commission figures.
 *  Brigade results stay the existing weekly quota, medals and Standing already on the plan. */
import { korundCurrentPlanStartedAt, korundNextPlanDayAt } from './korund-plan-calendar.ts';
import { utcDayStartMs } from './korund-production-drive.ts';
import { pressPack } from './press-templates.ts';

export function korundPlanDayAt(nowMs: number): number | null {
  const now = Number.isFinite(nowMs) ? Math.trunc(nowMs) : 0;
  if (!Number.isFinite(nowMs)) return null; // #1643 non-finite clock: no ceremony
  const day = utcDayStartMs(now);
  const last = korundCurrentPlanStartedAt(now);
  const next = korundNextPlanDayAt(now);
  if (utcDayStartMs(last) === day) return last;
  if (utcDayStartMs(next) === day) return next;
  return null;
}

export type PlanDayView = { planDayAt: number; title: string; text: string };

function planDayTemplate(): { title: string; text: string } {
  const row = pressPack('korund')?.templates.find((item) => item.id === 'korund-plan-day');
  return { title: row?.headline ?? '', text: row ? row.body.join(' ') : '' };
}

export function readPlanDay(nowMs: number): PlanDayView | null {
  const planDayAt = korundPlanDayAt(nowMs);
  return planDayAt === null ? null : { planDayAt, ...planDayTemplate() };
}

export function planDayNewsItems(nowMs: number) {
  const planDayAt = korundPlanDayAt(nowMs);
  if (planDayAt === null) return [];
  return [{ id: `korund:plan-day:${planDayAt}`, ...planDayTemplate(), occurredAt: planDayAt, source: 'deterministic' as const, kind: 'template' as const }];
}
