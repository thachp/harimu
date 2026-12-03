/** #1577 (docs Economy §12.10 "Newcomer farming", Anti-Cheat §20 "Economy guards"): a young account may spend only so much Spark per rolling day
 *  on fixed-lot listing buys (`buy-listing`, one player_fills row per transfer). Buyer side only; the seller's age never matters.
 *  Flag HARIMU_NEWCOMER_TRANSFER_CAP_ENABLED (GRAY 112, preview "true", production "false"). Off: nothing here is used and created_at is not read.
 *  The cap is one extra AND on the guarded fillListingSql INSERT, so it holds under parallel buys: D1 has a single writer and every Postgres
 *  write transaction takes the shared writer advisory lock before the INSERT … SELECT reads player_fills. No migration.
 *  [ASSUMPTION] tuning (ARC on #1577): young = created_at within 48 real hours (risk scoring's youngAccountSeconds, #879); 200.00 SPK per rolling 24 h. */
import { flagOn } from './flag-pack.mjs';

export const newcomerTransferCap = Object.freeze({ youngSeconds: 48 * 3600, windowSeconds: 24 * 3600, capMinor: 20000 });
export const newcomerCapReason = 'newcomer_daily_cap';
/** Player-facing refusal (proposal: true until Content signs it off). */
export const newcomerCapCopy = Object.freeze({ text: 'New accounts can spend up to 200.00 SPK a day on player listings. Try again later.', proposal: true });
export const newcomerCapFlagOn = (env: unknown) => flagOn(env, 'HARIMU_NEWCOMER_TRANSFER_CAP_ENABLED');

/** created_at is an ISO string (as runDraft and voter tenure compare it): an account is young while created_at > this cutoff. */
export const youngCutoffIso = (nowSeconds: number) => new Date((nowSeconds - newcomerTransferCap.youngSeconds) * 1000).toISOString();
export const windowStart = (nowSeconds: number) => nowSeconds - newcomerTransferCap.windowSeconds;

/** Appended to fillListingSql (aliases b = buyer, l = lot). Binds: youngCutoffIso(now), windowStart(now). Fills strictly after the window start count. */
export const newcomerCapClause = `
    AND (b.created_at <= ? OR COALESCE((SELECT SUM(f.amount_minor) FROM player_fills f WHERE f.buyer_id = b.clerk_user_id AND f.filled_at > ?), 0)
      + l.unit_minor * l.quantity <= ${newcomerTransferCap.capMinor})`;
export const newcomerCapBinds = (nowSeconds: number) => [youngCutoffIso(nowSeconds), windowStart(nowSeconds)] as const;

/** Remaining Spark minor units for a young buyer today, or null when the account is not young (or has no citizen row). */
export const newcomerRemainingSql = `SELECT c.created_at AS created_at,
  COALESCE((SELECT SUM(f.amount_minor) FROM player_fills f WHERE f.buyer_id = c.clerk_user_id AND f.filled_at > ?), 0) AS spent
  FROM citizens c WHERE c.clerk_user_id = ?`;
export function newcomerRemaining(row: { created_at: string | null; spent: number | string } | null, nowSeconds: number): number | null {
  if (!row || row.created_at === null || String(row.created_at) <= youngCutoffIso(nowSeconds)) return null;
  return Math.max(0, newcomerTransferCap.capMinor - Number(row.spent));
}
