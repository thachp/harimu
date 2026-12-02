/** #1538: a signed-in player's own game records as one JSON download (docs §22.2 Account, §22.3 "Data export combines Clerk's user record with
 *  our records"; this is our half only, the Clerk half is out of scope). Own rows only: every read filters on the caller's id. Peer ids may appear
 *  (a DM's peer_id, a report's target_id) but never a peer display name, a report's target_snapshot, a ballot or voter receipt, or staff-only data.
 *  A missing table reads as an empty section. Flag HARIMU_ACCOUNT_EXPORT_ENABLED (GRAY 109); no migration. */
import type { GameDatabase } from './database-contract';
import { isMissingRelation } from './db-errors';
import { flagOn } from './flag-pack.mjs';
import { readTesseraBalance } from './economy';

export const accountExportEnabled = (env: unknown) => flagOn(env, 'HARIMU_ACCOUNT_EXPORT_ENABLED');
export const accountExportVersion = 1;
export const accountExportPath = '/api/account/export';
export const accountExportWindowMs = 10 * 60 * 1000;

type Row = Record<string, unknown>;
/** Each query binds the caller's id once. Column lists are explicit so a new column is never exported by accident. */
export const accountExportSql = {
  citizen: 'SELECT nation_id,display_name,nation_changes,created_at,last_active_at FROM citizens WHERE clerk_user_id=?',
  wallet: 'SELECT balance AS wallet_minor FROM citizen_wallet_balances WHERE clerk_user_id=?',
  inventory: 'SELECT item,quantity FROM citizen_inventory_balances WHERE clerk_user_id=? AND quantity>0',
  economyEvents: 'SELECT id,kind,item,quantity_delta,wallet_delta,occurred_at FROM citizen_economy_events WHERE clerk_user_id=?',
  tesseraLedger: 'SELECT id,delta_minor,reason,occurred_at FROM citizen_tessera_ledger WHERE clerk_user_id=?',
  square: 'SELECT id,nation_id,body,posted_at,deleted FROM square_messages WHERE user_id=?',
  city: 'SELECT id,nation_id,city_id,body,posted_at,deleted FROM city_chat_messages WHERE user_id=?',
  global: 'SELECT id,nation_id,body,posted_at,deleted FROM global_chat_messages WHERE user_id=?',
  dm: 'SELECT id,conversation_id,peer_id,body,posted_at,deleted FROM dm_chat_messages WHERE sender_id=?',
  reports: 'SELECT id,target_kind,target_id,reason_id,note,created_at FROM moderation_reports WHERE reporter_id=?',
} as const;
type Key = keyof typeof accountExportSql;
export type AccountExportRows = { [K in Key]: Row[] } & { tesseraMinor: number };

const integer = /^-?\d+$/;
const integerColumns = new Set(['nation_changes', 'quantity', 'quantity_delta', 'wallet_delta', 'occurred_at', 'delta_minor', 'posted_at', 'deleted', 'wallet_minor']);
/** Postgres may return BIGINT columns as strings; one shape on both backends. */
const clean = (row: Row): Row => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, (integerColumns.has(k) || k === 'created_at') && typeof v === 'string' && integer.test(v) ? Number(v) : v]));
const timeOf = (row: Row) => Number(row.occurred_at ?? row.posted_at ?? row.created_at ?? 0);
const byTimeThenId = (a: Row, b: Row) => timeOf(a) - timeOf(b) || (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0);
const list = (rows: Row[]) => rows.map(clean).sort(byTimeThenId);

/** Pure and deterministic: the same rows and time give the same object. */
export function buildAccountExport(rows: AccountExportRows, exportedAtMs: number) {
  const citizen = rows.citizen[0] ? clean(rows.citizen[0]) : null;
  const wallet = rows.wallet[0] ? clean(rows.wallet[0]).wallet_minor : null;
  const inventory = rows.inventory.map(clean).sort((a, b) => (String(a.item) < String(b.item) ? -1 : String(a.item) > String(b.item) ? 1 : 0));
  return {
    version: accountExportVersion,
    exportedAt: new Date(exportedAtMs).toISOString(),
    sections: {
      citizen,
      balances: { walletMinor: wallet == null ? null : Number(wallet), tesseraMinor: rows.tesseraMinor, inventory },
      economyEvents: list(rows.economyEvents),
      tesseraLedger: list(rows.tesseraLedger),
      messages: { square: list(rows.square), city: list(rows.city), global: list(rows.global), dm: list(rows.dm) },
      reports: list(rows.reports),
    },
  };
}

async function readRows(db: GameDatabase, sql: string, userId: string): Promise<Row[]> {
  try { return (await db.prepare(sql).bind(userId).all<Row>()).results ?? []; }
  catch (error) { if (isMissingRelation(error)) return []; throw error; }
}

export async function readAccountExport(db: GameDatabase, userId: string, nowMs: number) {
  const rows = {} as AccountExportRows;
  for (const key of Object.keys(accountExportSql) as Key[]) rows[key] = await readRows(db, accountExportSql[key], userId);
  rows.tesseraMinor = rows.citizen.length ? await readTesseraBalance(db, userId) : 0;
  return buildAccountExport(rows, nowMs);
}

export const accountExportFilename = (nowMs: number) => `harimu-export-${new Date(nowMs).toISOString().slice(0, 10)}.json`;

/** One export per user per 10 minutes. Kept in this Worker isolate's memory (no table), so it is best effort across isolates. */
const lastExportAt = new Map<string, number>();
/** 0 when the slot is taken now, otherwise the seconds to wait. */
export function takeAccountExportSlot(userId: string, nowMs: number): number {
  const last = lastExportAt.get(userId);
  if (last !== undefined && nowMs - last < accountExportWindowMs) return Math.ceil((last + accountExportWindowMs - nowMs) / 1000);
  if (lastExportAt.size >= 10000) for (const [id, at] of lastExportAt) if (nowMs - at >= accountExportWindowMs) lastExportAt.delete(id);
  lastExportAt.set(userId, nowMs);
  return 0;
}
/** A failed read gives the slot back, so an error does not lock the player out for 10 minutes. */
export const releaseAccountExportSlot = (userId: string) => { lastExportAt.delete(userId); };
