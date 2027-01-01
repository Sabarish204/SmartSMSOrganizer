export type SqlValue = string | number | null;
export type SqlRow = Record<string, SqlValue>;

export interface PageQuery {
  limit: number;
  offset: number;
}

export interface PageResult<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
}

export interface SchemaMigrationRow {
  version: number;
  name: string;
  checksum: string;
  applied_at: number;
}

export interface MessageCategoryRow {
  id: string;
  name: string;
  color_token: string;
  icon_name: string;
  notifications_enabled: number;
  sort_order: number;
  is_system: number;
  created_at: number;
  updated_at: number;
}

export interface ContactRow {
  id: string;
  phone_raw: string;
  phone_normalized: string;
  display_name: string;
  photo_uri: string | null;
  is_business_sender: number;
  last_synced_at: number;
}

export interface ConversationRow {
  id: number;
  system_thread_id: number | null;
  sender_address: string;
  sender_normalized: string;
  display_name: string | null;
  contact_id: string | null;
  primary_category_id: string;
  last_message_id: number | null;
  last_message_preview: string | null;
  last_message_at: number;
  unread_count: number;
  message_count: number;
  is_pinned: number;
  is_archived: number;
  is_muted: number;
  is_blocked: number;
  default_sub_id: number | null;
  draft_text?: string | null;
  created_at: number;
  updated_at: number;
}

export interface ScheduledSmsRow {
  id: string;
  conversation_id: number;
  address: string;
  body: string;
  subscription_id: number | null;
  scheduled_at_ms: number;
  status: 'pending' | 'sent' | 'cancelled' | 'failed';
  error_message: string | null;
  created_at: number;
  updated_at: number;
}

export type SmsDirectionDb = 'incoming' | 'outgoing';
export type SmsStatusDb = 'received' | 'queued' | 'sending' | 'sent' | 'delivered' | 'failed';
export type CategorySourceDb = 'rule' | 'user_rule' | 'manual' | 'default';

export interface SmsMessageRow {
  id: number;
  system_sms_id: number | null;
  conversation_id: number;
  dedup_hash: string;
  address: string;
  address_normalized: string;
  body: string;
  direction: SmsDirectionDb;
  status: SmsStatusDb;
  sim_sub_id: number | null;
  sim_slot_index: number | null;
  timestamp_ms: number;
  date_sent_ms: number | null;
  is_read: number;
  is_seen: number;
  is_deleted_local: number;
  category_id: string;
  category_source: CategorySourceDb;
  classification_score: number;
  matched_rule_id: string | null;
  otp_code: string | null;
  otp_expires_at: number | null;
  has_transaction: number;
  created_at: number;
  updated_at: number;
}

export interface StarredMessageRow {
  id: number;
  message_id: number;
  dedup_hash: string;
  note: string | null;
  starred_at: number;
}

export type TxTypeDb = 'debit' | 'credit' | 'refund' | 'bill_due' | 'balance_info' | 'unknown';

export interface TransactionRow {
  id: number;
  message_id: number;
  dedup_hash: string;
  tx_type: TxTypeDb;
  amount_minor: number;
  currency: string;
  bank_name: string | null;
  account_last4: string | null;
  merchant: string | null;
  reference_no: string | null;
  balance_minor: number | null;
  tx_timestamp_ms: number;
  confidence: number;
  is_ambiguous: number;
  is_manual_override: number;
  notes: string | null;
  created_at: number;
  updated_at: number;
}

export type ReminderTypeDb = 'bill' | 'travel' | 'appointment' | 'custom';
export type ReminderStatusDb = 'pending' | 'snoozed' | 'completed' | 'cancelled';

export interface ReminderRow {
  id: string;
  message_id: number | null;
  message_dedup_hash: string | null;
  title: string;
  description: string | null;
  reminder_type: ReminderTypeDb;
  due_at_ms: number;
  snoozed_until_ms: number | null;
  recurrence_rule: string | null;
  status: ReminderStatusDb;
  amount_minor: number | null;
  currency: string | null;
  notification_id: number | null;
  completed_at_ms: number | null;
  created_at: number;
  updated_at: number;
}

export interface BlockedSenderRow {
  id: number;
  address_raw: string;
  address_normalized: string;
  reason: string | null;
  blocked_at: number;
}

export interface ClassificationRuleRow {
  id: string;
  name: string;
  match_field: 'sender' | 'body' | 'both';
  match_type: 'exact' | 'contains' | 'prefix' | 'regex';
  pattern: string;
  target_category_id: string;
  priority: number;
  is_enabled: number;
  is_user_defined: number;
  hit_count: number;
  created_at: number;
  updated_at: number;
}

export interface BackupMetadataRow {
  id: string;
  drive_file_id: string | null;
  schema_version: number;
  app_version: string;
  backup_type: 'manual' | 'daily' | 'weekly' | 'monthly';
  status: 'in_progress' | 'success' | 'failed';
  size_bytes: number;
  message_count: number;
  sha256_ciphertext: string | null;
  encryption_alg: string;
  key_id: string;
  error_message: string | null;
  started_at: number;
  completed_at: number | null;
}

export interface UserPreferenceRow {
  key: string;
  value_json: string;
  updated_at: number;
}

export interface SearchHistoryRow {
  id: number;
  query: string;
  filter_json: string | null;
  searched_at: number;
}
