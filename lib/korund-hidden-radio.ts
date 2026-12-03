/** #1598: Korund hidden radio (docs §11.5, §18.1). Flag off: no reads of this table, no payload key, no Suspicion from this path. */
import type { GameDatabase } from './database-contract.ts';
import { isMissingRelation } from './db-errors.ts';
import { flagOn } from './flag-pack.mjs';
import { presentKorundWorldSimulation } from './war.ts';

export const HIDDEN_RADIO_FLAG = 'HARIMU_KORUND_HIDDEN_RADIO_ENABLED';
export const hiddenRadioEnabled = (env: object) => flagOn(env, HIDDEN_RADIO_FLAG);

export const hiddenRadioListenSchemas = [
  `CREATE TABLE IF NOT EXISTS korund_radio_listens (
  request_id TEXT PRIMARY KEY,
  clerk_user_id TEXT NOT NULL REFERENCES citizens(clerk_user_id) ON DELETE CASCADE,
  listened_at INTEGER NOT NULL
)`,
  'CREATE INDEX IF NOT EXISTS korund_radio_listens_citizen_time ON korund_radio_listens(clerk_user_id, listened_at)',
];

/** Same real-UTC-day window as the #749 illicit-act daily cap. Tune lasts for the rest of that day. */
export const radioUtcDayStart = (now: number) => Math.floor(now / 86_400) * 86_400;

export async function listRadioListens(db: GameDatabase, userId: string): Promise<number[]> {
  try {
    const rows = await db.prepare('SELECT listened_at FROM korund_radio_listens WHERE clerk_user_id=?').bind(userId).all<{ listened_at: number }>();
    return (rows.results ?? []).map((row) => Number(row.listened_at));
  } catch (error) { if (isMissingRelation(error)) return []; throw error; }
}

export async function radioTunedToday(db: GameDatabase, userId: string, now: number): Promise<boolean> {
  try {
    const row = await db.prepare('SELECT 1 AS ok FROM korund_radio_listens WHERE clerk_user_id=? AND listened_at>=? LIMIT 1').bind(userId, radioUtcDayStart(now)).first<{ ok: number }>();
    return Boolean(row);
  } catch (error) { if (isMissingRelation(error)) return false; throw error; }
}

export async function tuneHiddenRadio(db: GameDatabase, userId: string, requestId: string, now: number) {
  const existing = await db.prepare('SELECT clerk_user_id, listened_at FROM korund_radio_listens WHERE request_id=?').bind(requestId).first<{ clerk_user_id: string; listened_at: number }>();
  if (existing) {
    if (existing.clerk_user_id !== userId) return { status: 409 as const, reason: 'request_reused', error: 'Request already used.' };
    return { status: 200 as const, replayed: true as const };
  }
  await db.prepare('INSERT INTO korund_radio_listens (request_id, clerk_user_id, listened_at) VALUES (?,?,?)').bind(requestId, userId, now).run();
  return { status: 200 as const };
}

/** Flag off or not tuned: same Korund fog as today. Flag on and tuned today: the unfiltered simulation. */
export async function presentWorldForCitizen<T extends Parameters<typeof presentKorundWorldSimulation>[0]>(env: object, db: GameDatabase, userId: string | null | undefined, nationId: string | null | undefined, simulation: T, now: number): Promise<T> {
  if (userId && nationId === 'korund' && hiddenRadioEnabled(env) && await radioTunedToday(db, userId, now)) return simulation;
  return presentKorundWorldSimulation(simulation, nationId);
}
