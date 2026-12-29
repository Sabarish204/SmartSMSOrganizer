import { Injectable, inject, signal } from '@angular/core';
import { Capacitor, PluginListenerHandle } from '@capacitor/core';
import {
  NOTIFICATION_PLUGIN,
  SMS_READER_PLUGIN,
  SMS_RECEIVER_PLUGIN,
  SMS_ROLE_PLUGIN,
} from '../native/native-plugins';
import type { IncomingSmsEvent, NotificationOpenTarget } from '../native/plugins.types';
import { CategoryId } from '../models/category.model';
import {
  BlockedSenderItem,
  ClassificationRuleItem,
  ConversationItem,
  ReminderItem,
  SmsMessageItem,
  TransactionItem,
  TransactionType,
} from '../models/sms.model';
import { CategoryDao } from '../../data-access/dao/category.dao';
import { ConversationDao } from '../../data-access/dao/conversation.dao';
import { DatabaseService } from '../../data-access/database/database.service';
import type {
  BlockedSenderRow,
  ClassificationRuleRow,
  ConversationRow,
  ReminderRow,
  SmsMessageRow,
  TransactionRow,
} from '../../data-access/models/db-entities';
import { SettingsRepository } from '../../data-access/repositories/settings.repository';
import { normalizeAddress } from '../../data-access/utils/dedup.util';
import { classifySms } from '../engines/classifier.engine';
import { SmartOrganizationService } from '../engines/smart-organization.service';
import { AppLoggerService } from './app-logger.service';
import { SyntheticDataService } from './synthetic-data.service';

export interface SyncResult {
  processed: number;
  inserted: number;
  duplicates: number;
}

const AVATAR_PALETTE = [
  '#2563eb',
  '#0ea5e9',
  '#10b981',
  '#8b5cf6',
  '#f97316',
  '#ec4899',
  '#6366f1',
  '#14b8a6',
];

const VALID_CATEGORIES = new Set<CategoryId>([
  'all',
  'personal',
  'banking',
  'transactions',
  'otp',
  'bills',
  'promotions',
  'offers',
  'travel',
  'business',
  'spam',
  'unknown',
]);

@Injectable({ providedIn: 'root' })
export class SmsSyncService {
  private readonly organizer = inject(SmartOrganizationService);
  private readonly categoryDao = inject(CategoryDao);
  private readonly convDao = inject(ConversationDao);
  private readonly settingsRepo = inject(SettingsRepository);
  private readonly db = inject(DatabaseService);
  private readonly store = inject(SyntheticDataService);
  private readonly logger = inject(AppLoggerService);
  private readonly reader = inject(SMS_READER_PLUGIN);
  private readonly receiver = inject(SMS_RECEIVER_PLUGIN);
  private readonly notifications = inject(NOTIFICATION_PLUGIN);
  private readonly smsRole = inject(SMS_ROLE_PLUGIN);

  readonly isSyncing = signal(false);
  readonly showSyncBanner = signal(false);
  readonly lastSyncAt = signal<number | null>(null);
  readonly lastError = signal<string | null>(null);
  readonly importedCount = signal(0);
  readonly syncTotal = signal(0);
  readonly syncLabel = signal('Syncing messages…');
  private listenerHandle: PluginListenerHandle | null = null;
  private lastResumeRefreshAt = 0;
  private readonly initialSyncFlagKey = 'smartsms.initial_sync_done_v1';

  private hasCompletedInitialSync(): boolean {
    try {
      return typeof localStorage !== 'undefined' && localStorage.getItem(this.initialSyncFlagKey) === '1';
    } catch {
      return false;
    }
  }

  private markInitialSyncDone(): void {
    try {
      localStorage.setItem(this.initialSyncFlagKey, '1');
    } catch {
      // ignore storage errors
    }
  }

  /**
   * Called once on native Android startup after SQLite initialization.
   * Shows the top sync banner ONLY on first-ever sync; subsequent launches sync silently.
   */
  async initializeAndSyncOnLaunch(): Promise<void> {
    if (!Capacitor.isNativePlatform()) return;
    this.store.clearForDeviceMode();

    try {
      await this.hydrateStoreFromDatabase();
    } catch {
      // Fresh DB may be empty on first launch.
    }

    const showBanner = !this.hasCompletedInitialSync();
    await this.requestPermissionsAndSync(10000, 250, showBanner);
  }

  /**
   * Requests SMS, Contacts, and Notification permissions, reads existing device SMS,
   * resolves contact names, persists organized records in SQLite, and refreshes UI state.
   */
  async requestPermissionsAndSync(
    maxMessages = 10000,
    pageSize = 250,
    showBanner = true
  ): Promise<SyncResult> {
    if (!Capacitor.isNativePlatform()) {
      return { processed: 0, inserted: 0, duplicates: 0 };
    }

    this.lastError.set(null);

    try {
      let perms = await this.reader.checkPermissions();
      if (perms.readSms !== 'granted' || perms.readContacts !== 'granted') {
        perms = await this.reader.requestPermissions();
      }

      const granted = perms.readSms === 'granted';
      this.store.readSmsPermission.set(granted ? 'granted' : 'denied');

      // Request notification permission (Android 13+) without blocking SMS import if denied.
      try {
        const notifStatus = await this.notifications.checkPermission();
        if (!notifStatus.granted) {
          await this.notifications.requestPermission();
        }
      } catch {
        // Optional notification prompt failure should not prevent SMS sync.
      }

      try {
        const role = await this.smsRole.getRoleStatus();
        this.store.isDefaultSmsApp.set(role.isDefaultSmsApp);
      } catch {
        this.store.isDefaultSmsApp.set(false);
      }

      if (!granted) {
        this.lastError.set(
          'SMS permission not granted. On Android 15/16 sideloaded apps, tap App Info → ⋮ Allow restricted settings → Permissions → SMS, or set as Default SMS App.'
        );
        return { processed: 0, inserted: 0, duplicates: 0 };
      }

      if (this.db.status() !== 'ready') {
        await this.db.initialize();
      }
      if (this.db.status() !== 'ready') {
        this.lastError.set(
          `Local database unavailable (${this.db.lastError() ?? 'unknown error'}).`
        );
        return { processed: 0, inserted: 0, duplicates: 0 };
      }

      const result = await this.importSystemMessages(maxMessages, pageSize, showBanner);
      const resolvedConvIds = await this.syncContactNames();
      const ranFullReclass = await this.reclassifyExistingMessagesOnce();
      if (!ranFullReclass && resolvedConvIds.length > 0) {
        await this.reclassifyConversations(resolvedConvIds);
      }
      this.markInitialSyncDone();
      this.lastResumeRefreshAt = Date.now();
      await this.hydrateStoreFromDatabase();
      return result;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.lastError.set(`Sync error: ${msg}`);
      this.logger.error('SmsSync', 'Permission or sync error', 'SMS_SYNC_ERROR');
      return { processed: 0, inserted: 0, duplicates: 0 };
    }
  }

  /**
   * Silently checks for recent SMS when returning to the app (no flashing top loader),
   * rate-limited to protect battery and avoid unnecessary re-hydration.
   */
  async refreshOnResume(minIntervalMs = 60_000): Promise<void> {
    if (!Capacitor.isNativePlatform() || this.isSyncing()) return;
    const now = Date.now();
    if (now - this.lastResumeRefreshAt < minIntervalMs) return;

    try {
      const perms = await this.reader.checkPermissions();
      const granted = perms.readSms === 'granted';
      this.store.readSmsPermission.set(granted ? 'granted' : 'denied');
      if (!granted || this.db.status() !== 'ready') return;

      this.lastResumeRefreshAt = now;
      const result = await this.importSystemMessages(200, 100, false);
      const resolvedConvIds = await this.syncContactNames();
      if (resolvedConvIds.length > 0) {
        await this.reclassifyConversations(resolvedConvIds);
      }
      if (result.inserted > 0 || resolvedConvIds.length > 0) {
        await this.hydrateStoreFromDatabase();
      }
    } catch {
      this.logger.error('SmsSync', 'Resume refresh failed', 'SMS_RESUME_ERROR');
    }
  }

  /**
   * Marks a conversation as read in UI state, local SQLite, and (when Default SMS App)
   * Android's system SMS provider so background sync never flips read threads back to unread.
   */
  async markConversationRead(conversationId: number): Promise<void> {
    this.store.markConversationRead(conversationId);
    if (this.db.status() !== 'ready') return;

    try {
      const now = Date.now();
      await this.db.run(
        'UPDATE sms_messages SET is_read = 1, updated_at = ? WHERE conversation_id = ? AND is_read = 0',
        [now, conversationId]
      );
      await this.convDao.recalculateStats(conversationId);

      if (Capacitor.isNativePlatform() && this.store.isDefaultSmsApp()) {
        const conv = await this.convDao.findById(conversationId);
        if (conv?.system_thread_id) {
          try {
            await this.reader.markThreadRead({ threadId: conv.system_thread_id, isRead: true });
          } catch {
            // Non-default SMS app cannot mutate system provider; SQLite stays authoritative locally.
          }
        }
      }
    } catch {
      // Keep UI read state applied.
    }
  }

  /**
   * Marks every conversation read in UI state and local SQLite permanently.
   */
  async markAllConversationsRead(): Promise<void> {
    this.store.markAllRead();
    if (this.db.status() !== 'ready') return;

    try {
      const now = Date.now();
      await this.db.run('UPDATE sms_messages SET is_read = 1, updated_at = ? WHERE is_read = 0', [
        now,
      ]);
      await this.db.run('UPDATE conversations SET unread_count = 0, updated_at = ?', [now]);
    } catch {
      // Keep UI state applied.
    }
  }

  async requestDefaultSmsRole(): Promise<boolean> {
    if (!Capacitor.isNativePlatform()) return false;
    try {
      const res = await this.smsRole.requestDefaultSmsRole();
      this.store.isDefaultSmsApp.set(res.granted);
      if (res.granted) {
        await this.requestPermissionsAndSync();
      }
      return res.granted;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.lastError.set(`Default SMS prompt failed: ${msg}`);
      return false;
    }
  }

  async openDefaultAppsSettings(): Promise<void> {
    await this.smsRole.openDefaultAppsSettings();
  }

  async openAppSettings(): Promise<void> {
    await this.smsRole.openAppSettings();
  }

  async refreshStatus(): Promise<void> {
    if (!Capacitor.isNativePlatform()) return;
    try {
      const perms = await this.reader.checkPermissions();
      this.store.readSmsPermission.set(perms.readSms === 'granted' ? 'granted' : 'denied');
    } catch {
      // ignore
    }
    try {
      const role = await this.smsRole.getRoleStatus();
      this.store.isDefaultSmsApp.set(role.isDefaultSmsApp);
    } catch {
      // ignore
    }
  }

  async startLiveListener(): Promise<void> {
    if (!Capacitor.isNativePlatform() || this.listenerHandle) return;
    await this.notifications.ensureChannels();
    await this.receiver.startListening();
    this.listenerHandle = await this.receiver.addListener('smsReceived', (event) => {
      void this.handleIncomingEvent(event, true);
    });
    await this.drainHeadlessEvents();
  }

  async stopLiveListener(): Promise<void> {
    if (!this.listenerHandle) return;
    await this.listenerHandle.remove();
    this.listenerHandle = null;
    await this.receiver.stopListening();
  }

  async drainHeadlessEvents(): Promise<SyncResult> {
    const { events } = await this.receiver.drainPendingEvents();
    let inserted = 0;
    let duplicates = 0;

    for (const event of events) {
      const outcome = await this.handleIncomingEvent(event, false);
      if (outcome.duplicate) duplicates += 1;
      else if (outcome.messageId !== null) inserted += 1;
    }

    if (events.length > 0) {
      this.lastSyncAt.set(Date.now());
      if (Capacitor.isNativePlatform() && inserted > 0) {
        await this.hydrateStoreFromDatabase();
      }
      this.logger.info('SmsSync', 'Drained headless SMS buffer', {
        processed: events.length,
        inserted,
        duplicates,
      });
    }

    return { processed: events.length, inserted, duplicates };
  }

  async importSystemMessages(
    maxMessages = 10000,
    pageSize = 250,
    showBanner = true
  ): Promise<SyncResult> {
    if (this.isSyncing()) return { processed: 0, inserted: 0, duplicates: 0 };
    this.isSyncing.set(true);
    this.showSyncBanner.set(showBanner);
    this.syncLabel.set(maxMessages <= 500 ? 'Checking for new messages…' : 'Synchronizing messages…');
    this.importedCount.set(0);
    this.syncTotal.set(0);

    let processed = 0;
    let inserted = 0;
    let duplicates = 0;

    try {
      const perms = await this.reader.checkPermissions();
      if (perms.readSms !== 'granted') {
        return { processed: 0, inserted: 0, duplicates: 0 };
      }

      let offset = 0;
      let hasMore = true;

      while (hasMore && processed < maxMessages) {
        const batch = await this.reader.getMessages({ limit: pageSize, offset });
        if (batch.totalCount > 0) {
          this.syncTotal.set(Math.min(batch.totalCount, maxMessages));
        }
        for (const msg of batch.messages) {
          const outcome = await this.organizer.classifyAndIngest({
            systemSmsId: msg.systemId,
            systemThreadId: msg.threadId,
            address: msg.address,
            body: msg.body,
            direction: msg.direction,
            status: msg.status,
            simSubId: msg.subId ?? null,
            timestampMs: msg.timestampMs,
            dateSentMs: msg.dateSentMs ?? null,
            isRead: msg.isRead,
          });
          processed += 1;
          if (outcome.duplicate) duplicates += 1;
          else if (outcome.messageId !== null) inserted += 1;
        }
        hasMore = batch.hasMore;
        offset += batch.messages.length;
        this.importedCount.set(processed);

        // Hydrate early after first batch so user sees real messages immediately.
        if (
          Capacitor.isNativePlatform() &&
          processed <= pageSize &&
          processed > 0 &&
          (showBanner || inserted > 0)
        ) {
          await this.hydrateStoreFromDatabase();
        }
        if (batch.messages.length === 0) break;
      }

      this.lastSyncAt.set(Date.now());
      this.logger.info('SmsSync', 'System import completed', { processed, inserted, duplicates });
    } finally {
      this.isSyncing.set(false);
      this.showSyncBanner.set(false);
      this.syncTotal.set(0);
    }

    return { processed, inserted, duplicates };
  }

  async handleIncomingEvent(
    event: IncomingSmsEvent,
    notifyUser: boolean
  ): Promise<{ messageId: number | null; duplicate: boolean }> {
    const result = await this.organizer.classifyAndIngest({
      systemSmsId: event.systemId ?? null,
      systemThreadId: event.threadId ?? null,
      address: event.address,
      body: event.body,
      direction: 'incoming',
      status: 'received',
      simSubId: event.subId ?? null,
      timestampMs: event.timestampMs,
      isRead: false,
    });

    if (Capacitor.isNativePlatform() && !result.duplicate && result.messageId !== null) {
      await this.hydrateStoreFromDatabase();
    }

    if (notifyUser && !result.duplicate && result.messageId !== null) {
      const cat = await this.categoryDao.findById(result.classification.categoryId);
      const allowed = cat ? cat.notifications_enabled === 1 : true;
      if (allowed) {
        let localConvId = result.messageId;
        if (this.db.status() === 'ready') {
          try {
            const rows = await this.db.query<{ conversation_id: number }>(
              'SELECT conversation_id FROM sms_messages WHERE id = ?',
              [result.messageId]
            );
            if (rows[0]?.conversation_id) localConvId = rows[0].conversation_id;
          } catch {
            // fallback to messageId
          }
        }
        const preview = event.body.length > 140 ? event.body.slice(0, 140) + '…' : event.body;
        await this.notifications.showSmsNotification({
          notificationId: result.messageId,
          conversationId: localConvId,
          sender: event.address,
          preview,
          categoryId: result.classification.categoryId,
          otpCode: result.classification.otp?.otpCode,
        });
      }
    }

    return { messageId: result.messageId, duplicate: result.duplicate };
  }

  /**
   * Resolves a tapped notification (which may carry Android's sender address,
   * system thread_id, or local SQLite conversations.id) to our local conversation row ID.
   */
  async resolveNotificationConversationId(target: NotificationOpenTarget): Promise<number | null> {
    if (this.db.status() === 'ready') {
      try {
        await this.drainHeadlessEvents();
      } catch {
        // Continue with lookup even if drain had nothing or failed.
      }
    }

    let convId = await this.lookupConversationForTarget(target);
    if (convId !== null) {
      await this.hydrateStoreFromDatabase();
      return convId;
    }

    if (Capacitor.isNativePlatform() && this.db.status() === 'ready') {
      try {
        await this.importSystemMessages(50, 50, false);
        await this.hydrateStoreFromDatabase();
        convId = await this.lookupConversationForTarget(target);
      } catch {
        // ignore fallback sync errors
      }
    }

    return convId;
  }

  private async lookupConversationForTarget(
    target: NotificationOpenTarget
  ): Promise<number | null> {
    const cleanSender = target.sender?.trim() ?? '';
    const normSender = cleanSender ? normalizeAddress(cleanSender) : '';
    const digitsOnly = cleanSender.replace(/\D/g, '');
    const last10 = digitsOnly.length >= 10 ? digitsOnly.slice(-10) : '';

    if (this.db.status() === 'ready') {
      if (normSender) {
        const byNorm = await this.db.query<{ id: number }>(
          'SELECT id FROM conversations WHERE sender_normalized = ? LIMIT 1',
          [normSender]
        );
        if (byNorm[0]?.id) return byNorm[0].id;
      }
      if (last10) {
        const byDigits = await this.db.query<{ id: number; sender_address: string }>(
          'SELECT id, sender_address FROM conversations LIMIT 1000'
        );
        const match = byDigits.find((c) => {
          const d = c.sender_address.replace(/\D/g, '');
          return d.length >= 10 && d.slice(-10) === last10;
        });
        if (match) return match.id;
      }
      if (target.conversationId && target.conversationId > 0) {
        const byId = await this.db.query<{ id: number }>(
          'SELECT id FROM conversations WHERE id = ? OR system_thread_id = ? LIMIT 1',
          [target.conversationId, target.conversationId]
        );
        if (byId[0]?.id) return byId[0].id;
      }
    }

    const inMem = this.store.conversations();
    if (normSender) {
      const memMatch = inMem.find((c) => {
        if (normalizeAddress(c.senderAddress) === normSender) return true;
        if (last10) {
          const d = c.senderAddress.replace(/\D/g, '');
          return d.length >= 10 && d.slice(-10) === last10;
        }
        return false;
      });
      if (memMatch) return memMatch.id;
    }
    if (target.conversationId && target.conversationId > 0) {
      const memById = inMem.find((c) => c.id === target.conversationId);
      if (memById) return memById.id;
    }
    return null;
  }

  async hydrateStoreFromDatabase(): Promise<void> {
    if (this.db.status() !== 'ready') return;

    const [convRows, msgRows, txRows, remRows, blockedRows, ruleRows, starredRows] =
      await Promise.all([
        this.db.query<ConversationRow>(
          'SELECT * FROM conversations ORDER BY is_pinned DESC, last_message_at DESC LIMIT 1000'
        ),
        this.db.query<SmsMessageRow>(
          'SELECT * FROM sms_messages WHERE is_deleted_local = 0 ORDER BY timestamp_ms DESC LIMIT 10000'
        ),
        this.db.query<TransactionRow>(
          'SELECT * FROM transactions ORDER BY tx_timestamp_ms DESC LIMIT 2000'
        ),
        this.db.query<ReminderRow>('SELECT * FROM reminders ORDER BY due_at_ms ASC LIMIT 500'),
        this.db.query<BlockedSenderRow>('SELECT * FROM blocked_senders ORDER BY blocked_at DESC'),
        this.db.query<ClassificationRuleRow>(
          'SELECT * FROM classification_rules ORDER BY priority DESC'
        ),
        this.db.query<{ message_id: number }>('SELECT message_id FROM starred_messages'),
      ]);

    const starredIds = new Set(starredRows.map((r) => r.message_id));
    const msgToConv = new Map<number, number>();
    const msgToTx = new Map<number, number>();

    for (const m of msgRows) msgToConv.set(m.id, m.conversation_id);
    for (const t of txRows) msgToTx.set(t.message_id, t.id);

    const conversations: ConversationItem[] = convRows.map((c) => {
      const displayName = c.display_name?.trim() || c.sender_address;
      const cat = normalizeCategory(c.primary_category_id);
      return {
        id: c.id,
        senderAddress: c.sender_address,
        displayName,
        initials: makeInitials(displayName),
        avatarColor: pickAvatarColor(displayName),
        primaryCategoryId: cat,
        lastMessagePreview: c.last_message_preview ?? '',
        lastMessageAt: c.last_message_at,
        unreadCount: c.unread_count,
        messageCount: c.message_count,
        isPinned: c.is_pinned === 1,
        isArchived: c.is_archived === 1,
        isMuted: c.is_muted === 1,
        isBlocked: c.is_blocked === 1,
        isImportant: cat === 'banking' || cat === 'transactions' || cat === 'otp' || cat === 'bills' || c.is_pinned === 1,
        defaultSimSlot: c.default_sub_id && c.default_sub_id > 1 ? 1 : 0,
      };
    });

    const messages: SmsMessageItem[] = msgRows.map((m) => ({
      id: m.id,
      conversationId: m.conversation_id,
      address: m.address,
      body: m.body,
      direction: m.direction,
      timestampMs: m.timestamp_ms,
      isRead: m.is_read === 1,
      isStarred: starredIds.has(m.id),
      categoryId: normalizeCategory(m.category_id),
      categorySource:
        m.category_source === 'manual'
          ? 'manual'
          : m.category_source === 'user_rule'
            ? 'user_rule'
            : 'rule',
      simSlot: m.sim_slot_index === 1 ? 1 : 0,
      simLabel: m.sim_slot_index === 1 ? 'SIM 2' : 'SIM 1',
      status:
        m.status === 'sent' || m.status === 'delivered' || m.status === 'failed'
          ? m.status
          : 'received',
      otpCode: m.otp_code ?? undefined,
      transactionId: msgToTx.get(m.id),
    }));

    const transactions: TransactionItem[] = txRows.map((t) => ({
      id: t.id,
      messageId: t.message_id,
      conversationId: msgToConv.get(t.message_id) ?? 0,
      txType: normalizeTxType(t.tx_type),
      amountMinor: t.amount_minor,
      currency: 'INR',
      bankName: t.bank_name ?? 'Bank / UPI',
      accountLast4: t.account_last4 ?? '••••',
      merchant: t.merchant ?? t.bank_name ?? 'Transaction',
      referenceNo: t.reference_no ?? undefined,
      balanceMinor: t.balance_minor ?? undefined,
      timestampMs: t.tx_timestamp_ms,
      confidence: t.confidence,
      isAmbiguous: t.is_ambiguous === 1,
      isManualOverride: t.is_manual_override === 1,
      categoryTag: t.tx_type === 'bill_due' ? 'Bills' : 'Banking',
    }));

    const reminders: ReminderItem[] = remRows.map((r) => ({
      id: r.id,
      title: r.title,
      description: r.description ?? '',
      type: r.reminder_type,
      dueAtMs: r.snoozed_until_ms ?? r.due_at_ms,
      recurrence: parseRecurrence(r.recurrence_rule),
      status: r.status === 'completed' || r.status === 'snoozed' ? r.status : 'pending',
      amountMinor: r.amount_minor ?? undefined,
      linkedMessageId: r.message_id ?? undefined,
    }));

    const blockedSenders: BlockedSenderItem[] = blockedRows.map((b) => ({
      id: b.id,
      address: b.address_raw,
      reason: b.reason ?? 'Blocked sender',
      blockedAtMs: b.blocked_at,
    }));

    const rules: ClassificationRuleItem[] = ruleRows.map((r) => ({
      id: r.id,
      name: r.name,
      matchField: r.match_field,
      matchType: r.match_type,
      pattern: r.pattern,
      targetCategoryId: normalizeCategory(r.target_category_id),
      isEnabled: r.is_enabled === 1,
      hitCount: r.hit_count,
    }));

    this.store.hydrateDeviceData({
      conversations,
      messages,
      transactions,
      reminders,
      blockedSenders,
      rules,
    });
  }

  private async syncContactNames(): Promise<number[]> {
    const resolvedConvIds: number[] = [];
    try {
      const perms = await this.reader.checkPermissions();
      if (perms.readContacts !== 'granted') return resolvedConvIds;

      const rows = await this.db.query<{ id: number; sender_address: string }>(
        `SELECT id, sender_address FROM conversations
         WHERE (display_name IS NULL OR display_name = '')
         LIMIT 1000`
      );
      if (rows.length === 0) return resolvedConvIds;

      const addresses = Array.from(new Set(rows.map((r) => r.sender_address)));
      const { contacts } = await this.reader.resolveContacts({ phoneNumbers: addresses });

      for (const row of rows) {
        const match = contacts[row.sender_address];
        if (match?.displayName) {
          await this.db.run('UPDATE conversations SET display_name = ? WHERE id = ?', [
            match.displayName,
            row.id,
          ]);
          resolvedConvIds.push(row.id);
        }
      }
    } catch {
      // Optional contact enrichment failure should never block inbox hydration.
    }
    return resolvedConvIds;
  }

  private async reclassifyExistingMessagesOnce(): Promise<boolean> {
    const FLAG_KEY = 'smartsms.reclass_v2_2';
    try {
      if (typeof localStorage !== 'undefined' && localStorage.getItem(FLAG_KEY) === '1') {
        return false;
      }
    } catch {
      // If storage is unavailable, avoid repeating full reclass endlessly.
      return false;
    }

    try {
      const convRows = await this.db.query<{ id: number; sender_address: string; display_name: string | null }>(
        'SELECT id, sender_address, display_name FROM conversations'
      );
      const convIds = convRows.map((c) => c.id);
      if (convIds.length > 0) {
        await this.reclassifyConversations(convIds, convRows);
      }
      try {
        localStorage.setItem(FLAG_KEY, '1');
      } catch {
        // ignore storage quota errors
      }
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Re-runs all enabled custom rules + built-in offline rules across every non-manual SMS
   * in SQLite and refreshes the in-memory store. Shows the top sync bar while running.
   */
  async reclassifyAllNonManual(): Promise<number> {
    if (!Capacitor.isNativePlatform() || this.db.status() !== 'ready') return 0;
    this.isSyncing.set(true);
    this.showSyncBanner.set(true);
    this.syncLabel.set('Applying message rules…');
    this.syncTotal.set(0);
    this.importedCount.set(0);
    try {
      const convRows = await this.db.query<{ id: number; sender_address: string; display_name: string | null }>(
        'SELECT id, sender_address, display_name FROM conversations'
      );
      const convIds = convRows.map((c) => c.id);
      const updated = convIds.length > 0 ? await this.reclassifyConversations(convIds, convRows) : 0;
      await this.hydrateStoreFromDatabase();
      return updated;
    } finally {
      this.isSyncing.set(false);
      this.showSyncBanner.set(false);
    }
  }

  private async reclassifyConversations(
    conversationIds: number[],
    preloadedConvs?: { id: number; sender_address: string; display_name: string | null }[]
  ): Promise<number> {
    if (conversationIds.length === 0) return 0;

    const [blockedList, userRules] = await Promise.all([
      this.settingsRepo.getBlockedSenders(),
      this.settingsRepo.getEnabledRules(),
    ]);
    const blockedSet = new Set(blockedList.map((b) => b.address_normalized));

    const CHUNK = 200;
    const savedContactMap = new Map<number, boolean>();
    const allConvs =
      preloadedConvs ??
      (await this.loadConversationChunks(conversationIds, CHUNK));
    for (const c of allConvs) {
      const name = c.display_name?.trim() ?? '';
      const isSaved = name.length > 0 && name !== c.sender_address.trim();
      savedContactMap.set(c.id, isSaved);
    }

    const msgRows: {
      id: number;
      conversation_id: number;
      address: string;
      body: string;
      category_id: string;
    }[] = [];
    for (let i = 0; i < conversationIds.length; i += CHUNK) {
      const slice = conversationIds.slice(i, i + CHUNK);
      const batch = await this.db.query<{
        id: number;
        conversation_id: number;
        address: string;
        body: string;
        category_id: string;
      }>(
        `SELECT id, conversation_id, address, body, category_id
         FROM sms_messages
         WHERE is_deleted_local = 0
           AND category_source != 'manual'
           AND conversation_id IN (${slice.map(() => '?').join(',')})`,
        slice
      );
      msgRows.push(...batch);
    }

    const affectedConvs = new Set<number>();
    let updatedCount = 0;
    const now = Date.now();
    for (const m of msgRows) {
      const result = classifySms(m.address, m.body, {
        blockedSenders: blockedSet,
        userRules,
        isSavedContact: savedContactMap.get(m.conversation_id) ?? false,
      });
      if (result.categoryId !== m.category_id) {
        await this.db.run(
          `UPDATE sms_messages
           SET category_id = ?, category_source = ?, classification_score = ?, matched_rule_id = ?, updated_at = ?
           WHERE id = ?`,
          [result.categoryId, result.source, result.score, result.matchedRuleId, now, m.id]
        );
        affectedConvs.add(m.conversation_id);
        updatedCount += 1;
      }
    }

    for (const convId of affectedConvs) {
      await this.convDao.recalculateStats(convId);
    }
    return updatedCount;
  }

  private async loadConversationChunks(
    conversationIds: number[],
    chunkSize: number
  ): Promise<{ id: number; sender_address: string; display_name: string | null }[]> {
    const out: { id: number; sender_address: string; display_name: string | null }[] = [];
    for (let i = 0; i < conversationIds.length; i += chunkSize) {
      const slice = conversationIds.slice(i, i + chunkSize);
      const batch = await this.db.query<{
        id: number;
        sender_address: string;
        display_name: string | null;
      }>(
        `SELECT id, sender_address, display_name FROM conversations WHERE id IN (${slice.map(() => '?').join(',')})`,
        slice
      );
      out.push(...batch);
    }
    return out;
  }
}

function normalizeCategory(raw: string): CategoryId {
  return VALID_CATEGORIES.has(raw as CategoryId) ? (raw as CategoryId) : 'unknown';
}

function normalizeTxType(raw: string): TransactionType {
  if (raw === 'debit' || raw === 'credit' || raw === 'refund' || raw === 'bill_due') {
    return raw;
  }
  return 'debit';
}

function parseRecurrence(raw: string | null): ReminderItem['recurrence'] {
  if (raw === 'daily' || raw === 'weekly' || raw === 'monthly' || raw === 'yearly') {
    return raw;
  }
  return undefined;
}

function makeInitials(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9\s]/g, ' ').trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '#';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function pickAvatarColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length];
}
