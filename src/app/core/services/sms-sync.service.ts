import { Injectable, inject, signal } from '@angular/core';
import { Capacitor, PluginListenerHandle } from '@capacitor/core';
import {
  NOTIFICATION_PLUGIN,
  SMS_READER_PLUGIN,
  SMS_RECEIVER_PLUGIN,
} from '../native/native-plugins';
import type { IncomingSmsEvent } from '../native/plugins.types';
import { CategoryDao } from '../../data-access/dao/category.dao';
import { SmartOrganizationService } from '../engines/smart-organization.service';
import { AppLoggerService } from './app-logger.service';

export interface SyncResult {
  processed: number;
  inserted: number;
  duplicates: number;
}

@Injectable({ providedIn: 'root' })
export class SmsSyncService {
  private readonly organizer = inject(SmartOrganizationService);
  private readonly categoryDao = inject(CategoryDao);
  private readonly logger = inject(AppLoggerService);
  private readonly reader = inject(SMS_READER_PLUGIN);
  private readonly receiver = inject(SMS_RECEIVER_PLUGIN);
  private readonly notifications = inject(NOTIFICATION_PLUGIN);

  readonly isSyncing = signal(false);
  readonly lastSyncAt = signal<number | null>(null);
  private listenerHandle: PluginListenerHandle | null = null;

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
      this.logger.info('SmsSync', 'Drained headless SMS buffer', {
        processed: events.length,
        inserted,
        duplicates,
      });
    }

    return { processed: events.length, inserted, duplicates };
  }

  async importSystemMessages(maxMessages = 500, pageSize = 100): Promise<SyncResult> {
    if (this.isSyncing()) return { processed: 0, inserted: 0, duplicates: 0 };
    this.isSyncing.set(true);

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
        if (batch.messages.length === 0) break;
      }

      this.lastSyncAt.set(Date.now());
      this.logger.info('SmsSync', 'System import completed', { processed, inserted, duplicates });
    } finally {
      this.isSyncing.set(false);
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

    if (notifyUser && !result.duplicate && result.messageId !== null) {
      const cat = await this.categoryDao.findById(result.classification.categoryId);
      const allowed = cat ? cat.notifications_enabled === 1 : true;
      if (allowed) {
        const preview = event.body.length > 140 ? event.body.slice(0, 140) + '…' : event.body;
        await this.notifications.showSmsNotification({
          notificationId: result.messageId,
          conversationId: event.threadId ?? result.messageId,
          sender: event.address,
          preview,
          categoryId: result.classification.categoryId,
          otpCode: result.classification.otp?.otpCode,
        });
      }
    }

    return { messageId: result.messageId, duplicate: result.duplicate };
  }
}
