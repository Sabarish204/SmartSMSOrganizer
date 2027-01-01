import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { NodeSqliteDriver } from '../../../testing/node-sqlite.driver';
import { DatabaseService } from '../../data-access/database/database.service';
import { FinanceRepository } from '../../data-access/repositories/finance.repository';
import { ReminderRepository } from '../../data-access/repositories/reminder.repository';
import { SettingsRepository } from '../../data-access/repositories/settings.repository';
import { SmsRepository } from '../../data-access/repositories/sms.repository';
import {
  NOTIFICATION_PLUGIN,
  SECURE_STORAGE_PLUGIN,
  SMS_RESTORE_PLUGIN,
} from '../native/native-plugins';
import type {
  NotificationPluginContract,
  SecureStoragePluginContract,
  SmsRestorePluginContract,
} from '../native/plugins.types';
import { BackupCryptoService } from './backup-crypto.service';
import { BackupSerializerService } from './backup-serializer.service';
import { RestoreError, RestoreOrchestratorService } from './restore-orchestrator.service';

describe('RestoreOrchestratorService (Full End-to-End Round Trip)', () => {
  let db: DatabaseService;
  let smsRepo: SmsRepository;
  let financeRepo: FinanceRepository;
  let reminderRepo: ReminderRepository;
  let settingsRepo: SettingsRepository;
  let serializer: BackupSerializerService;
  let crypto: BackupCryptoService;
  let restore: RestoreOrchestratorService;
  let smsRestoreMock: SmsRestorePluginContract;

  beforeEach(async () => {
    const secureMock: SecureStoragePluginContract = {
      set: vi.fn().mockResolvedValue(undefined),
      get: vi.fn().mockResolvedValue({ value: 'tok-valid' }),
      remove: vi.fn().mockResolvedValue(undefined),
      has: vi.fn().mockResolvedValue({ exists: true }),
      setScreenSecurity: vi.fn(async ({ enabled }) => ({ enabled })),
      isBiometricAvailable: vi.fn(async () => ({ available: true, biometryType: 'strong' as const })),
      authenticateBiometric: vi.fn(async () => ({ authenticated: true })),
    };

    smsRestoreMock = {
      canRestoreToSystem: vi.fn().mockResolvedValue({ allowed: false, reason: 'Not default SMS app' }),
      restoreBatch: vi.fn().mockResolvedValue({ inserted: 1, skipped: 0, failed: 0 }),
      getExistingSignatures: vi.fn().mockResolvedValue({ count: 0 }),
    };

    const notifMock: NotificationPluginContract = {
      checkPermission: vi.fn().mockResolvedValue({ granted: true }),
      requestPermission: vi.fn().mockResolvedValue({ granted: true }),
      ensureChannels: vi.fn().mockResolvedValue(undefined),
      showSmsNotification: vi.fn().mockResolvedValue(undefined),
      cancelNotification: vi.fn().mockResolvedValue(undefined),
      scheduleReminder: vi.fn().mockResolvedValue({ scheduled: true }),
      cancelReminder: vi.fn().mockResolvedValue(undefined),
      openNotificationSettings: vi.fn().mockResolvedValue(undefined),
      consumePendingOpen: vi.fn().mockResolvedValue({}),
      drainPendingActions: vi.fn().mockResolvedValue({ actions: [] }),
      addListener: vi.fn().mockResolvedValue({ remove: async () => undefined }),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: SECURE_STORAGE_PLUGIN, useValue: secureMock },
        { provide: SMS_RESTORE_PLUGIN, useValue: smsRestoreMock },
        { provide: NOTIFICATION_PLUGIN, useValue: notifMock },
      ],
    });

    db = TestBed.inject(DatabaseService);
    smsRepo = TestBed.inject(SmsRepository);
    financeRepo = TestBed.inject(FinanceRepository);
    reminderRepo = TestBed.inject(ReminderRepository);
    settingsRepo = TestBed.inject(SettingsRepository);
    serializer = TestBed.inject(BackupSerializerService);
    crypto = TestBed.inject(BackupCryptoService);
    restore = TestBed.inject(RestoreOrchestratorService);

    await db.initialize(new NodeSqliteDriver());
  });

  afterEach(async () => {
    await db.close();
  });

  it('restores encrypted backup onto a fresh SQLite DB, re-links metadata, and is idempotent', async () => {
    // 1. Seed source DB with SMS, star, transaction, reminder, rule, blocked sender, pref
    const ingested = await smsRepo.ingestMessage({
      address: 'VM-HDFCBK',
      body: 'Sent Rs.1,450.00 to Blue Tokai Coffee via UPI. Ref 636129840112.',
      direction: 'incoming',
      status: 'received',
      timestampMs: 1_766_900_000_000,
      isRead: false,
      categoryId: 'transactions',
      categorySource: 'rule',
    });
    const page = await smsRepo.getMessagesPage(1, { limit: 10, offset: 0 });
    const msgRow = page.items[0];
    await smsRepo.toggleStar(msgRow);
    await financeRepo.recordTransaction({
      message_id: ingested.id!,
      dedup_hash: msgRow.dedup_hash,
      tx_type: 'debit',
      amount_minor: 145000,
      currency: 'INR',
      bank_name: 'HDFC Bank',
      account_last4: '4821',
      merchant: 'Blue Tokai Coffee',
      reference_no: '636129840112',
      balance_minor: null,
      tx_timestamp_ms: msgRow.timestamp_ms,
      confidence: 0.96,
      is_ambiguous: 0,
      is_manual_override: 0,
      notes: null,
    });
    await reminderRepo.create({
      id: 'rem-restore-1',
      messageId: ingested.id!,
      messageDedupHash: msgRow.dedup_hash,
      title: 'Check coffee expense',
      type: 'custom',
      dueAtMs: 1_767_000_000_000,
    });
    await smsRepo.blockSender('JD-SCAM', 'Fraud link');
    await settingsRepo.setPreference('accentColor', 'emerald');

    // 2. Serialize & encrypt archive
    const exported = await serializer.exportPayload({ appVersion: '1.0', deviceLabel: 'OnePlus 15R' });
    const encrypted = await crypto.encryptPayload(JSON.stringify(exported), 'RestorePass#2026', 10_000);

    // 3. Simulate brand-new phone with completely empty SQLite database
    await db.close();
    await db.initialize(new NodeSqliteDriver());

    // 4. Verify checksum, decrypt, and restore (system SMS not default -> skipped with reason)
    const verifiedPayload = await restore.verifyAndDecryptBytes(
      encrypted.bytes,
      'RestorePass#2026',
      encrypted.sha256Ciphertext
    );
    const summary1 = await restore.applyRestore(verifiedPayload, {
      restoreToSystemSms: true,
      rescheduleReminders: true,
    });

    expect(summary1.verified).toBe(true);
    expect(summary1.insertedMessages).toBe(1);
    expect(summary1.skippedDuplicates).toBe(0);
    expect(summary1.restoredStars).toBe(1);
    expect(summary1.restoredTransactions).toBe(1);
    expect(summary1.restoredReminders).toBe(1);
    expect(summary1.restoredBlockedSenders).toBe(1);
    expect(summary1.systemInserted).toBe(0);
    expect(summary1.systemRestoreSkippedReason).toBeTruthy();

    // Verify FTS5 rebuilt and searchable on restored DB
    expect((await smsRepo.searchMessages('Tokai')).length).toBe(1);
    expect((await financeRepo.getTotals()).debitMinor).toBe(145000);
    expect(await settingsRepo.getPreference('accentColor', 'blue')).toBe('emerald');

    // 5. Idempotent second restore skips duplicates & enables system SMS restore when role held
    vi.mocked(smsRestoreMock.canRestoreToSystem).mockResolvedValue({ allowed: true });
    const summary2 = await restore.applyRestore(verifiedPayload, { restoreToSystemSms: true });
    expect(summary2.insertedMessages).toBe(0);
    expect(summary2.skippedDuplicates).toBe(1);
    expect(summary2.systemInserted).toBe(1);
  });

  it('aborts on checksum mismatch before touching local DB', async () => {
    const encrypted = await crypto.encryptPayload('{"formatVersion":1,"data":{"messages":[],"conversations":[]}}', 'ValidPass#2026', 10_000);
    const corrupted = encrypted.bytes.slice();
    corrupted[corrupted.length - 3] ^= 0xff;

    await expect(
      restore.verifyAndDecryptBytes(corrupted, 'ValidPass#2026', encrypted.sha256Ciphertext)
    ).rejects.toMatchObject({ code: 'CHECKSUM_MISMATCH' } satisfies Partial<RestoreError>);
  });

  it('rejects unsupported backup format versions cleanly', async () => {
    const bad = await crypto.encryptPayload(
      JSON.stringify({ formatVersion: 99, data: { messages: [], conversations: [] } }),
      'ValidPass#2026',
      10_000
    );

    await expect(
      restore.verifyAndDecryptBytes(bad.bytes, 'ValidPass#2026', bad.sha256Ciphertext)
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_SCHEMA' } satisfies Partial<RestoreError>);
  });
});
