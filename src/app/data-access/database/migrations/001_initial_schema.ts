import { MESSAGE_CATEGORIES } from '../../../core/models/category.model';
import { BatchStatement } from '../database-driver';
import { MIGRATION_002_BACKUP_MONTHLY } from './002_backup_monthly';
import { MIGRATION_003_DRAFTS_SCHEDULED } from './003_drafts_scheduled';
import { DatabaseMigration } from './migration.types';

const SEED_TIME = 1_766_860_800_000;

const categorySeedStatements: BatchStatement[] = MESSAGE_CATEGORIES.map((cat, index) => ({
  sql: `INSERT OR IGNORE INTO message_categories
    (id, name, color_token, icon_name, notifications_enabled, sort_order, is_system, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
  params: [
    cat.id,
    cat.label,
    cat.colorVar,
    cat.icon,
    cat.id === 'spam' || cat.id === 'promotions' ? 0 : 1,
    index,
    SEED_TIME,
    SEED_TIME,
  ],
}));

export const MIGRATION_001_INITIAL_SCHEMA: DatabaseMigration = {
  version: 1,
  name: 'initial_schema',
  statements: [
    {
      sql: `CREATE TABLE IF NOT EXISTS message_categories (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        color_token TEXT NOT NULL,
        icon_name TEXT NOT NULL,
        notifications_enabled INTEGER NOT NULL DEFAULT 1,
        sort_order INTEGER NOT NULL DEFAULT 0,
        is_system INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )`,
    },
    {
      sql: `CREATE TABLE IF NOT EXISTS contacts (
        id TEXT PRIMARY KEY,
        phone_raw TEXT NOT NULL,
        phone_normalized TEXT NOT NULL UNIQUE,
        display_name TEXT NOT NULL,
        photo_uri TEXT,
        is_business_sender INTEGER NOT NULL DEFAULT 0,
        last_synced_at INTEGER NOT NULL
      )`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_contacts_phone_norm ON contacts(phone_normalized)`,
    },
    {
      sql: `CREATE TABLE IF NOT EXISTS conversations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        system_thread_id INTEGER UNIQUE,
        sender_address TEXT NOT NULL,
        sender_normalized TEXT NOT NULL,
        display_name TEXT,
        contact_id TEXT REFERENCES contacts(id) ON DELETE SET NULL,
        primary_category_id TEXT NOT NULL DEFAULT 'unknown' REFERENCES message_categories(id),
        last_message_id INTEGER,
        last_message_preview TEXT,
        last_message_at INTEGER NOT NULL DEFAULT 0,
        unread_count INTEGER NOT NULL DEFAULT 0,
        message_count INTEGER NOT NULL DEFAULT 0,
        is_pinned INTEGER NOT NULL DEFAULT 0,
        is_archived INTEGER NOT NULL DEFAULT 0,
        is_muted INTEGER NOT NULL DEFAULT 0,
        is_blocked INTEGER NOT NULL DEFAULT 0,
        default_sub_id INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_conv_inbox_order
        ON conversations(is_archived, is_blocked, is_pinned DESC, last_message_at DESC)`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_conv_sender_norm ON conversations(sender_normalized)`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_conv_category
        ON conversations(primary_category_id, last_message_at DESC)`,
    },
    {
      sql: `CREATE TABLE IF NOT EXISTS sms_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        system_sms_id INTEGER UNIQUE,
        conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        dedup_hash TEXT NOT NULL UNIQUE,
        address TEXT NOT NULL,
        address_normalized TEXT NOT NULL,
        body TEXT NOT NULL,
        direction TEXT NOT NULL CHECK (direction IN ('incoming', 'outgoing')),
        status TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'queued', 'sending', 'sent', 'delivered', 'failed')),
        sim_sub_id INTEGER,
        sim_slot_index INTEGER,
        timestamp_ms INTEGER NOT NULL,
        date_sent_ms INTEGER,
        is_read INTEGER NOT NULL DEFAULT 0,
        is_seen INTEGER NOT NULL DEFAULT 0,
        is_deleted_local INTEGER NOT NULL DEFAULT 0,
        category_id TEXT NOT NULL DEFAULT 'unknown' REFERENCES message_categories(id),
        category_source TEXT NOT NULL DEFAULT 'rule' CHECK (category_source IN ('rule', 'user_rule', 'manual', 'default')),
        classification_score REAL NOT NULL DEFAULT 0,
        matched_rule_id TEXT,
        otp_code TEXT,
        otp_expires_at INTEGER,
        has_transaction INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_sms_conv_ts
        ON sms_messages(conversation_id, timestamp_ms DESC)`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_sms_category_ts
        ON sms_messages(category_id, timestamp_ms DESC)`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_sms_unread
        ON sms_messages(is_read, timestamp_ms DESC) WHERE is_read = 0 AND is_deleted_local = 0`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_sms_otp
        ON sms_messages(timestamp_ms DESC) WHERE otp_code IS NOT NULL AND is_deleted_local = 0`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_sms_address_norm
        ON sms_messages(address_normalized, timestamp_ms DESC)`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_sms_timestamp ON sms_messages(timestamp_ms DESC)`,
    },
    {
      sql: `CREATE TABLE IF NOT EXISTS starred_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        message_id INTEGER NOT NULL UNIQUE REFERENCES sms_messages(id) ON DELETE CASCADE,
        dedup_hash TEXT NOT NULL UNIQUE,
        note TEXT,
        starred_at INTEGER NOT NULL
      )`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_starred_ts ON starred_messages(starred_at DESC)`,
    },
    {
      sql: `CREATE TABLE IF NOT EXISTS transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        message_id INTEGER NOT NULL UNIQUE REFERENCES sms_messages(id) ON DELETE CASCADE,
        dedup_hash TEXT NOT NULL UNIQUE,
        tx_type TEXT NOT NULL CHECK (tx_type IN ('debit', 'credit', 'refund', 'bill_due', 'balance_info', 'unknown')),
        amount_minor INTEGER NOT NULL,
        currency TEXT NOT NULL DEFAULT 'INR',
        bank_name TEXT,
        account_last4 TEXT,
        merchant TEXT,
        reference_no TEXT,
        balance_minor INTEGER,
        tx_timestamp_ms INTEGER NOT NULL,
        confidence REAL NOT NULL DEFAULT 0,
        is_ambiguous INTEGER NOT NULL DEFAULT 0,
        is_manual_override INTEGER NOT NULL DEFAULT 0,
        notes TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_tx_ts ON transactions(tx_timestamp_ms DESC)`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_tx_type_ts ON transactions(tx_type, tx_timestamp_ms DESC)`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_tx_bank ON transactions(bank_name, tx_timestamp_ms DESC)`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_tx_merchant ON transactions(merchant)`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_tx_amount ON transactions(amount_minor)`,
    },
    {
      sql: `CREATE TABLE IF NOT EXISTS reminders (
        id TEXT PRIMARY KEY,
        message_id INTEGER REFERENCES sms_messages(id) ON DELETE SET NULL,
        message_dedup_hash TEXT,
        title TEXT NOT NULL,
        description TEXT,
        reminder_type TEXT NOT NULL CHECK (reminder_type IN ('bill', 'travel', 'appointment', 'custom')),
        due_at_ms INTEGER NOT NULL,
        snoozed_until_ms INTEGER,
        recurrence_rule TEXT,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'snoozed', 'completed', 'cancelled')),
        amount_minor INTEGER,
        currency TEXT,
        notification_id INTEGER,
        completed_at_ms INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_reminders_status_due ON reminders(status, due_at_ms ASC)`,
    },
    {
      sql: `CREATE TABLE IF NOT EXISTS blocked_senders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        address_raw TEXT NOT NULL,
        address_normalized TEXT NOT NULL UNIQUE,
        reason TEXT,
        blocked_at INTEGER NOT NULL
      )`,
    },
    {
      sql: `CREATE TABLE IF NOT EXISTS classification_rules (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        match_field TEXT NOT NULL CHECK (match_field IN ('sender', 'body', 'both')),
        match_type TEXT NOT NULL CHECK (match_type IN ('exact', 'contains', 'prefix', 'regex')),
        pattern TEXT NOT NULL,
        target_category_id TEXT NOT NULL REFERENCES message_categories(id),
        priority INTEGER NOT NULL DEFAULT 100,
        is_enabled INTEGER NOT NULL DEFAULT 1,
        is_user_defined INTEGER NOT NULL DEFAULT 1,
        hit_count INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_rules_enabled_priority
        ON classification_rules(is_enabled, priority ASC)`,
    },
    {
      sql: `CREATE TABLE IF NOT EXISTS backup_metadata (
        id TEXT PRIMARY KEY,
        drive_file_id TEXT UNIQUE,
        schema_version INTEGER NOT NULL,
        app_version TEXT NOT NULL,
        backup_type TEXT NOT NULL CHECK (backup_type IN ('manual', 'daily', 'weekly')),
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
      sql: `CREATE INDEX IF NOT EXISTS idx_backup_started ON backup_metadata(started_at DESC)`,
    },
    {
      sql: `CREATE TABLE IF NOT EXISTS user_preferences (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      )`,
    },
    {
      sql: `CREATE TABLE IF NOT EXISTS search_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        query TEXT NOT NULL UNIQUE,
        filter_json TEXT,
        searched_at INTEGER NOT NULL
      )`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_search_hist_ts ON search_history(searched_at DESC)`,
    },
    ...categorySeedStatements,
  ],
  ftsStatements: [
    `CREATE VIRTUAL TABLE IF NOT EXISTS sms_fts USING fts5(
      body,
      address,
      content='sms_messages',
      content_rowid='id',
      tokenize='unicode61 remove_diacritics 2'
    )`,
    `CREATE TRIGGER IF NOT EXISTS sms_messages_ai AFTER INSERT ON sms_messages BEGIN
      INSERT INTO sms_fts(rowid, body, address) VALUES (new.id, new.body, new.address);
    END`,
    `CREATE TRIGGER IF NOT EXISTS sms_messages_ad AFTER DELETE ON sms_messages BEGIN
      INSERT INTO sms_fts(sms_fts, rowid, body, address) VALUES ('delete', old.id, old.body, old.address);
    END`,
    `CREATE TRIGGER IF NOT EXISTS sms_messages_au AFTER UPDATE OF body, address ON sms_messages BEGIN
      INSERT INTO sms_fts(sms_fts, rowid, body, address) VALUES ('delete', old.id, old.body, old.address);
      INSERT INTO sms_fts(rowid, body, address) VALUES (new.id, new.body, new.address);
    END`,
  ],
};

export const ALL_MIGRATIONS: readonly DatabaseMigration[] = [
  MIGRATION_001_INITIAL_SCHEMA,
  MIGRATION_002_BACKUP_MONTHLY,
  MIGRATION_003_DRAFTS_SCHEDULED,
];
