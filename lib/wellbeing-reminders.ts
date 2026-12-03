/** #1584: optional break reminder and personal daily time limit (docs Wellbeing "Time and wellbeing tools"; Decision 73). Opt-in, both Off by
 *  default. Browser-only: the record lives in localStorage under WELLBEING_KEY; nothing is sent to the server and no usage is collected. Only
 *  visible-tab time counts. The limit is soft: one notice per local day, never a block. Wording is the #537 copy module as is.
 *  NEXT_PUBLIC_HARIMU_WELLBEING_REMINDERS is a HARIMU_UI_PACK flag (dense index 79, pin by indexOf; becomes 80 after #1583 lands). Only "true" enables it. */
export const WELLBEING_REMINDERS_FLAG = 'NEXT_PUBLIC_HARIMU_WELLBEING_REMINDERS';
export function wellbeingRemindersFlag(): string | undefined { try { return process.env.NEXT_PUBLIC_HARIMU_WELLBEING_REMINDERS; } catch { return undefined; } }
export function wellbeingRemindersEnabled(value: string | undefined = wellbeingRemindersFlag()): boolean { return value === 'true'; }

export const WELLBEING_KEY = 'harimu:wellbeing:v1';
export const reminderChoices = [30, 60, 90, 120] as const;
export const limitChoices = [60, 120, 180, 240] as const;
/** A longer gap between ticks (sleep, a frozen tab) counts as this much at most, so a reminder never fires for time the player was away. */
export const MAX_TICK_SECONDS = 60;
export type ReminderMinutes = typeof reminderChoices[number];
export type LimitMinutes = typeof limitChoices[number];
export type WellbeingState = { reminderMinutes: ReminderMinutes | null; limitMinutes: LimitMinutes | null; day: string; todaySeconds: number; sinceReminderSeconds: number; limitShownDay: string | null };
export type WellbeingPrompt = 'none' | 'reminder' | 'limit';

export const offState = (): WellbeingState => ({ reminderMinutes: null, limitMinutes: null, day: '', todaySeconds: 0, sinceReminderSeconds: 0, limitShownDay: null });
const pad = (n: number) => String(n).padStart(2, '0');
/** The player's local calendar day: the limit counter rolls over at local midnight. */
export function localDay(ms: number): string { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
const seconds = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0;
const dayText = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;

/** Any stored value, parsed or not. Anything missing, out of range or corrupt falls back to Off and zero; this never throws. */
export function wellbeingState(value: unknown): WellbeingState {
  let source: unknown = value;
  if (typeof value === 'string') { try { source = JSON.parse(value); } catch { return offState(); } }
  if (!source || typeof source !== 'object' || Array.isArray(source)) return offState();
  const s = source as Record<string, unknown>;
  return {
    reminderMinutes: reminderChoices.includes(s.reminderMinutes as ReminderMinutes) ? s.reminderMinutes as ReminderMinutes : null,
    limitMinutes: limitChoices.includes(s.limitMinutes as LimitMinutes) ? s.limitMinutes as LimitMinutes : null,
    day: dayText(s.day) ?? '', todaySeconds: seconds(s.todaySeconds), sinceReminderSeconds: seconds(s.sinceReminderSeconds), limitShownDay: dayText(s.limitShownDay),
  };
}

/** One tick. Hidden-tab time and time with both settings Off are not counted. The limit notice wins over a reminder and shows once a day. */
export function wellbeingTick(state: WellbeingState, nowMs: number, elapsedSeconds: number, visible: boolean): { state: WellbeingState; prompt: WellbeingPrompt } {
  if (!visible || (state.reminderMinutes === null && state.limitMinutes === null)) return { state, prompt: 'none' };
  const day = localDay(nowMs), add = Math.min(seconds(elapsedSeconds), MAX_TICK_SECONDS), fresh = day !== state.day;
  const next = { ...state, day, todaySeconds: (fresh ? 0 : state.todaySeconds) + add, sinceReminderSeconds: (fresh ? 0 : state.sinceReminderSeconds) + add };
  if (next.limitMinutes !== null && next.limitShownDay !== day && next.todaySeconds >= next.limitMinutes * 60) return { state: { ...next, limitShownDay: day, sinceReminderSeconds: 0 }, prompt: 'limit' };
  if (next.reminderMinutes !== null && next.sinceReminderSeconds >= next.reminderMinutes * 60) return { state: { ...next, sinceReminderSeconds: 0 }, prompt: 'reminder' };
  return { state: next, prompt: 'none' };
}

/** Change a setting; turning the reminder on or changing it starts a fresh interval. */
export function withSettings(state: WellbeingState, reminderMinutes: ReminderMinutes | null, limitMinutes: LimitMinutes | null): WellbeingState {
  return { ...state, reminderMinutes, limitMinutes, sinceReminderSeconds: reminderMinutes === state.reminderMinutes ? state.sinceReminderSeconds : 0 };
}

/** "30 minutes", "1 hour", "1 hour 30 minutes", "2 hours": fills {interval} and {limit} in the copy. */
export function minutesText(minutes: number): string {
  const h = Math.floor(minutes / 60), m = minutes % 60, hours = h ? `${h} hour${h === 1 ? '' : 's'}` : '', mins = m ? `${m} minutes` : '';
  return [hours, mins].filter(Boolean).join(' ');
}
export function fillCopy(template: string, minutes: number): string { return template.replace(/\{interval\}|\{limit\}/g, minutesText(minutes)); }
/** Rotates the reminder bodies so the card does not feel canned. */
export function reminderBodyIndex(count: number, length: number): number { return length > 0 ? ((count % length) + length) % length : 0; }
