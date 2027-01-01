import { TestBed } from '@angular/core/testing';
import { NodeSqliteDriver } from '../../../testing/node-sqlite.driver';
import { BackupMetadataDao } from '../dao/backup-metadata.dao';
import { CategoryDao } from '../dao/category.dao';
import { ConversationDao } from '../dao/conversation.dao';
import { SmsMessageDao } from '../dao/sms-message.dao';
import { DatabaseService } from './database.service';
import { FinanceRepository } from '../repositories/finance.repository';
import { ReminderRepository } from '../repositories/reminder.repository';
import { SettingsRepository } from '../repositories/settings.repository';
import { IngestSmsRequest, SmsRepository } from '../repositories/sms.repository';
import { computeDedupHashSync, normalizeAddress } from '../utils/dedup.util';

describe('SQLite Database Integration & 10k Scale Benchmark', () => {
  let db: DatabaseService;
  let smsRepo: SmsRepository;
  let financeRepo: FinanceRepository;
  let reminderRepo: ReminderRepository;
  let settingsRepo: SettingsRepository;
  let categoryDao: CategoryDao;
  let convDao: ConversationDao;
  let msgDao: SmsMessageDao;
  let backupDao: BackupMetadataDao;

  beforeEach(async () => {
    TestBed.configureTestingModule({});
    db = TestBed.inject(DatabaseService);
    smsRepo = TestBed.inject(SmsRepository);
    financeRepo = TestBed.inject(FinanceRepository);
    reminderRepo = TestBed.inject(ReminderRepository);
    settingsRepo = TestBed.inject(SettingsRepository);
    categoryDao = TestBed.inject(CategoryDao);
    convDao = TestBed.inject(ConversationDao);
    msgDao = TestBed.inject(SmsMessageDao);
    backupDao = TestBed.inject(BackupMetadataDao);

    await db.initialize(new NodeSqliteDriver());
  });

  afterEach(async () => {
    await db.close();
  });

  it('applies Migrations v1-v3 idempotently with 12 seeded categories, monthly backup, drafts, scheduled SMS, and FTS5', async () => {
    expect(db.status()).toBe('ready');
    expect(db.schemaVersion()).toBe(3);
    expect(db.fts5Enabled()).toBe(true);

    const categories = await categoryDao.findAll();
    expect(categories.length).toBe(12);

    await backupDao.upsert({
      id: 'bkp_monthly_test',
      drive_file_id: 'drv_monthly_1',
      schema_version: 2,
      app_version: '2.17',
      backup_type: 'monthly',
      status: 'success',
      size_bytes: 1024,
      message_count: 50,
      sha256_ciphertext: 'abc123',
      encryption_alg: 'AES-256-GCM',
      key_id: 'key_1',
      error_message: null,
      started_at: 1_767_000_000_000,
      completed_at: 1_767_000_005_000,
    });
    const recent = await backupDao.findRecent(5);
    expect(recent[0]?.backup_type).toBe('monthly');

    // Verify Migration v3 draft_text column exists.
    await db.run(
      `INSERT INTO conversations (sender_address, sender_normalized, primary_category_id, draft_text, created_at, updated_at)
       VALUES ('+919800000001', '9800000001', 'personal', 'Hello draft', 1000, 1000)`
    );
    const convs = await db.query<{ id: number; draft_text: string }>(
      'SELECT id, draft_text FROM conversations WHERE sender_normalized = ?',
      ['9800000001']
    );
    expect(convs[0]?.draft_text).toBe('Hello draft');

    await db.run(
      `INSERT INTO scheduled_sms (id, conversation_id, address, body, scheduled_at_ms, status, created_at, updated_at)
       VALUES ('sch_1', ?, '+919800000001', 'Happy New Year', 9999999999999, 'pending', 1000, 1000)`,
      [convs[0].id]
    );
    const sched = await db.query<{ status: string }>(
      'SELECT status FROM scheduled_sms WHERE id = ?',
      ['sch_1']
    );
    expect(sched[0]?.status).toBe('pending');

    const rerun = await db.initialize(db.requireDriver());
    expect(rerun?.appliedVersions).toEqual([]);
  });

  it('deduplicates incoming SMS via dedup_hash and recalculates conversation stats', async () => {
    const baseReq: IngestSmsRequest = {
      address: 'VM-HDFCBK',
      body: 'Sent Rs.1,450.00 to Blue Tokai Coffee via UPI.',
      direction: 'incoming',
      status: 'received',
      timestampMs: 1_766_860_800_100,
      isRead: false,
      categoryId: 'transactions',
      categorySource: 'rule',
    };

    const first = await smsRepo.ingestMessage(baseReq);
    expect(first.duplicate).toBe(false);
    expect(first.id).not.toBeNull();

    // Same message 500ms later with different casing/spacing -> duplicate ignored.
    const dup = await smsRepo.ingestMessage({
      ...baseReq,
      address: ' vm-hdfcbk ',
      body: 'Sent Rs.1,450.00 to  Blue Tokai Coffee via UPI.',
      timestampMs: 1_766_860_800_600,
    });
    expect(dup.duplicate).toBe(true);

    const page = await smsRepo.getConversationsPage({ limit: 20, offset: 0 });
    expect(page.total).toBe(1);
    expect(page.items[0].message_count).toBe(1);
    expect(page.items[0].unread_count).toBe(1);

    await smsRepo.markConversationRead(page.items[0].id, true);
    const updated = await convDao.findById(page.items[0].id);
    expect(updated?.unread_count).toBe(0);
  });

  it('persists transactions, reminders, starred messages, rules, prefs, blocked senders, and backup metadata', async () => {
    const ingested = await smsRepo.ingestMessage({
      address: 'AD-ICICIB',
      body: 'Credited INR 78,500.00 salary NEFT Acme Corp',
      direction: 'incoming',
      status: 'received',
      timestampMs: 1_766_860_900_000,
      isRead: true,
      categoryId: 'banking',
      categorySource: 'rule',
    });
    const msgRow = (await msgDao.findByConversationPage(1, { limit: 10, offset: 0 })).items[0];
    expect(ingested.id).toBe(msgRow.id);

    const isStarred = await smsRepo.toggleStar(msgRow);
    expect(isStarred).toBe(true);

    await financeRepo.recordTransaction({
      message_id: msgRow.id,
      dedup_hash: msgRow.dedup_hash,
      tx_type: 'credit',
      amount_minor: 7_850_000,
      currency: 'INR',
      bank_name: 'ICICI Bank',
      account_last4: '3190',
      merchant: 'Acme Corp',
      reference_no: null,
      balance_minor: 11_482_000,
      tx_timestamp_ms: msgRow.timestamp_ms,
      confidence: 0.95,
      is_ambiguous: 0,
      is_manual_override: 0,
      notes: null,
    });
    const totals = await financeRepo.getTotals();
    expect(totals.creditMinor).toBe(7_850_000);
    expect(totals.debitMinor).toBe(0);

    await reminderRepo.create({
      id: 'rem-test-1',
      messageId: msgRow.id,
      messageDedupHash: msgRow.dedup_hash,
      title: 'Pay electricity bill',
      type: 'bill',
      dueAtMs: 1_766_999_000_000,
      recurrenceRule: 'monthly',
    });
    expect((await reminderRepo.getUpcoming()).length).toBe(1);

    await settingsRepo.setPreference('themeMode', 'dark');
    expect(await settingsRepo.getPreference('themeMode', 'light')).toBe('dark');

    await settingsRepo.recordSearch('Acme');
    expect((await settingsRepo.getRecentSearches())[0].query).toBe('Acme');

    await smsRepo.blockSender('JD-LOANSP', 'Spam test');
    expect((await settingsRepo.getBlockedSenders()).length).toBe(1);

    await backupDao.upsert({
      id: 'bkp-test-1',
      drive_file_id: 'drv-123',
      schema_version: 1,
      app_version: '0.1.0',
      backup_type: 'manual',
      status: 'success',
      size_bytes: 12345,
      message_count: 1,
      sha256_ciphertext: 'abc123',
      encryption_alg: 'AES-256-GCM',
      key_id: 'deadbeef01020304',
      error_message: null,
      started_at: 1_766_860_900_000,
      completed_at: 1_766_860_905_000,
    });
    expect((await backupDao.findLastSuccessful())?.drive_file_id).toBe('drv-123');
  });

  it('rolls back failed transactions without corrupting existing rows', async () => {
    await smsRepo.ingestMessage({
      address: 'VM-TEST01',
      body: 'Safe baseline record',
      direction: 'incoming',
      status: 'received',
      timestampMs: 1_766_861_000_000,
      isRead: true,
    });

    await expect(
      db.inTransaction(async () => {
        await db.run(
          `INSERT INTO user_preferences (key, value_json, updated_at) VALUES (?, ?, ?)`,
          ['shouldRollback', '"yes"', Date.now()]
        );
        throw new Error('Simulated failure');
      })
    ).rejects.toThrow('Simulated failure');

    expect(await settingsRepo.getPreference('shouldRollback', 'missing')).toBe('missing');
    expect(await msgDao.getTotalCount()).toBe(1);
  });

  it('handles 10,000+ synthetic SMS records with fast pagination and FTS5 search', async () => {
    const TOTAL = 10_000;
    const SENDERS = 100;
    const baseTs = 1_760_000_000_000;

    const tInsertStart = performance.now();
    await db.inTransaction(async () => {
      const convIds: number[] = [];
      for (let s = 0; s < SENDERS; s++) {
        const addr = s < 20 ? `VM-BANK${String(s).padStart(2, '0')}` : `+9198000${String(s).padStart(5, '0')}`;
        const cid = await convDao.upsertForSender({
          senderAddress: addr,
          senderNormalized: normalizeAddress(addr),
          primaryCategoryId: s < 20 ? 'transactions' : 'personal',
        });
        convIds.push(cid);
      }

      const batchSize = 500;
      for (let offset = 0; offset < TOTAL; offset += batchSize) {
        const batch = [];
        for (let i = 0; i < batchSize; i++) {
          const idx = offset + i;
          const s = idx % SENDERS;
          const addr = s < 20 ? `VM-BANK${String(s).padStart(2, '0')}` : `+9198000${String(s).padStart(5, '0')}`;
          const ts = baseTs + idx * 1000;
          const isSpecial = idx === 7_777;
          const body = isSpecial
            ? 'Confirmed IndiGo flight PNR ZQ99XY to Bengaluru Terminal 1'
            : idx % 10 === 0
              ? `Debited Rs.${(idx % 500) + 100}.00 via UPI Ref ${100000 + idx}`
              : `Synthetic message payload #${idx} for scale verification.`;
          batch.push({
            conversationId: convIds[s],
            dedupHash: computeDedupHashSync(addr, 'incoming', ts, body),
            address: addr,
            addressNormalized: normalizeAddress(addr),
            body,
            direction: 'incoming' as const,
            status: 'received' as const,
            timestampMs: ts,
            isRead: idx % 4 !== 0,
            categoryId: isSpecial ? 'travel' : s < 20 ? 'transactions' : 'personal',
            categorySource: 'rule' as const,
          });
        }
        await msgDao.batchInsertIgnoreDuplicates(batch);
      }
    });
    const insertMs = performance.now() - tInsertStart;

    expect(await msgDao.getTotalCount()).toBe(TOTAL);

    const tInboxStart = performance.now();
    const inboxPage = await convDao.findPage({ limit: 50, offset: 0 });
    const inboxMs = performance.now() - tInboxStart;
    expect(inboxPage.items.length).toBe(50);

    const tThreadStart = performance.now();
    const threadPage = await msgDao.findByConversationPage(inboxPage.items[0].id, {
      limit: 40,
      offset: 0,
    });
    const threadMs = performance.now() - tThreadStart;
    expect(threadPage.items.length).toBe(40);

    const tSearchStart = performance.now();
    const hits = await msgDao.search('ZQ99XY', 20, 0);
    const searchMs = performance.now() - tSearchStart;
    expect(hits.length).toBe(1);
    expect(hits[0].category_id).toBe('travel');

    // Keep safety thresholds generous for CI while verifying strong sub-second perf.
    expect(inboxMs).toBeLessThan(200);
    expect(threadMs).toBeLessThan(200);
    expect(searchMs).toBeLessThan(200);
    expect(insertMs).toBeLessThan(15_000);
  });

  it('supports compact 5-column search with body truncation, conversationId union, and starred filtering', async () => {
    const longBody = 'Receipt confirmed ' + 'x'.repeat(280);
    const first = await smsRepo.ingestMessage({
      address: '+919876500001',
      body: longBody,
      direction: 'incoming',
      status: 'received',
      timestampMs: 1_766_900_000_000,
      isRead: true,
    });
    const second = await smsRepo.ingestMessage({
      address: '+919876500002',
      body: 'Hey, are we meeting at 5pm?',
      direction: 'incoming',
      status: 'received',
      timestampMs: 1_766_900_100_000,
      isRead: true,
    });
    const secondRow = await msgDao.findById(second.id!);
    await smsRepo.toggleStar(secondRow!);

    const compact = await msgDao.searchCompact('Receipt', 10, 0);
    expect(compact.length).toBe(1);
    expect(Object.keys(compact[0]).sort()).toEqual([
      'address',
      'body',
      'conversation_id',
      'id',
      'timestamp_ms',
    ]);
    expect(compact[0].body.length).toBe(220);

    // Contact-name union pulls in messages from matchingConversationIds even if body lacks query.
    const byContact = await msgDao.searchCompact('UnmatchedName', 10, 0, [secondRow!.conversation_id]);
    expect(byContact.length).toBe(1);
    expect(byContact[0].id).toBe(second.id);

    // Starred-only queries return only starred hits.
    const starredAll = await msgDao.searchStarredCompact('', 10, 0);
    expect(starredAll.length).toBe(1);
    expect(starredAll[0].id).toBe(second.id);

    const starredMiss = await msgDao.searchStarredCompact('Receipt', 10, 0);
    expect(starredMiss.length).toBe(0);

    const starredContact = await msgDao.searchStarredCompact('UnmatchedName', 10, 0, [
      secondRow!.conversation_id,
    ]);
    expect(starredContact.length).toBe(1);
    expect(first.id).not.toBeNull();
  });
});

