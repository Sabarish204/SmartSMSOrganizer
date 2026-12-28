import { Injectable, inject } from '@angular/core';
import { CategoryId } from '../../core/models/category.model';
import { BlockedSenderDao } from '../dao/blocked-sender.dao';
import { ConversationDao, ConversationFilterOptions } from '../dao/conversation.dao';
import { InsertSmsInput, SmsMessageDao } from '../dao/sms-message.dao';
import { StarredMessageDao } from '../dao/starred-message.dao';
import { DatabaseService } from '../database/database.service';
import {
  CategorySourceDb,
  ConversationRow,
  PageQuery,
  PageResult,
  SmsDirectionDb,
  SmsMessageRow,
  SmsStatusDb,
} from '../models/db-entities';
import { computeDedupHash, normalizeAddress } from '../utils/dedup.util';

export interface IngestSmsRequest {
  systemSmsId?: number | null;
  systemThreadId?: number | null;
  address: string;
  body: string;
  direction: SmsDirectionDb;
  status: SmsStatusDb;
  simSubId?: number | null;
  simSlotIndex?: number | null;
  timestampMs: number;
  dateSentMs?: number | null;
  isRead: boolean;
  categoryId?: CategoryId;
  categorySource?: CategorySourceDb;
  otpCode?: string | null;
}

export interface IngestBatchResult {
  inserted: number;
  skipped: number;
  affectedConversationIds: number[];
}

@Injectable({ providedIn: 'root' })
export class SmsRepository {
  private readonly db = inject(DatabaseService);
  private readonly conversations = inject(ConversationDao);
  private readonly messages = inject(SmsMessageDao);
  private readonly starred = inject(StarredMessageDao);
  private readonly blocked = inject(BlockedSenderDao);

  async ingestMessage(req: IngestSmsRequest): Promise<{ id: number | null; duplicate: boolean }> {
    const dedupHash = await computeDedupHash(req.address, req.direction, req.timestampMs, req.body);
    const senderNormalized = normalizeAddress(req.address);
    const isBlocked = await this.blocked.isBlocked(req.address);

    return this.db.inTransaction(async () => {
      const convId = await this.conversations.upsertForSender({
        senderAddress: req.address,
        senderNormalized,
        systemThreadId: req.systemThreadId ?? null,
        primaryCategoryId: isBlocked ? 'spam' : (req.categoryId ?? 'unknown'),
        defaultSubId: req.simSubId ?? null,
      });

      const insertedId = await this.messages.insertIgnoreDuplicate({
        systemSmsId: req.systemSmsId ?? null,
        conversationId: convId,
        dedupHash,
        address: req.address,
        addressNormalized: senderNormalized,
        body: req.body,
        direction: req.direction,
        status: req.status,
        simSubId: req.simSubId ?? null,
        simSlotIndex: req.simSlotIndex ?? null,
        timestampMs: req.timestampMs,
        dateSentMs: req.dateSentMs ?? null,
        isRead: req.isRead,
        categoryId: isBlocked ? 'spam' : (req.categoryId ?? 'unknown'),
        categorySource: req.categorySource ?? 'default',
        otpCode: req.otpCode ?? null,
      });

      if (insertedId === null) {
        return { id: null, duplicate: true };
      }

      if (isBlocked) {
        await this.conversations.setFlag(convId, 'is_blocked', true);
      }
      await this.conversations.recalculateStats(convId);
      return { id: insertedId, duplicate: false };
    });
  }

  async ingestBatch(requests: readonly IngestSmsRequest[]): Promise<IngestBatchResult> {
    if (requests.length === 0) {
      return { inserted: 0, skipped: 0, affectedConversationIds: [] };
    }

    // Precompute hashes outside the write transaction to minimize lock hold time.
    const prepared = await Promise.all(
      requests.map(async (req) => ({
        req,
        norm: normalizeAddress(req.address),
        hash: await computeDedupHash(req.address, req.direction, req.timestampMs, req.body),
      }))
    );

    return this.db.inTransaction(async () => {
      const before = await this.messages.getTotalCount();
      const convCache = new Map<string, number>();
      const batchInputs: InsertSmsInput[] = [];

      for (const item of prepared) {
        let convId = convCache.get(item.norm);
        if (convId === undefined) {
          convId = await this.conversations.upsertForSender({
            senderAddress: item.req.address,
            senderNormalized: item.norm,
            systemThreadId: item.req.systemThreadId ?? null,
            primaryCategoryId: item.req.categoryId ?? 'unknown',
            defaultSubId: item.req.simSubId ?? null,
          });
          convCache.set(item.norm, convId);
        }

        batchInputs.push({
          systemSmsId: item.req.systemSmsId ?? null,
          conversationId: convId,
          dedupHash: item.hash,
          address: item.req.address,
          addressNormalized: item.norm,
          body: item.req.body,
          direction: item.req.direction,
          status: item.req.status,
          simSubId: item.req.simSubId ?? null,
          simSlotIndex: item.req.simSlotIndex ?? null,
          timestampMs: item.req.timestampMs,
          dateSentMs: item.req.dateSentMs ?? null,
          isRead: item.req.isRead,
          categoryId: item.req.categoryId ?? 'unknown',
          categorySource: item.req.categorySource ?? 'default',
          otpCode: item.req.otpCode ?? null,
        });
      }

      await this.messages.batchInsertIgnoreDuplicates(batchInputs);

      const affectedConversationIds = Array.from(convCache.values());
      for (const convId of affectedConversationIds) {
        await this.conversations.recalculateStats(convId);
      }

      const after = await this.messages.getTotalCount();
      const inserted = after - before;
      return {
        inserted,
        skipped: requests.length - inserted,
        affectedConversationIds,
      };
    });
  }

  getConversationsPage(
    page: PageQuery,
    options?: ConversationFilterOptions
  ): Promise<PageResult<ConversationRow>> {
    return this.conversations.findPage(page, options);
  }

  getMessagesPage(conversationId: number, page: PageQuery): Promise<PageResult<SmsMessageRow>> {
    return this.messages.findByConversationPage(conversationId, page);
  }

  searchMessages(query: string, limit = 50, offset = 0): Promise<SmsMessageRow[]> {
    return this.messages.search(query, limit, offset);
  }

  async markConversationRead(conversationId: number, isRead = true): Promise<void> {
    await this.db.inTransaction(async () => {
      await this.messages.markConversationRead(conversationId, isRead);
      await this.conversations.recalculateStats(conversationId);
    });
  }

  async toggleStar(message: SmsMessageRow): Promise<boolean> {
    const already = await this.starred.isStarred(message.id);
    if (already) {
      await this.starred.unstar(message.id);
      return false;
    }
    await this.starred.star(message.id, message.dedup_hash);
    return true;
  }

  async overrideCategory(messageId: number, conversationId: number, categoryId: CategoryId): Promise<void> {
    await this.db.inTransaction(async () => {
      await this.messages.updateCategory(messageId, categoryId, 'manual', 1, null);
      await this.conversations.recalculateStats(conversationId);
    });
  }

  async blockSender(address: string, reason?: string): Promise<void> {
    const norm = normalizeAddress(address);
    await this.db.inTransaction(async () => {
      await this.blocked.block(address, reason ?? null);
      const conv = await this.conversations.findByNormalizedSender(norm);
      if (conv) {
        await this.conversations.setFlag(conv.id, 'is_blocked', true);
      }
    });
  }

  getRecentOtps(limit = 50): Promise<SmsMessageRow[]> {
    return this.messages.findRecentOtps(limit);
  }
}
