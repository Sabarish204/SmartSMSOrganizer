# SmartSMS Organizer — Database Architecture

## 1. Engine & Persistence Strategy

- **Engine:** SQLite via `@capacitor-community/sqlite` (v8.x line, pinned to Capacitor 8 compatibility).
- **Web Fallback (Dev / Playwright):** `jeep-sqlite` / in-memory SQLite adapter behind the same `DatabaseDriver` interface so unit and browser tests run without an Android device.
- **Database Name:** `smartsms_organizer.db` (single local database, versioned via `schema_migrations`).
- **PRAGMAs applied on open:**
  - `PRAGMA foreign_keys = ON;`
  - `PRAGMA journal_mode = WAL;` (concurrent reads while ingesting incoming SMS / running backup)
  - `PRAGMA synchronous = NORMAL;` (safe with WAL, fast batch inserts on UFS 4.1)
  - `PRAGMA temp_store = MEMORY;`
  - `PRAGMA cache_size = -16000;` (~16 MB page cache)
- **Memory rule:** Never load the full `sms_messages` table into memory. All list views use keyset/LIMIT-OFFSET pagination (default page size: `50` conversations, `40` messages per conversation page).

---

## 2. Layer Separation

```text
Feature Components / Facades (Angular Signals + RxJS)
        │
        ▼
Domain Models (pure TypeScript interfaces, no SQL types)
        │
        ▼
Repositories (src/app/data-access/repositories/)
  - Orchestrate transactions, duplicate detection, domain <-> row mappers
        │
        ▼
DAOs (src/app/data-access/dao/)
  - Parameterized SQL queries only, zero business logic
        │
        ▼
DatabaseService (src/app/data-access/database/)
  - Connection lifecycle, WAL PRAGMAs, migration runner, transaction helper
```

All SQL values MUST use `?` bound parameters — string interpolation of SMS body, sender, or search text into SQL is prohibited.

---

## 3. Entity-Relationship Overview

```mermaid
erDiagram
    message_categories ||--o{ sms_messages : categorizes
    message_categories ||--o{ classification_rules : assigns
    conversations ||--o{ sms_messages : contains
    contacts ||--o{ conversations : resolves
    sms_messages ||--o| starred_messages : starred
    sms_messages ||--o| transactions : parsed_from
    sms_messages ||--o{ reminders : linked_to
    blocked_senders ||--o| conversations : blocks
```

---

## 4. Complete Schema (Migration v1)

> All timestamps are **Unix epoch milliseconds (`INTEGER`)** in UTC. Booleans are `INTEGER` (`0`/`1`). Monetary amounts are stored in **minor units or REAL paired with explicit currency code (`INR` default)** — we store `amount_minor INTEGER` (e.g., paise for INR, cents for USD) to avoid IEEE-754 floating-point drift in financial totals, alongside `currency TEXT`.

### 4.1 `schema_migrations`
Tracks applied SQL migrations deterministically.

```sql
CREATE TABLE IF NOT EXISTS schema_migrations (
  version     INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  checksum    TEXT NOT NULL,
  applied_at  INTEGER NOT NULL
);
```

### 4.2 `message_categories`
Seeded with the 12 core categories; supports user-defined notification settings and colors.

```sql
CREATE TABLE IF NOT EXISTS message_categories (
  id                   TEXT PRIMARY KEY,          -- 'all', 'personal', 'banking', 'transactions', 'otp', 'bills', 'promotions', 'offers', 'travel', 'business', 'spam', 'unknown'
  name                 TEXT NOT NULL UNIQUE,
  color_token          TEXT NOT NULL,             -- CSS variable name e.g. '--cat-transactions'
  icon_name            TEXT NOT NULL,             -- Lucide icon identifier
  notifications_enabled INTEGER NOT NULL DEFAULT 1,
  sort_order           INTEGER NOT NULL DEFAULT 0,
  is_system            INTEGER NOT NULL DEFAULT 1,
  created_at           INTEGER NOT NULL,
  updated_at           INTEGER NOT NULL
);
```

### 4.3 `contacts`
Local cache resolved from Android Contacts Provider (only when `READ_CONTACTS` is granted) or sender labels.

```sql
CREATE TABLE IF NOT EXISTS contacts (
  id                  TEXT PRIMARY KEY,
  phone_raw           TEXT NOT NULL,
  phone_normalized    TEXT NOT NULL UNIQUE,       -- E.164 or stripped digits
  display_name        TEXT NOT NULL,
  photo_uri           TEXT,
  is_business_sender  INTEGER NOT NULL DEFAULT 0,
  last_synced_at      INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_contacts_phone_norm ON contacts(phone_normalized);
```

### 4.4 `conversations`
Materialized thread metadata for fast inbox scrolling with 10,000+ SMS records.

```sql
CREATE TABLE IF NOT EXISTS conversations (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  system_thread_id      INTEGER UNIQUE,           -- Android Telephony.Threads._ID
  sender_address        TEXT NOT NULL,            -- Original address/alphanumeric sender ID
  sender_normalized     TEXT NOT NULL,            -- Normalized phone or uppercased header
  display_name          TEXT,
  contact_id            TEXT REFERENCES contacts(id) ON DELETE SET NULL,
  primary_category_id   TEXT NOT NULL DEFAULT 'unknown' REFERENCES message_categories(id),
  last_message_id       INTEGER,
  last_message_preview  TEXT,                     -- Truncated to 160 chars, masked if OTP policy set
  last_message_at       INTEGER NOT NULL DEFAULT 0,
  unread_count          INTEGER NOT NULL DEFAULT 0,
  message_count         INTEGER NOT NULL DEFAULT 0,
  is_pinned             INTEGER NOT NULL DEFAULT 0,
  is_archived           INTEGER NOT NULL DEFAULT 0,
  is_muted              INTEGER NOT NULL DEFAULT 0,
  is_blocked            INTEGER NOT NULL DEFAULT 0,
  default_sub_id        INTEGER,                  -- Last SIM subscription ID used
  created_at            INTEGER NOT NULL,
  updated_at            INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_conv_inbox_order
  ON conversations(is_archived, is_blocked, is_pinned DESC, last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_conv_sender_norm
  ON conversations(sender_normalized);
CREATE INDEX IF NOT EXISTS idx_conv_category
  ON conversations(primary_category_id, last_message_at DESC);
```

### 4.5 `sms_messages`
Core SMS record linked to Android system `_id` and deduplicated by `dedup_hash`.

```sql
CREATE TABLE IF NOT EXISTS sms_messages (
  id                      INTEGER PRIMARY KEY AUTOINCREMENT,
  system_sms_id           INTEGER UNIQUE,         -- Android Telephony.Sms._ID (NULL for synthetic/web)
  conversation_id         INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  dedup_hash              TEXT NOT NULL UNIQUE,   -- SHA-256(normalized_address | direction | timestamp_sec | body)
  address                 TEXT NOT NULL,
  address_normalized      TEXT NOT NULL,
  body                    TEXT NOT NULL,
  direction               TEXT NOT NULL CHECK (direction IN ('incoming', 'outgoing')),
  status                  TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'queued', 'sending', 'sent', 'delivered', 'failed')),
  sim_sub_id              INTEGER,                -- Subscription ID (dual SIM)
  sim_slot_index          INTEGER,                -- 0 or 1 when known
  timestamp_ms            INTEGER NOT NULL,
  date_sent_ms            INTEGER,
  is_read                 INTEGER NOT NULL DEFAULT 0,
  is_seen                 INTEGER NOT NULL DEFAULT 0,
  is_deleted_local        INTEGER NOT NULL DEFAULT 0,
  category_id             TEXT NOT NULL DEFAULT 'unknown' REFERENCES message_categories(id),
  category_source         TEXT NOT NULL DEFAULT 'rule' CHECK (category_source IN ('rule', 'user_rule', 'manual', 'default')),
  classification_score    REAL NOT NULL DEFAULT 0,
  matched_rule_id         TEXT,
  otp_code                TEXT,                   -- Stored locally only; NEVER logged or transmitted
  otp_expires_at          INTEGER,                -- Optional hint if present in text
  has_transaction         INTEGER NOT NULL DEFAULT 0,
  created_at              INTEGER NOT NULL,
  updated_at              INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sms_conv_ts
  ON sms_messages(conversation_id, timestamp_ms DESC);
CREATE INDEX IF NOT EXISTS idx_sms_category_ts
  ON sms_messages(category_id, timestamp_ms DESC);
CREATE INDEX IF NOT EXISTS idx_sms_unread
  ON sms_messages(is_read, timestamp_ms DESC) WHERE is_read = 0 AND is_deleted_local = 0;
CREATE INDEX IF NOT EXISTS idx_sms_otp
  ON sms_messages(timestamp_ms DESC) WHERE otp_code IS NOT NULL AND is_deleted_local = 0;
CREATE INDEX IF NOT EXISTS idx_sms_address_norm
  ON sms_messages(address_normalized, timestamp_ms DESC);
CREATE INDEX IF NOT EXISTS idx_sms_timestamp
  ON sms_messages(timestamp_ms DESC);
```

### 4.6 `starred_messages`
Dedicated table for quick starred queries and clean backup/restore merging.

```sql
CREATE TABLE IF NOT EXISTS starred_messages (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  message_id  INTEGER NOT NULL UNIQUE REFERENCES sms_messages(id) ON DELETE CASCADE,
  dedup_hash  TEXT NOT NULL UNIQUE,               -- Enables restore matching even if row IDs shift
  note        TEXT,
  starred_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_starred_ts ON starred_messages(starred_at DESC);
```

### 4.7 `transactions`
Parsed financial SMS metadata. Always flags `is_manual_override` and `confidence` because regex extraction is NOT bank-verified.

```sql
CREATE TABLE IF NOT EXISTS transactions (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  message_id          INTEGER NOT NULL UNIQUE REFERENCES sms_messages(id) ON DELETE CASCADE,
  dedup_hash          TEXT NOT NULL UNIQUE,
  tx_type             TEXT NOT NULL CHECK (tx_type IN ('debit', 'credit', 'refund', 'bill_due', 'balance_info', 'unknown')),
  amount_minor        INTEGER NOT NULL,           -- Integer minor units (e.g. 125050 = 1250.50)
  currency            TEXT NOT NULL DEFAULT 'INR',
  bank_name           TEXT,
  account_last4       TEXT,
  merchant            TEXT,
  reference_no        TEXT,                       -- UTR / UPI Ref / Txn ID when present
  balance_minor       INTEGER,                    -- Available balance after txn when present
  tx_timestamp_ms     INTEGER NOT NULL,
  confidence          REAL NOT NULL DEFAULT 0,    -- 0.0 - 1.0 heuristic score
  is_ambiguous        INTEGER NOT NULL DEFAULT 0,
  is_manual_override  INTEGER NOT NULL DEFAULT 0,
  notes               TEXT,
  created_at          INTEGER NOT NULL,
  updated_at          INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tx_ts ON transactions(tx_timestamp_ms DESC);
CREATE INDEX IF NOT EXISTS idx_tx_type_ts ON transactions(tx_type, tx_timestamp_ms DESC);
CREATE INDEX IF NOT EXISTS idx_tx_bank ON transactions(bank_name, tx_timestamp_ms DESC);
CREATE INDEX IF NOT EXISTS idx_tx_merchant ON transactions(merchant);
CREATE INDEX IF NOT EXISTS idx_tx_amount ON transactions(amount_minor);
```

### 4.8 `reminders`

```sql
CREATE TABLE IF NOT EXISTS reminders (
  id                  TEXT PRIMARY KEY,           -- UUID v4
  message_id          INTEGER REFERENCES sms_messages(id) ON DELETE SET NULL,
  message_dedup_hash  TEXT,
  title               TEXT NOT NULL,
  description         TEXT,
  reminder_type       TEXT NOT NULL CHECK (reminder_type IN ('bill', 'travel', 'appointment', 'custom')),
  due_at_ms           INTEGER NOT NULL,
  snoozed_until_ms    INTEGER,
  recurrence_rule     TEXT,                       -- NULL | 'daily' | 'weekly' | 'monthly' | 'yearly'
  status              TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'snoozed', 'completed', 'cancelled')),
  amount_minor        INTEGER,
  currency            TEXT,
  notification_id     INTEGER,                    -- Android Notification / WorkManager ID
  completed_at_ms     INTEGER,
  created_at          INTEGER NOT NULL,
  updated_at          INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_reminders_status_due
  ON reminders(status, due_at_ms ASC);
```

### 4.9 `blocked_senders`

```sql
CREATE TABLE IF NOT EXISTS blocked_senders (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  address_raw         TEXT NOT NULL,
  address_normalized  TEXT NOT NULL UNIQUE,
  reason              TEXT,
  blocked_at          INTEGER NOT NULL
);
```

### 4.10 `classification_rules`
User-defined and learned override rules (higher priority than built-in heuristics).

```sql
CREATE TABLE IF NOT EXISTS classification_rules (
  id                  TEXT PRIMARY KEY,           -- UUID v4
  name                TEXT NOT NULL,
  match_field         TEXT NOT NULL CHECK (match_field IN ('sender', 'body', 'both')),
  match_type          TEXT NOT NULL CHECK (match_type IN ('exact', 'contains', 'prefix', 'regex')),
  pattern             TEXT NOT NULL,
  target_category_id  TEXT NOT NULL REFERENCES message_categories(id),
  priority            INTEGER NOT NULL DEFAULT 100, -- Lower number runs first
  is_enabled          INTEGER NOT NULL DEFAULT 1,
  is_user_defined     INTEGER NOT NULL DEFAULT 1,
  hit_count           INTEGER NOT NULL DEFAULT 0,
  created_at          INTEGER NOT NULL,
  updated_at          INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rules_enabled_priority
  ON classification_rules(is_enabled, priority ASC);
```

### 4.11 `backup_metadata`

```sql
CREATE TABLE IF NOT EXISTS backup_metadata (
  id                TEXT PRIMARY KEY,             -- Local UUID
  drive_file_id     TEXT UNIQUE,                  -- Google Drive appDataFolder file ID
  schema_version    INTEGER NOT NULL,
  app_version       TEXT NOT NULL,
  backup_type       TEXT NOT NULL CHECK (backup_type IN ('manual', 'daily', 'weekly')),
  status            TEXT NOT NULL CHECK (status IN ('in_progress', 'success', 'failed')),
  size_bytes        INTEGER NOT NULL DEFAULT 0,
  message_count     INTEGER NOT NULL DEFAULT 0,
  sha256_ciphertext TEXT,
  encryption_alg    TEXT NOT NULL DEFAULT 'AES-256-GCM',
  key_id            TEXT NOT NULL,                -- Key fingerprint (NOT the key!)
  error_message     TEXT,                         -- Sanitized error only
  started_at        INTEGER NOT NULL,
  completed_at      INTEGER
);
CREATE INDEX IF NOT EXISTS idx_backup_started ON backup_metadata(started_at DESC);
```

### 4.12 `user_preferences`

```sql
CREATE TABLE IF NOT EXISTS user_preferences (
  key         TEXT PRIMARY KEY,
  value_json  TEXT NOT NULL,
  updated_at  INTEGER NOT NULL
);
```

### 4.13 `search_history`

```sql
CREATE TABLE IF NOT EXISTS search_history (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  query       TEXT NOT NULL UNIQUE,
  filter_json TEXT,
  searched_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_search_hist_ts ON search_history(searched_at DESC);
```

---

## 5. Full-Text Search (FTS5) Strategy

To keep global search fast (< 50 ms on 10,000–50,000 messages) without loading records into JS:

```sql
CREATE VIRTUAL TABLE IF NOT EXISTS sms_fts USING fts5(
  body,
  address,
  content='sms_messages',
  content_rowid='id',
  tokenize='unicode61 remove_diacritics 2'
);
```

Kept synchronized via SQLite triggers (`AFTER INSERT`, `AFTER UPDATE`, `AFTER DELETE`) on `sms_messages`. On environments where SQLite is compiled without FTS5 (fallback detection at runtime), the DAO automatically degrades to indexed `LIKE` queries with ESCAPED wildcards (`%`, `_`).

---

## 6. Duplicate Detection Algorithm

Every message receives a deterministic `dedup_hash`:

```ts
dedupHash = sha256(
  `${normalizeAddress(address)}|${direction}|${Math.floor(timestampMs / 1000)}|${body.trim().replace(/\s+/g, ' ')}`
);
```

- **Why second-level precision?** Android SMS Provider and carrier timestamps sometimes differ by milliseconds during sync or restore.
- **Restore safety:** All backup entities (`starred_messages`, `transactions`, `reminders`) reference `dedup_hash` alongside optional row IDs so restoring onto a fresh device re-links metadata cleanly even if autoincrement `id` values change.
- **Conflict policy:** `INSERT OR IGNORE` on `sms_messages.dedup_hash` protects existing records from silent overwrites.

---

## 7. Migration Strategy

1. Each migration is a versioned TypeScript module in `src/app/data-access/database/migrations/` exporting `{ version, name, statements }`.
2. On startup, `DatabaseService` runs inside a single transaction per unapplied migration:
   - Executes all DDL/DML statements.
   - Inserts into `schema_migrations` with SHA-256 checksum of statements.
   - On failure, rolls back the transaction and surfaces a recoverable error state (never wipes user data).
3. Migrations are append-only; never edit a shipped migration version.

---

## 8. Synthetic Scale Benchmark Target

- Seed **10,000+ synthetic SMS records** across 250+ senders (personal, banking, UPI, OTP, bills, promotions, offers, travel, business, spam, unknown).
- Acceptance targets on OnePlus 15R:
  - Initial inbox page (50 threads): **< 80 ms**
  - Conversation load (40 messages): **< 50 ms**
  - FTS5 global search: **< 60 ms**
  - Batch insert of 1,000 synthetic SMS in one transaction: **< 1,500 ms**
