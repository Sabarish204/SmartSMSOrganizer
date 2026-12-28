import { Injectable, inject } from '@angular/core';
import { DatabaseService } from '../../data-access/database/database.service';
import {
  BlockedSenderRow,
  ClassificationRuleRow,
  ConversationRow,
  MessageCategoryRow,
  ReminderRow,
  SmsMessageRow,
  StarredMessageRow,
  TransactionRow,
  UserPreferenceRow,
} from '../../data-access/models/db-entities';

export const BACKUP_FORMAT_VERSION = 1;

export interface BackupArchivePayload {
  formatVersion: number;
  schemaVersion: number;
  appVersion: string;
  createdAtMs: number;
  deviceLabel: string;
  data: {
    messages: SmsMessageRow[];
    conversations: ConversationRow[];
    starredMessages: StarredMessageRow[];
    categories: MessageCategoryRow[];
    classificationRules: ClassificationRuleRow[];
    reminders: ReminderRow[];
    blockedSenders: BlockedSenderRow[];
    transactions: TransactionRow[];
    preferences: UserPreferenceRow[];
  };
}

/**
 * Exports local SQLite state into a deterministic, secret-free JSON backup payload.
 * Intentionally excludes transient FTS5 indexes, OAuth tokens, and encryption keys.
 */
@Injectable({ providedIn: 'root' })
export class BackupSerializerService {
  private readonly db = inject(DatabaseService);

  async exportPayload(options: { appVersion: string; deviceLabel: string }): Promise<BackupArchivePayload> {
    const [
      messages,
      conversations,
      starredMessages,
      categories,
      classificationRules,
      reminders,
      blockedSenders,
      transactions,
      preferences,
    ] = await Promise.all([
      this.db.query<SmsMessageRow>('SELECT * FROM sms_messages WHERE is_deleted_local = 0 ORDER BY timestamp_ms ASC'),
      this.db.query<ConversationRow>('SELECT * FROM conversations ORDER BY id ASC'),
      this.db.query<StarredMessageRow>('SELECT * FROM starred_messages ORDER BY id ASC'),
      this.db.query<MessageCategoryRow>('SELECT * FROM message_categories ORDER BY sort_order ASC'),
      this.db.query<ClassificationRuleRow>('SELECT * FROM classification_rules ORDER BY priority ASC'),
      this.db.query<ReminderRow>('SELECT * FROM reminders ORDER BY due_at_ms ASC'),
      this.db.query<BlockedSenderRow>('SELECT * FROM blocked_senders ORDER BY id ASC'),
      this.db.query<TransactionRow>('SELECT * FROM transactions ORDER BY tx_timestamp_ms ASC'),
      this.db.query<UserPreferenceRow>('SELECT * FROM user_preferences ORDER BY key ASC'),
    ]);

    return {
      formatVersion: BACKUP_FORMAT_VERSION,
      schemaVersion: this.db.schemaVersion(),
      appVersion: options.appVersion,
      createdAtMs: Date.now(),
      deviceLabel: options.deviceLabel,
      data: {
        messages,
        conversations,
        starredMessages,
        categories,
        classificationRules,
        reminders,
        blockedSenders,
        transactions,
        preferences,
      },
    };
  }
}
