import { DatabaseMigration } from './migration.types';

/**
 * Migration v2: Allow 'monthly' in backup_metadata.backup_type CHECK constraint.
 * Rebuilds backup_metadata safely while preserving all existing backup history rows.
 */
export const MIGRATION_002_BACKUP_MONTHLY: DatabaseMigration = {
  version: 2,
  name: 'allow_monthly_backup_type',
  statements: [
    {
      sql: `CREATE TABLE backup_metadata_new (
        id TEXT PRIMARY KEY,
        drive_file_id TEXT UNIQUE,
        schema_version INTEGER NOT NULL,
        app_version TEXT NOT NULL,
        backup_type TEXT NOT NULL CHECK (backup_type IN ('manual', 'daily', 'weekly', 'monthly')),
        status TEXT NOT NULL CHECK (status IN ('in_progress', 'success', 'failed')),
        size_bytes INTEGER NOT NULL DEFAULT 0,
        message_count INTEGER NOT NULL DEFAULT 0,
        sha256_ciphertext TEXT,
        encryption_alg TEXT NOT NULL DEFAULT 'AES-256-GCM',
        key_id TEXT NOT NULL,
        error_message TEXT,
        started_at INTEGER NOT NULL,
        completed_at INTEGER
      )`,
    },
    {
      sql: `INSERT INTO backup_metadata_new (
        id, drive_file_id, schema_version, app_version, backup_type, status,
        size_bytes, message_count, sha256_ciphertext, encryption_alg, key_id,
        error_message, started_at, completed_at
      )
      SELECT
        id, drive_file_id, schema_version, app_version, backup_type, status,
        size_bytes, message_count, sha256_ciphertext, encryption_alg, key_id,
        error_message, started_at, completed_at
      FROM backup_metadata`,
    },
    {
      sql: `DROP TABLE backup_metadata`,
    },
    {
      sql: `ALTER TABLE backup_metadata_new RENAME TO backup_metadata`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_backup_started ON backup_metadata(started_at DESC)`,
    },
  ],
};
