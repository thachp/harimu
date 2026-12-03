-- Issue #1598: per-citizen hidden-radio listen log for the shared #749 daily Suspicion cap (docs §11.5, §18.1).
-- gray_trades is a real market ledger and cannot store listens; citizen_economy_events and world_events also do not fit.
-- Additive only. Rides HARIMU_KORUND_HIDDEN_RADIO_ENABLED (off in production).
CREATE TABLE IF NOT EXISTS korund_radio_listens (
  request_id TEXT PRIMARY KEY,
  clerk_user_id TEXT NOT NULL REFERENCES citizens(clerk_user_id) ON DELETE CASCADE,
  listened_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS korund_radio_listens_citizen_time ON korund_radio_listens(clerk_user_id, listened_at);
