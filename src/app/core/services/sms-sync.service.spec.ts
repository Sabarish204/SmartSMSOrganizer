import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { NodeSqliteDriver } from '../../../testing/node-sqlite.driver';
import { CategoryDao } from '../../data-access/dao/category.dao';
import { DatabaseService } from '../../data-access/database/database.service';
import { NOTIFICATION_PLUGIN, SMS_RECEIVER_PLUGIN } from '../native/native-plugins';
import type {
  NotificationPluginContract,
  SmsReceiverPluginContract,
} from '../native/plugins.types';
import { SmsSyncService } from './sms-sync.service';

describe('SmsSyncService', () => {
  let db: DatabaseService;
  let sync: SmsSyncService;
  let categoryDao: CategoryDao;
  let notifMock: NotificationPluginContract;
  let receiverMock: SmsReceiverPluginContract;

  beforeEach(async () => {
    notifMock = {
      checkPermission: vi.fn().mockResolvedValue({ granted: true }),
      requestPermission: vi.fn().mockResolvedValue({ granted: true }),
      ensureChannels: vi.fn().mockResolvedValue(undefined),
      showSmsNotification: vi.fn().mockResolvedValue(undefined),
      cancelNotification: vi.fn().mockResolvedValue(undefined),
      scheduleReminder: vi.fn().mockResolvedValue({ scheduled: true }),
      cancelReminder: vi.fn().mockResolvedValue(undefined),
      openNotificationSettings: vi.fn().mockResolvedValue(undefined),
      consumePendingOpen: vi.fn().mockResolvedValue({}),
      addListener: vi.fn().mockResolvedValue({ remove: async () => undefined }),
    };
    receiverMock = {
      startListening: vi.fn().mockResolvedValue(undefined),
      stopListening: vi.fn().mockResolvedValue(undefined),
      drainPendingEvents: vi.fn().mockResolvedValue({ events: [] }),
      addListener: vi.fn().mockResolvedValue({ remove: async () => undefined }),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: NOTIFICATION_PLUGIN, useValue: notifMock },
        { provide: SMS_RECEIVER_PLUGIN, useValue: receiverMock },
      ],
    });
    db = TestBed.inject(DatabaseService);
    sync = TestBed.inject(SmsSyncService);
    categoryDao = TestBed.inject(CategoryDao);
    await db.initialize(new NodeSqliteDriver());
  });

  afterEach(async () => {
    await db.close();
  });

  it('drains headless SMS buffer and skips duplicate messages', async () => {
    vi.mocked(receiverMock.drainPendingEvents).mockResolvedValue({
      events: [
        {
          address: 'VK-SBIOTP',
          body: '619204 is your OTP for online payment. Valid for 5 minutes.',
          timestampMs: 1_766_900_000_000,
          isDefaultHandler: true,
        },
        {
          address: 'VK-SBIOTP',
          body: '619204 is your OTP for online payment. Valid for 5 minutes.',
          timestampMs: 1_766_900_000_400,
          isDefaultHandler: true,
        },
      ],
    });

    const res = await sync.drainHeadlessEvents();
    expect(res.processed).toBe(2);
    expect(res.inserted).toBe(1);
    expect(res.duplicates).toBe(1);
  });

  it('respects category notification toggles when showing incoming SMS alerts', async () => {
    await categoryDao.setNotificationsEnabled('promotions', false);

    await sync.handleIncomingEvent(
      {
        address: 'BZ-PROMO',
        body: 'New Year Clearance Sale is live! Shop now.',
        timestampMs: 1_766_901_000_000,
        isDefaultHandler: true,
      },
      true
    );
    expect(notifMock.showSmsNotification).not.toHaveBeenCalled();

    await sync.handleIncomingEvent(
      {
        address: 'VK-SBIOTP',
        body: '778899 is your OTP for login. Do not share.',
        timestampMs: 1_766_901_100_000,
        isDefaultHandler: true,
      },
      true
    );
    expect(notifMock.showSmsNotification).toHaveBeenCalledWith(
      expect.objectContaining({ categoryId: 'otp', otpCode: '778899' })
    );
  });

  it('resolves notification tap target to local conversation ID using normalized sender', async () => {
    await sync.handleIncomingEvent(
      {
        address: '+91 98000 00123',
        body: 'Hello from a saved friend',
        timestampMs: 1_766_902_000_000,
        threadId: 99999,
        isDefaultHandler: false,
      },
      false
    );

    const resolvedId = await sync.resolveNotificationConversationId({
      sender: '9800000123',
      conversationId: 88888, // mismatched system/hash id
    });
    expect(resolvedId).not.toBeNull();
    expect(resolvedId).toBeGreaterThan(0);
  });

  it('persists conversation read state in SQLite so sync does not flip it back to unread', async () => {
    await sync.handleIncomingEvent(
      {
        address: '+919800000456',
        body: 'Test unread message',
        timestampMs: 1_766_903_000_000,
        isDefaultHandler: false,
      },
      false
    );

    const convId = await sync.resolveNotificationConversationId({ sender: '+919800000456' });
    expect(convId).not.toBeNull();

    await sync.markConversationRead(convId!);
    const rows = await db.query<{ is_read: number }>(
      'SELECT is_read FROM sms_messages WHERE conversation_id = ?',
      [convId!]
    );
    expect(rows.every((r) => r.is_read === 1)).toBe(true);

    const convRows = await db.query<{ unread_count: number }>(
      'SELECT unread_count FROM conversations WHERE id = ?',
      [convId!]
    );
    expect(convRows[0]?.unread_count).toBe(0);
  });
});
