import { DatabaseMigration } from './migration.types';

/**
 * Migration v3:
 * - Adds draft_text column to conversations for persistent per-chat SMS drafts.
 * - Creates scheduled_sms table for WorkManager-backed scheduled outgoing messages.
 */
export const MIGRATION_003_DRAFTS_SCHEDULED: DatabaseMigration = {
  version: 3,
  name: 'drafts_and_scheduled_sms',
  statements: [
    {
      sql: `ALTER TABLE conversations ADD COLUMN draft_text TEXT`,
    },
    {
      sql: `CREATE TABLE IF NOT EXISTS scheduled_sms (
        id TEXT PRIMARY KEY,
        conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        address TEXT NOT NULL,
        body TEXT NOT NULL,
        subscription_id INTEGER,
        scheduled_at_ms INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'cancelled', 'failed')),
        error_message TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_scheduled_status_time
        ON scheduled_sms(status, scheduled_at_ms ASC)`,
    },
  ],
};
