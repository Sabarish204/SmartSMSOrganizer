import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { NodeSqliteDriver } from '../../../testing/node-sqlite.driver';
import { CategoryDao } from '../../data-access/dao/category.dao';
import { DatabaseService } from '../../data-access/database/database.service';
import { NOTIFICATION_PLUGIN, SMS_READER_PLUGIN, SMS_RECEIVER_PLUGIN } from '../native/native-plugins';
import type {
  NotificationPluginContract,
  SmsReaderPluginContract,
  SmsReceiverPluginContract,
} from '../native/plugins.types';
import { SmsSyncService } from './sms-sync.service';

describe('SmsSyncService', () => {
  let db: DatabaseService;
  let sync: SmsSyncService;
  let categoryDao: CategoryDao;
  let notifMock: NotificationPluginContract;
  let receiverMock: SmsReceiverPluginContract;
  let readerMock: SmsReaderPluginContract;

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
      drainPendingActions: vi.fn().mockResolvedValue({ actions: [] }),
      addListener: vi.fn().mockResolvedValue({ remove: async () => undefined }),
    };
    receiverMock = {
      startListening: vi.fn().mockResolvedValue(undefined),
      stopListening: vi.fn().mockResolvedValue(undefined),
      drainPendingEvents: vi.fn().mockResolvedValue({ events: [] }),
      addListener: vi.fn().mockResolvedValue({ remove: async () => undefined }),
    };
    readerMock = {
      checkPermissions: vi.fn().mockResolvedValue({ readSms: 'granted', readContacts: 'denied' }),
      requestPermissions: vi.fn().mockResolvedValue({ readSms: 'granted', readContacts: 'denied' }),
      getMessageCount: vi.fn().mockResolvedValue({ total: 0 }),
      getMessages: vi.fn().mockResolvedValue({ messages: [], hasMore: false, totalCount: 0 }),
      resolveContacts: vi.fn().mockResolvedValue({ contacts: {} }),
      listContacts: vi.fn().mockResolvedValue({ contacts: [], permissionGranted: false }),
      markThreadRead: vi.fn().mockResolvedValue({ updated: 0 }),
      deleteThread: vi.fn().mockResolvedValue({ deleted: 0 }),
      deleteMessage: vi.fn().mockResolvedValue({ deleted: true }),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: NOTIFICATION_PLUGIN, useValue: notifMock },
        { provide: SMS_RECEIVER_PLUGIN, useValue: receiverMock },
        { provide: SMS_READER_PLUGIN, useValue: readerMock },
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

  it('syncs all pages using keyset cursor without capping totalCount at 10,000', async () => {
    let observedTotal = 0;
    const getMessagesSpy = vi.mocked(readerMock.getMessages);
    getMessagesSpy
      .mockImplementationOnce(async () => ({
        messages: [
          {
            systemId: 12000,
            threadId: 10,
            address: '+919800000999',
            body: 'Newest message',
            direction: 'incoming',
            timestampMs: 1_766_905_000_000,
            isRead: true,
            isSeen: true,
            status: 'received',
          },
        ],
        hasMore: true,
        totalCount: 15432,
        nextBeforeTimestampMs: 1_766_905_000_000,
        nextBeforeSystemId: 12000,
      }))
      .mockImplementationOnce(async (opts) => {
        observedTotal = sync.syncTotal();
        expect(opts.beforeTimestampMs).toBe(1_766_905_000_000);
        expect(opts.beforeSystemId).toBe(12000);
        expect(opts.includeTotal).toBe(false);
        return {
          messages: [
            {
              systemId: 11999,
              threadId: 10,
              address: '+919800000999',
              body: 'Older message beyond cursor',
              direction: 'incoming',
              timestampMs: 1_766_904_000_000,
              isRead: true,
              isSeen: true,
              status: 'received',
            },
          ],
          hasMore: false,
          totalCount: 0,
        };
      });

    const res = await sync.importSystemMessages(null, 500, true);
    expect(res.processed).toBe(2);
    expect(res.inserted).toBe(2);
    expect(res.completed).toBe(true);
    expect(observedTotal).toBe(15432);
    expect(getMessagesSpy).toHaveBeenCalledTimes(2);
  });

  it('falls back to offset pagination if keyset query fails on device provider', async () => {
    vi.mocked(readerMock.getMessages)
      .mockResolvedValueOnce({
        messages: [
          {
            systemId: 200,
            threadId: 11,
            address: '+919800000888',
            body: 'Page 1 message',
            direction: 'incoming',
            timestampMs: 1_766_906_000_000,
            isRead: true,
            isSeen: true,
            status: 'received',
          },
        ],
        hasMore: true,
        totalCount: 2,
        nextBeforeTimestampMs: 1_766_906_000_000,
        nextBeforeSystemId: 200,
      })
      .mockRejectedValueOnce(new Error('Unsupported selection'))
      .mockResolvedValueOnce({
        messages: [
          {
            systemId: 199,
            threadId: 11,
            address: '+919800000888',
            body: 'Page 2 offset fallback message',
            direction: 'incoming',
            timestampMs: 1_766_905_900_000,
            isRead: true,
            isSeen: true,
            status: 'received',
          },
        ],
        hasMore: false,
        totalCount: 0,
      });

    const res = await sync.importSystemMessages(null, 500, true);
    expect(res.processed).toBe(2);
    expect(res.inserted).toBe(2);
    expect(res.completed).toBe(true);
  });

  it('loads paginated conversation messages chronologically from SQLite', async () => {
    const baseTs = 1_766_907_000_000;
    for (let i = 0; i < 5; i += 1) {
      await sync.handleIncomingEvent(
        {
          address: '+919800000777',
          body: `Thread msg ${i}`,
          timestampMs: baseTs + i * 60_000,
          isDefaultHandler: false,
        },
        false
      );
    }

    const convId = await sync.resolveNotificationConversationId({ sender: '+919800000777' });
    expect(convId).not.toBeNull();

    const page1 = await sync.loadConversationMessages(convId!, 2, 0);
    expect(page1.total).toBe(5);
    expect(page1.hasMore).toBe(true);
    expect(page1.items.map((m) => m.body)).toEqual(['Thread msg 3', 'Thread msg 4']);

    const page2 = await sync.loadConversationMessages(convId!, 2, 2);
    expect(page2.hasMore).toBe(true);
    expect(page2.items.map((m) => m.body)).toEqual(['Thread msg 1', 'Thread msg 2']);

    const page3 = await sync.loadConversationMessages(convId!, 2, 4);
    expect(page3.hasMore).toBe(false);
    expect(page3.items.map((m) => m.body)).toEqual(['Thread msg 0']);
  });

  it('reuses native notificationId, passes full extras, and cancels muted category alerts', async () => {
    await categoryDao.setNotificationsEnabled('promotions', false);

    const longBody = 'Important account update: ' + 'detail '.repeat(30);
    await sync.handleIncomingEvent(
      {
        systemId: 4444,
        notificationId: 4444,
        address: '+919800001111',
        body: longBody,
        timestampMs: 1_766_908_000_000,
        isDefaultHandler: true,
      },
      true
    );
    expect(notifMock.showSmsNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        notificationId: 4444,
        systemSmsId: 4444,
        fullBody: longBody,
        timestampMs: 1_766_908_000_000,
      })
    );

    await sync.handleIncomingEvent(
      {
        notificationId: 5555,
        address: 'BZ-PROMO',
        body: 'New Year Clearance Sale is live! Shop now.',
        timestampMs: 1_766_908_100_000,
        isDefaultHandler: false,
      },
      true
    );
    expect(notifMock.cancelNotification).toHaveBeenCalledWith({ notificationId: 5555 });
  });

  it('applies buffered mark_read action by systemSmsId and updates conversation unread count', async () => {
    await sync.handleIncomingEvent(
      {
        systemId: 7777,
        address: '+919800002222',
        body: 'Unread incoming message',
        timestampMs: 1_766_909_000_000,
        isDefaultHandler: true,
      },
      false
    );

    vi.mocked(notifMock.drainPendingActions).mockResolvedValueOnce({
      actions: [{ type: 'mark_read', systemSmsId: 7777 }],
    });

    const applied = await sync.drainPendingNotificationActions();
    expect(applied).toBe(1);

    const rows = await db.query<{ is_read: number }>(
      'SELECT is_read FROM sms_messages WHERE system_sms_id = ?',
      [7777]
    );
    expect(rows[0]?.is_read).toBe(1);

    const convs = await db.query<{ unread_count: number }>('SELECT unread_count FROM conversations');
    expect(convs[0]?.unread_count).toBe(0);
  });

  it('soft-deletes matching message using sender/timestamp/body fallback when not default SMS app', async () => {
    const ts = 1_766_910_000_000;
    await sync.handleIncomingEvent(
      {
        address: '+91 98000 03333',
        body: 'Delete me from notification shade',
        timestampMs: ts,
        isDefaultHandler: false,
      },
      false
    );

    vi.mocked(notifMock.drainPendingActions).mockResolvedValueOnce({
      actions: [
        {
          type: 'delete',
          sender: '9800003333',
          timestampMs: ts,
          body: 'Delete me from notification shade',
        },
      ],
    });

    const applied = await sync.drainPendingNotificationActions();
    expect(applied).toBe(1);

    const rows = await db.query<{ is_deleted_local: number }>('SELECT is_deleted_local FROM sms_messages');
    expect(rows[0]?.is_deleted_local).toBe(1);
  });

  it('persists inline notification replies as outgoing SMS in SQLite', async () => {
    await sync.applyNotificationAction(
      {
        type: 'reply',
        sender: '+919800004444',
        body: 'On my way!',
        timestampMs: 1_766_911_000_000,
      },
      false
    );
    const rows = await db.query<{ direction: string; body: string }>(
      'SELECT direction, body FROM sms_messages'
    );
    expect(rows[0]).toEqual({ direction: 'outgoing', body: 'On my way!' });
  });

  it('persists conversation drafts, per-contact SIM memory, and in-chat case-insensitive search', async () => {
    await sync.handleIncomingEvent(
      {
        address: '+919800005555',
        body: 'Remember the Airport Gate number 12',
        timestampMs: 1_766_912_000_000,
        isDefaultHandler: false,
      },
      false
    );
    const convId = (await sync.resolveNotificationConversationId({ sender: '+919800005555' }))!;

    await sync.saveDraft(convId, 'Draft message text');
    await sync.setConversationDefaultSim(convId, 1, 7);

    const conv = (
      await db.query<{ draft_text: string; default_sub_id: number }>(
        'SELECT draft_text, default_sub_id FROM conversations WHERE id = ?',
        [convId]
      )
    )[0];
    expect(conv?.draft_text).toBe('Draft message text');
    expect(conv?.default_sub_id).toBe(7);

    const hits = await sync.searchConversationMessages(convId, 'airport gate');
    expect(hits.length).toBe(1);
  });

  it('soft-deletes only expired OTP messages during cleanupExpiredOtps', async () => {
    const oldTs = Date.now() - 10 * 86_400_000;
    const recentTs = Date.now() - 3_600_000;

    await sync.handleIncomingEvent(
      {
        address: 'VK-SBIOTP',
        body: '112233 is your OTP for login. Do not share.',
        timestampMs: oldTs,
        isDefaultHandler: false,
      },
      false
    );
    await sync.handleIncomingEvent(
      {
        address: 'VK-SBIOTP',
        body: '445566 is your OTP for login. Do not share.',
        timestampMs: recentTs,
        isDefaultHandler: false,
      },
      false
    );

    expect(await sync.countExpiredOtps(7)).toBe(1);
    expect(await sync.cleanupExpiredOtps(7)).toBe(1);
    expect(await sync.countExpiredOtps(7)).toBe(0);

    const active = await db.query<{ otp_code: string }>(
      'SELECT otp_code FROM sms_messages WHERE is_deleted_local = 0 AND otp_code IS NOT NULL'
    );
    expect(active.map((a) => a.otp_code)).toEqual(['445566']);
  });
});
