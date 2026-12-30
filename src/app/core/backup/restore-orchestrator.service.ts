import { Injectable, inject, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { DatabaseService } from '../../data-access/database/database.service';
import { ConversationDao } from '../../data-access/dao/conversation.dao';
import { SmsMessageDao } from '../../data-access/dao/sms-message.dao';
import { normalizeAddress } from '../../data-access/utils/dedup.util';
import {
  GOOGLE_AUTH_PLUGIN,
  SECURE_STORAGE_PLUGIN,
  SMS_RESTORE_PLUGIN,
} from '../native/native-plugins';
import { AppLoggerService } from '../services/app-logger.service';
import { ReminderSchedulerService } from '../services/reminder-scheduler.service';
import { BackupCryptoService, sha256BytesHex } from './backup-crypto.service';
import { SECURE_KEY_ACCESS_TOKEN } from './backup-orchestrator.service';
import { BACKUP_FORMAT_VERSION, BackupArchivePayload } from './backup-serializer.service';
import { DriveBackupFile, GoogleDriveClientService } from './google-drive-client.service';

export type RestorePhase =
  | 'idle'
  | 'listing'
  | 'downloading'
  | 'verifying'
  | 'decrypting'
  | 'restoring'
  | 'rebuilding'
  | 'done'
  | 'error';

export interface DriveBackupPreview {
  fileId: string;
  name: string;
  createdTime: string;
  sizeBytes: number;
  schemaVersion: number;
  appVersion: string;
  backupType: string;
  messageCount: number;
  keyId: string;
  sha256Ciphertext: string;
}

export interface RestoreSummary {
  insertedMessages: number;
  skippedDuplicates: number;
  restoredStars: number;
  restoredTransactions: number;
  restoredReminders: number;
  restoredRules: number;
  restoredBlockedSenders: number;
  systemInserted: number;
  systemSkipped: number;
  systemFailed: number;
  systemRestoreSkippedReason: string | null;
  verified: boolean;
}

export class RestoreError extends Error {
  constructor(
    public readonly code:
      | 'NOT_CONNECTED'
      | 'CHECKSUM_MISMATCH'
      | 'INVALID_ARCHIVE'
      | 'UNSUPPORTED_SCHEMA',
    message: string
  ) {
    super(message);
    this.name = 'RestoreError';
  }
}

const SYSTEM_RESTORE_CHUNK_SIZE = 200;

/**
 * Safe, non-destructive Google Drive restore orchestrator.
 * Never silently overwrites or deletes existing local SMS records.
 */
@Injectable({ providedIn: 'root' })
export class RestoreOrchestratorService {
  private readonly db = inject(DatabaseService);
  private readonly convDao = inject(ConversationDao);
  private readonly smsDao = inject(SmsMessageDao);
  private readonly crypto = inject(BackupCryptoService);
  private readonly drive = inject(GoogleDriveClientService);
  private readonly reminderScheduler = inject(ReminderSchedulerService);
  private readonly googleAuth = inject(GOOGLE_AUTH_PLUGIN);
  private readonly secureStorage = inject(SECURE_STORAGE_PLUGIN);
  private readonly smsRestore = inject(SMS_RESTORE_PLUGIN);
  private readonly logger = inject(AppLoggerService);

  readonly phase = signal<RestorePhase>('idle');
  readonly progress = signal(0);

  async listAvailableBackups(): Promise<DriveBackupPreview[]> {
    this.phase.set('listing');
    const token = await this.requireAccessToken();
    const files: DriveBackupFile[] = await this.drive.listBackups(token);
    this.phase.set('idle');

    return files.map((f) => ({
      fileId: f.id,
      name: f.name,
      createdTime: f.createdTime,
      sizeBytes: f.size,
      schemaVersion: Number(f.appProperties.schemaVersion ?? 1),
      appVersion: f.appProperties.appVersion ?? 'unknown',
      backupType: f.appProperties.backupType ?? 'manual',
      messageCount: Number(f.appProperties.messageCount ?? 0),
      keyId: f.appProperties.keyId ?? '',
      sha256Ciphertext: f.appProperties.sha256Ciphertext ?? '',
    }));
  }

  async deleteCloudBackup(fileId: string): Promise<void> {
    const token = await this.requireAccessToken();
    await this.drive.deleteBackup(token, fileId);
    this.logger.info('Restore', 'Deleted cloud backup from appDataFolder');
  }

  async downloadAndVerifyArchive(
    preview: DriveBackupPreview,
    passphrase: string
  ): Promise<BackupArchivePayload> {
    const token = await this.requireAccessToken();

    this.phase.set('downloading');
    this.progress.set(20);
    const ciphertext = await this.drive.downloadBackup(token, preview.fileId);

    return this.verifyAndDecryptBytes(ciphertext, passphrase, preview.sha256Ciphertext);
  }

  async verifyAndDecryptBytes(
    ciphertext: Uint8Array,
    passphrase: string,
    expectedSha256?: string
  ): Promise<BackupArchivePayload> {
    this.phase.set('verifying');
    this.progress.set(35);

    if (expectedSha256) {
      const actualHash = await sha256BytesHex(ciphertext);
      if (actualHash !== expectedSha256) {
        this.phase.set('error');
        throw new RestoreError(
          'CHECKSUM_MISMATCH',
          'Downloaded backup checksum mismatch. Restore aborted before modifying local data.'
        );
      }
    }

    this.phase.set('decrypting');
    this.progress.set(50);
    const jsonText = await this.crypto.decryptPayload(ciphertext, passphrase);

    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      this.phase.set('error');
      throw new RestoreError('INVALID_ARCHIVE', 'Decrypted backup archive is not valid JSON.');
    }

    return this.validatePayload(parsed);
  }

  async applyRestore(
    payload: BackupArchivePayload,
    options: { restoreToSystemSms?: boolean; rescheduleReminders?: boolean } = {}
  ): Promise<RestoreSummary> {
    this.phase.set('restoring');
    this.progress.set(65);

    let insertedMessages = 0;
    let skippedDuplicates = 0;
    let restoredStars = 0;
    let restoredTransactions = 0;
    let restoredReminders = 0;
    let restoredRules = 0;
    let restoredBlockedSenders = 0;
    const touchedConversations = new Set<number>();

    await this.db.inTransaction(async () => {
      // 1. Metadata tables (non-destructive INSERT OR IGNORE)
      for (const b of payload.data.blockedSenders) {
        const res = await this.db.run(
          `INSERT OR IGNORE INTO blocked_senders (address_raw, address_normalized, reason, blocked_at)
           VALUES (?, ?, ?, ?)`,
          [b.address_raw, b.address_normalized, b.reason, b.blocked_at]
        );
        restoredBlockedSenders += res.changes;
      }

      for (const rule of payload.data.classificationRules) {
        const res = await this.db.run(
          `INSERT OR IGNORE INTO classification_rules (
            id, name, match_field, match_type, pattern, target_category_id,
            priority, is_enabled, is_user_defined, hit_count, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            rule.id,
            rule.name,
            rule.match_field,
            rule.match_type,
            rule.pattern,
            rule.target_category_id,
            rule.priority,
            rule.is_enabled,
            rule.is_user_defined,
            rule.hit_count,
            rule.created_at,
            rule.updated_at,
          ]
        );
        restoredRules += res.changes;
      }

      for (const pref of payload.data.preferences) {
        await this.db.run(
          `INSERT OR IGNORE INTO user_preferences (key, value_json, updated_at)
           VALUES (?, ?, ?)`,
          [pref.key, pref.value_json, pref.updated_at]
        );
      }

      // 2. Conversations & SMS messages (deduplicated strictly by dedup_hash)
      const convIdCache = new Map<string, number>();
      const convFlagsBySender = new Map(
        payload.data.conversations.map((c) => [c.sender_normalized, c])
      );

      for (const msg of payload.data.messages) {
        const norm = msg.address_normalized || normalizeAddress(msg.address);
        let convId = convIdCache.get(norm);
        if (convId === undefined) {
          const meta = convFlagsBySender.get(norm);
          convId = await this.convDao.upsertForSender({
            senderAddress: msg.address,
            senderNormalized: norm,
            systemThreadId: null, // Never collide with new device thread IDs
            displayName: meta?.display_name ?? null,
            primaryCategoryId: meta?.primary_category_id ?? msg.category_id,
            defaultSubId: meta?.default_sub_id ?? null,
          });
          if (meta?.is_pinned) await this.convDao.setFlag(convId, 'is_pinned', true);
          if (meta?.is_archived) await this.convDao.setFlag(convId, 'is_archived', true);
          if (meta?.is_muted) await this.convDao.setFlag(convId, 'is_muted', true);
          if (meta?.is_blocked) await this.convDao.setFlag(convId, 'is_blocked', true);
          convIdCache.set(norm, convId);
        }

        const insertedId = await this.smsDao.insertIgnoreDuplicate({
          systemSmsId: null, // Re-bound only by system sync on new device
          conversationId: convId,
          dedupHash: msg.dedup_hash,
          address: msg.address,
          addressNormalized: norm,
          body: msg.body,
          direction: msg.direction,
          status: msg.status,
          simSubId: msg.sim_sub_id,
          simSlotIndex: msg.sim_slot_index,
          timestampMs: msg.timestamp_ms,
          dateSentMs: msg.date_sent_ms,
          isRead: msg.is_read === 1,
          isSeen: msg.is_seen === 1,
          categoryId: msg.category_id,
          categorySource: msg.category_source,
          classificationScore: msg.classification_score,
          matchedRuleId: msg.matched_rule_id,
          otpCode: msg.otp_code,
          otpExpiresAt: msg.otp_expires_at,
          hasTransaction: msg.has_transaction === 1,
        });

        if (insertedId !== null) {
          insertedMessages += 1;
          touchedConversations.add(convId);
        } else {
          skippedDuplicates += 1;
        }
      }

      // 3. Re-link starred_messages, transactions, and reminders via dedup_hash
      for (const star of payload.data.starredMessages) {
        const localMsg = await this.smsDao.findByDedupHash(star.dedup_hash);
        if (!localMsg) continue;
        const res = await this.db.run(
          `INSERT OR IGNORE INTO starred_messages (message_id, dedup_hash, note, starred_at)
           VALUES (?, ?, ?, ?)`,
          [localMsg.id, star.dedup_hash, star.note, star.starred_at]
        );
        restoredStars += res.changes;
      }

      for (const tx of payload.data.transactions) {
        const localMsg = await this.smsDao.findByDedupHash(tx.dedup_hash);
        if (!localMsg) continue;
        const res = await this.db.run(
          `INSERT OR IGNORE INTO transactions (
            message_id, dedup_hash, tx_type, amount_minor, currency, bank_name, account_last4,
            merchant, reference_no, balance_minor, tx_timestamp_ms, confidence,
            is_ambiguous, is_manual_override, notes, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            localMsg.id,
            tx.dedup_hash,
            tx.tx_type,
            tx.amount_minor,
            tx.currency,
            tx.bank_name,
            tx.account_last4,
            tx.merchant,
            tx.reference_no,
            tx.balance_minor,
            tx.tx_timestamp_ms,
            tx.confidence,
            tx.is_ambiguous,
            tx.is_manual_override,
            tx.notes,
            tx.created_at,
            tx.updated_at,
          ]
        );
        restoredTransactions += res.changes;
      }

      for (const rem of payload.data.reminders) {
        const localMsg = rem.message_dedup_hash
          ? await this.smsDao.findByDedupHash(rem.message_dedup_hash)
          : null;
        const res = await this.db.run(
          `INSERT OR IGNORE INTO reminders (
            id, message_id, message_dedup_hash, title, description, reminder_type,
            due_at_ms, snoozed_until_ms, recurrence_rule, status, amount_minor,
            currency, notification_id, completed_at_ms, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            rem.id,
            localMsg?.id ?? null,
            rem.message_dedup_hash,
            rem.title,
            rem.description,
            rem.reminder_type,
            rem.due_at_ms,
            rem.snoozed_until_ms,
            rem.recurrence_rule,
            rem.status,
            rem.amount_minor,
            rem.currency,
            rem.notification_id,
            rem.completed_at_ms,
            rem.created_at,
            rem.updated_at,
          ]
        );
        restoredReminders += res.changes;
      }

      for (const convId of touchedConversations) {
        await this.convDao.recalculateStats(convId);
      }
    });

    // 4. Rebuild derived FTS index
    this.phase.set('rebuilding');
    this.progress.set(85);
    await this.db.rebuildFtsIndex();

    // 5. Optional Android System SMS Provider restoration (Default SMS App role required)
    let systemInserted = 0;
    let systemSkipped = 0;
    let systemFailed = 0;
    let systemRestoreSkippedReason: string | null = null;

    if (options.restoreToSystemSms) {
      const cap = await this.smsRestore.canRestoreToSystem();
      if (!cap.allowed) {
        systemRestoreSkippedReason =
          cap.reason ?? 'Default SMS App role is required for system SMS restore.';
      } else {
        for (let i = 0; i < payload.data.messages.length; i += SYSTEM_RESTORE_CHUNK_SIZE) {
          const chunk = payload.data.messages.slice(i, i + SYSTEM_RESTORE_CHUNK_SIZE).map((m) => ({
            address: m.address,
            body: m.body,
            direction: m.direction,
            timestampMs: m.timestamp_ms,
            dateSentMs: m.date_sent_ms ?? undefined,
            isRead: m.is_read === 1,
            subId: m.sim_sub_id ?? undefined,
          }));
          const batchRes = await this.smsRestore.restoreBatch({
            messages: chunk,
            skipDuplicates: true,
          });
          systemInserted += batchRes.inserted;
          systemSkipped += batchRes.skipped;
          systemFailed += batchRes.failed;
        }
      }
    }

    if (options.rescheduleReminders) {
      await this.reminderScheduler.rescheduleAllUpcoming();
    }

    this.phase.set('done');
    this.progress.set(100);
    this.logger.info('Restore', 'Restore completed', {
      insertedMessages,
      skippedDuplicates,
      systemInserted,
      systemSkipped,
    });

    return {
      insertedMessages,
      skippedDuplicates,
      restoredStars,
      restoredTransactions,
      restoredReminders,
      restoredRules,
      restoredBlockedSenders,
      systemInserted,
      systemSkipped,
      systemFailed,
      systemRestoreSkippedReason,
      verified: true,
    };
  }

  private validatePayload(raw: unknown): BackupArchivePayload {
    if (!raw || typeof raw !== 'object') {
      this.phase.set('error');
      throw new RestoreError('INVALID_ARCHIVE', 'Backup archive root must be a JSON object.');
    }
    const obj = raw as Partial<BackupArchivePayload>;
    if (obj.formatVersion !== BACKUP_FORMAT_VERSION) {
      this.phase.set('error');
      throw new RestoreError(
        'UNSUPPORTED_SCHEMA',
        `Unsupported backup format version: ${String(obj.formatVersion)}`
      );
    }
    if (!obj.data || !Array.isArray(obj.data.messages) || !Array.isArray(obj.data.conversations)) {
      this.phase.set('error');
      throw new RestoreError('INVALID_ARCHIVE', 'Backup archive is missing required message collections.');
    }
    return {
      formatVersion: obj.formatVersion,
      schemaVersion: obj.schemaVersion ?? 1,
      appVersion: obj.appVersion ?? 'unknown',
      createdAtMs: obj.createdAtMs ?? 0,
      deviceLabel: obj.deviceLabel ?? 'Unknown device',
      data: {
        messages: obj.data.messages,
        conversations: obj.data.conversations,
        starredMessages: Array.isArray(obj.data.starredMessages) ? obj.data.starredMessages : [],
        categories: Array.isArray(obj.data.categories) ? obj.data.categories : [],
        classificationRules: Array.isArray(obj.data.classificationRules) ? obj.data.classificationRules : [],
        reminders: Array.isArray(obj.data.reminders) ? obj.data.reminders : [],
        blockedSenders: Array.isArray(obj.data.blockedSenders) ? obj.data.blockedSenders : [],
        transactions: Array.isArray(obj.data.transactions) ? obj.data.transactions : [],
        preferences: Array.isArray(obj.data.preferences) ? obj.data.preferences : [],
      },
    };
  }

  private async requireAccessToken(): Promise<string> {
    if (Capacitor.isNativePlatform()) {
      try {
        const refreshed = await this.googleAuth.getAccessTokenSilent();
        if (refreshed.accessToken) {
          await this.secureStorage.set({
            key: SECURE_KEY_ACCESS_TOKEN,
            value: refreshed.accessToken,
          });
          return refreshed.accessToken;
        }
      } catch {
        // Fallback to cached token below.
      }
    }
    const tokenRes = await this.secureStorage.get({ key: SECURE_KEY_ACCESS_TOKEN });
    if (!tokenRes.value) {
      this.phase.set('error');
      throw new RestoreError('NOT_CONNECTED', 'Google Drive is not connected.');
    }
    return tokenRes.value;
  }
}
