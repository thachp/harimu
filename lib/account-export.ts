/** #1538: a signed-in player's own game records as one JSON download (docs §22.2 Account, §22.3 "Data export combines Clerk's user record with
 *  our records"; this is our half only, the Clerk half is out of scope). Own rows only: every read filters on the caller's id. Peer ids may appear
 *  (a DM's peer_id, a report's target_id) but never a peer display name, a report's target_snapshot, a ballot or voter receipt, or staff-only data.
 *  A missing table reads as an empty section. Flag HARIMU_ACCOUNT_EXPORT_ENABLED (GRAY 109). One export per user per 10 minutes, kept in account_export_log
 *  (migration 0140, #1553) with the in-isolate map as the fallback while that migration is not applied.
 *  Size cap (#1553, QA1 on #1552): every list section holds at most accountExportRowLimit (5000) rows, the newest ones (inventory: the first by item name). Each read asks
 *  for one row more than the cap, so a section that was cut is known and named in the output's `truncated` array (empty when nothing was cut). */
import type { GameDatabase } from './database-contract';
import { isMissingRelation } from './db-errors';
import { flagOn } from './flag-pack.mjs';
import { readTesseraBalance } from './economy';

export const accountExportEnabled = (env: unknown) => flagOn(env, 'HARIMU_ACCOUNT_EXPORT_ENABLED');
export const accountExportVersion = 1;
export const accountExportPath = '/api/account/export';
export const accountExportWindowMs = 10 * 60 * 1000;
export const accountExportWindowSeconds = 600;
/** Rows kept per list section; the reads fetch accountExportRowLimit + 1 to detect a cut. */
export const accountExportRowLimit = 5000;

type Row = Record<string, unknown>;
/** Each query binds the caller's id once. Column lists are explicit so a new column is never exported by accident. */
const cap = accountExportRowLimit + 1;
export const accountExportSql = {
  citizen: 'SELECT nation_id,display_name,nation_changes,created_at,last_active_at FROM citizens WHERE clerk_user_id=?',
  wallet: 'SELECT balance AS wallet_minor FROM citizen_wallet_balances WHERE clerk_user_id=?',
  inventory: `SELECT item,quantity FROM citizen_inventory_balances WHERE clerk_user_id=? AND quantity>0 ORDER BY item LIMIT ${cap}`,
  economyEvents: `SELECT id,kind,item,quantity_delta,wallet_delta,occurred_at FROM citizen_economy_events WHERE clerk_user_id=? ORDER BY occurred_at DESC, id DESC LIMIT ${cap}`,
  tesseraLedger: `SELECT id,delta_minor,reason,occurred_at FROM citizen_tessera_ledger WHERE clerk_user_id=? ORDER BY occurred_at DESC, id DESC LIMIT ${cap}`,
  square: `SELECT id,nation_id,body,posted_at,deleted FROM square_messages WHERE user_id=? ORDER BY posted_at DESC, id DESC LIMIT ${cap}`,
  city: `SELECT id,nation_id,city_id,body,posted_at,deleted FROM city_chat_messages WHERE user_id=? ORDER BY posted_at DESC, id DESC LIMIT ${cap}`,
  global: `SELECT id,nation_id,body,posted_at,deleted FROM global_chat_messages WHERE user_id=? ORDER BY posted_at DESC, id DESC LIMIT ${cap}`,
  dm: `SELECT id,conversation_id,peer_id,body,posted_at,deleted FROM dm_chat_messages WHERE sender_id=? ORDER BY posted_at DESC, id DESC LIMIT ${cap}`,
  reports: `SELECT id,target_kind,target_id,reason_id,note,created_at FROM moderation_reports WHERE reporter_id=? ORDER BY created_at DESC, id DESC LIMIT ${cap}`,
} as const;
type Key = keyof typeof accountExportSql;
export type AccountExportRows = { [K in Key]: Row[] } & { tesseraMinor: number };

const integer = /^-?\d+$/;
const integerColumns = new Set(['nation_changes', 'quantity', 'quantity_delta', 'wallet_delta', 'occurred_at', 'delta_minor', 'posted_at', 'deleted', 'wallet_minor']);
/** Postgres may return BIGINT columns as strings; one shape on both backends. */
const clean = (row: Row): Row => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, (integerColumns.has(k) || k === 'created_at') && typeof v === 'string' && integer.test(v) ? Number(v) : v]));
const timeOf = (row: Row) => Number(row.occurred_at ?? row.posted_at ?? row.created_at ?? 0);
const byTimeThenId = (a: Row, b: Row) => timeOf(a) - timeOf(b) || (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0);
const sortAsc = (rows: Row[]) => rows.map(clean).sort(byTimeThenId);
/** The newest `accountExportRowLimit` rows, oldest first, and whether anything older was dropped. */
const capList = (rows: Row[]) => { const all = sortAsc(rows); return { rows: all.slice(-accountExportRowLimit), cut: all.length > accountExportRowLimit }; };
const sectionNames = { inventory: 'balances.inventory', economyEvents: 'economyEvents', tesseraLedger: 'tesseraLedger', square: 'messages.square', city: 'messages.city', global: 'messages.global', dm: 'messages.dm', reports: 'reports' } as const;

/** Pure and deterministic: the same rows and time give the same object. */
export function buildAccountExport(rows: AccountExportRows, exportedAtMs: number) {
  const citizen = rows.citizen[0] ? clean(rows.citizen[0]) : null;
  const wallet = rows.wallet[0] ? clean(rows.wallet[0]).wallet_minor : null;
  const truncated: string[] = [];
  const take = (key: keyof typeof sectionNames) => { const { rows: kept, cut } = capList(rows[key]); if (cut) truncated.push(sectionNames[key]); return kept; };
  const allInventory = rows.inventory.map(clean).sort((a, b) => (String(a.item) < String(b.item) ? -1 : String(a.item) > String(b.item) ? 1 : 0));
  const inventory = allInventory.slice(0, accountExportRowLimit);
  if (allInventory.length > accountExportRowLimit) truncated.push(sectionNames.inventory);
  const sections = {
    citizen,
    balances: { walletMinor: wallet == null ? null : Number(wallet), tesseraMinor: rows.tesseraMinor, inventory },
    economyEvents: take('economyEvents'),
    tesseraLedger: take('tesseraLedger'),
    messages: { square: take('square'), city: take('city'), global: take('global'), dm: take('dm') },
    reports: take('reports'),
  };
  return { version: accountExportVersion, exportedAt: new Date(exportedAtMs).toISOString(), rowLimit: accountExportRowLimit, truncated, sections };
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

/** In-isolate fallback, used only while migration 0140 (account_export_log) is not applied. Best effort across isolates. */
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

/** #1553: the durable limit. One row per user in account_export_log (migration 0140; unix seconds, identical SQL on SQLite and Postgres). */
export const accountExportLogSchema = 'CREATE TABLE IF NOT EXISTS account_export_log (clerk_user_id TEXT PRIMARY KEY, last_export_at INTEGER NOT NULL)';
/** One conditional upsert is the claim: a row lock on Postgres and a single writer on D1, so parallel requests cannot both pass. changes=1 means claimed, 0 means inside the window. */
export const accountExportClaimSql = 'INSERT INTO account_export_log (clerk_user_id,last_export_at) VALUES (?,?) ON CONFLICT(clerk_user_id) DO UPDATE SET last_export_at=excluded.last_export_at WHERE account_export_log.last_export_at<=?';
const accountExportClaimedSql = 'SELECT last_export_at FROM account_export_log WHERE clerk_user_id=?';
const accountExportGiveBackSql = 'UPDATE account_export_log SET last_export_at=? WHERE clerk_user_id=? AND last_export_at=?';

/** Probed before the claim, never inside a batch: a failing statement aborts a Postgres transaction. Only a missing relation reads as "not migrated yet"; any other error surfaces. */
export async function accountExportLogReady(db: GameDatabase): Promise<boolean> {
  try { await db.prepare('SELECT 1 AS ok FROM account_export_log LIMIT 1').first(); return true; } catch (error) { if (isMissingRelation(error)) return false; throw error; }
}

export type AccountExportClaim = { wait: number; durable: boolean; at: number };
/** `wait` 0 means this request holds the slot; otherwise the whole seconds until the player may export again. With the table missing the in-isolate limiter decides instead. */
export async function claimAccountExport(db: GameDatabase, userId: string, nowMs: number): Promise<AccountExportClaim> {
  const at = Math.floor(nowMs / 1000);
  if (!await accountExportLogReady(db)) return { wait: takeAccountExportSlot(userId, nowMs), durable: false, at };
  const saved = await db.prepare(accountExportClaimSql).bind(userId, at, at - accountExportWindowSeconds).run();
  if (saved.meta.changes) return { wait: 0, durable: true, at };
  const row = await db.prepare(accountExportClaimedSql).bind(userId).first<{ last_export_at: unknown }>();
  const last = Number(row?.last_export_at ?? at);
  return { wait: Math.min(accountExportWindowSeconds, Math.max(1, last + accountExportWindowSeconds - at)), durable: true, at };
}
/** A failed read gives the slot back (the row only moves if it still holds this request's own time, so a later claim is never undone). */
export async function releaseAccountExport(db: GameDatabase, userId: string, claim: AccountExportClaim): Promise<void> {
  if (!claim.durable) { releaseAccountExportSlot(userId); return; }
  await db.prepare(accountExportGiveBackSql).bind(claim.at - accountExportWindowSeconds, userId, claim.at).run();
}
