-- Issue #1553: durable per-user rate limit for GET /api/account/export (one export per 10 minutes). Rides HARIMU_ACCOUNT_EXPORT_ENABLED (off in production). Additive only.
CREATE TABLE IF NOT EXISTS account_export_log (clerk_user_id TEXT PRIMARY KEY, last_export_at INTEGER NOT NULL);
