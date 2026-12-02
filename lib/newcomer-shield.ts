/** #1548: read-only newcomer-shield notice for a citizen still inside 14 real days of created_at (docs §15.4). */
import type { GameDatabase } from './database-contract.ts';
import { NEWCOMER_SHIELD_SECONDS } from './army-conscription.ts';
import { newcomerShield } from './war-protections-copy.ts';

export type NewcomerShieldRead = { label: string; banner: string; explainer: string; endsAt: number; proposal: true };

/** Floors ISO timestamps to whole seconds. runDraft compares created_at as an ISO string, so a created_at with milliseconds (e.g. 12:00:00.500Z) can drop from this readout at the end second while the draft still skips that citizen for up to one more second. Harmless. */
export function createdAtSeconds(createdAt: string | number): number {
  return typeof createdAt === 'number' ? Math.floor(createdAt) : Math.floor(Date.parse(String(createdAt)) / 1000);
}

/** True while `now` is before created_at + 14 real days. The exact end second is outside the window, matching runDraft's `created_at <= now - 14 days` cut. */
export function inNewcomerShield(createdAt: string | number, now: number): boolean {
  const at = createdAtSeconds(createdAt);
  return Number.isFinite(at) && Math.floor(now) < at + NEWCOMER_SHIELD_SECONDS;
}

export function newcomerShieldRead(createdAt: string | number, now: number): NewcomerShieldRead | null {
  if (!inNewcomerShield(createdAt, now)) return null;
  const at = createdAtSeconds(createdAt);
  return { label: newcomerShield.label, banner: newcomerShield.banner.text, explainer: newcomerShield.explainer.text, endsAt: at + NEWCOMER_SHIELD_SECONDS, proposal: true };
}

export async function newcomerShieldFields(db: GameDatabase, userId: string | null | undefined, now: number): Promise<{ newcomerShield: NewcomerShieldRead } | Record<string, never>> {
  if (!userId) return {};
  const row = await db.prepare('SELECT created_at FROM citizens WHERE clerk_user_id=?').bind(userId).first<{ created_at: string | number }>();
  if (!row) return {};
  const read = newcomerShieldRead(row.created_at, now);
  return read ? { newcomerShield: read } : {};
}

