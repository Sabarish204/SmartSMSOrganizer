import { Injectable, inject } from '@angular/core';
import { BatchStatement } from '../database/database-driver';
import { DatabaseService } from '../database/database.service';
import {
  CategorySourceDb,
  PageQuery,
  PageResult,
  SmsDirectionDb,
  SmsMessageRow,
  SmsStatusDb,
} from '../models/db-entities';
import { escapeLikePattern, sanitizeFtsQuery } from '../utils/dedup.util';

export interface InsertSmsInput {
  systemSmsId?: number | null;
  conversationId: number;
  dedupHash: string;
  address: string;
  addressNormalized: string;
  body: string;
  direction: SmsDirectionDb;
  status: SmsStatusDb;
  simSubId?: number | null;
  simSlotIndex?: number | null;
  timestampMs: number;
  dateSentMs?: number | null;
  isRead: boolean;
  isSeen?: boolean;
  categoryId: string;
  categorySource: CategorySourceDb;
  classificationScore?: number;
  matchedRuleId?: string | null;
  otpCode?: string | null;
  otpExpiresAt?: number | null;
  hasTransaction?: boolean;
}

@Injectable({ providedIn: 'root' })
export class SmsMessageDao {
  private readonly db = inject(DatabaseService);

  async insertIgnoreDuplicate(input: InsertSmsInput): Promise<number | null> {
    const now = Date.now();
    const res = await this.db.run(
      `INSERT OR IGNORE INTO sms_messages (
        system_sms_id, conversation_id, dedup_hash, address, address_normalized,
        body, direction, status, sim_sub_id, sim_slot_index, timestamp_ms, date_sent_ms,
        is_read, is_seen, is_deleted_local, category_id, category_source,
        classification_score, matched_rule_id, otp_code, otp_expires_at,
        has_transaction, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.systemSmsId ?? null,
        input.conversationId,
        input.dedupHash,
        input.address,
        input.addressNormalized,
        input.body,
        input.direction,
        input.status,
        input.simSubId ?? null,
        input.simSlotIndex ?? null,
        input.timestampMs,
        input.dateSentMs ?? null,
        input.isRead ? 1 : 0,
        input.isSeen ? 1 : 0,
        input.categoryId,
        input.categorySource,
        input.classificationScore ?? 0,
        input.matchedRuleId ?? null,
        input.otpCode ?? null,
        input.otpExpiresAt ?? null,
        input.hasTransaction ? 1 : 0,
        now,
        now,
      ]
    );
    return res.changes > 0 ? res.lastInsertId : null;
  }

  async batchInsertIgnoreDuplicates(inputs: readonly InsertSmsInput[]): Promise<void> {
    if (inputs.length === 0) return;
    const now = Date.now();
    const statements: BatchStatement[] = inputs.map((input) => ({
      sql: `INSERT OR IGNORE INTO sms_messages (
        system_sms_id, conversation_id, dedup_hash, address, address_normalized,
        body, direction, status, sim_sub_id, sim_slot_index, timestamp_ms, date_sent_ms,
        is_read, is_seen, is_deleted_local, category_id, category_source,
        classification_score, matched_rule_id, otp_code, otp_expires_at,
        has_transaction, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        input.systemSmsId ?? null,
        input.conversationId,
        input.dedupHash,
        input.address,
        input.addressNormalized,
        input.body,
        input.direction,
        input.status,
        input.simSubId ?? null,
        input.simSlotIndex ?? null,
        input.timestampMs,
        input.dateSentMs ?? null,
        input.isRead ? 1 : 0,
        input.isSeen ? 1 : 0,
        input.categoryId,
        input.categorySource,
        input.classificationScore ?? 0,
        input.matchedRuleId ?? null,
        input.otpCode ?? null,
        input.otpExpiresAt ?? null,
        input.hasTransaction ? 1 : 0,
        now,
        now,
      ],
    }));
    await this.db.executeBatch(statements);
  }

  async findByConversationPage(
    conversationId: number,
    page: PageQuery
  ): Promise<PageResult<SmsMessageRow>> {
    const countRows = await this.db.query<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM sms_messages WHERE conversation_id = ? AND is_deleted_local = 0',
      [conversationId]
    );
    const total = countRows[0]?.cnt ?? 0;
    const items = await this.db.query<SmsMessageRow>(
      `SELECT * FROM sms_messages
       WHERE conversation_id = ? AND is_deleted_local = 0
       ORDER BY timestamp_ms DESC, id DESC
       LIMIT ? OFFSET ?`,
      [conversationId, page.limit, page.offset]
    );
    return {
      items,
      total,
      limit: page.limit,
      offset: page.offset,
      hasMore: page.offset + items.length < total,
    };
  }

  async findByDedupHash(dedupHash: string): Promise<SmsMessageRow | null> {
    const rows = await this.db.query<SmsMessageRow>(
      'SELECT * FROM sms_messages WHERE dedup_hash = ?',
      [dedupHash]
    );
    return rows[0] ?? null;
  }

  async findById(id: number): Promise<SmsMessageRow | null> {
    const rows = await this.db.query<SmsMessageRow>(
      'SELECT * FROM sms_messages WHERE id = ?',
      [id]
    );
    return rows[0] ?? null;
  }

  async findRecentOtps(limit = 50): Promise<SmsMessageRow[]> {
    return this.db.query<SmsMessageRow>(
      `SELECT * FROM sms_messages
       WHERE otp_code IS NOT NULL AND is_deleted_local = 0
       ORDER BY timestamp_ms DESC
       LIMIT ?`,
      [limit]
    );
  }

  async search(rawQuery: string, limit = 50, offset = 0): Promise<SmsMessageRow[]> {
    const trimmed = rawQuery.trim();
    if (!trimmed) return [];

    if (this.db.fts5Enabled()) {
      const ftsQuery = sanitizeFtsQuery(trimmed);
      if (ftsQuery) {
        return this.db.query<SmsMessageRow>(
          `SELECT m.* FROM sms_fts f
           JOIN sms_messages m ON m.id = f.rowid
           WHERE sms_fts MATCH ? AND m.is_deleted_local = 0
           ORDER BY m.timestamp_ms DESC
           LIMIT ? OFFSET ?`,
          [ftsQuery, limit, offset]
        );
      }
    }

    const pattern = `%${escapeLikePattern(trimmed)}%`;
    return this.db.query<SmsMessageRow>(
      `SELECT * FROM sms_messages
       WHERE is_deleted_local = 0
         AND (body LIKE ? ESCAPE '\\' OR address LIKE ? ESCAPE '\\')
       ORDER BY timestamp_ms DESC
       LIMIT ? OFFSET ?`,
      [pattern, pattern, limit, offset]
    );
  }

  async markConversationRead(conversationId: number, isRead: boolean): Promise<void> {
    await this.db.run(
      'UPDATE sms_messages SET is_read = ?, updated_at = ? WHERE conversation_id = ?',
      [isRead ? 1 : 0, Date.now(), conversationId]
    );
  }

  async updateCategory(
    messageId: number,
    categoryId: string,
    source: CategorySourceDb,
    score = 1,
    ruleId: string | null = null
  ): Promise<void> {
    await this.db.run(
      `UPDATE sms_messages
       SET category_id = ?, category_source = ?, classification_score = ?, matched_rule_id = ?, updated_at = ?
       WHERE id = ?`,
      [categoryId, source, score, ruleId, Date.now(), messageId]
    );
  }

  async getCategoryCounts(): Promise<{ category_id: string; cnt: number }[]> {
    return this.db.query<{ category_id: string; cnt: number }>(
      `SELECT category_id, COUNT(*) AS cnt
       FROM sms_messages
       WHERE is_deleted_local = 0
       GROUP BY category_id`
    );
  }

  async getTotalCount(): Promise<number> {
    const rows = await this.db.query<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM sms_messages WHERE is_deleted_local = 0'
    );
    return rows[0]?.cnt ?? 0;
  }

  async deleteOldOtps(olderThanMs: number): Promise<number> {
    const res = await this.db.run(
      'DELETE FROM sms_messages WHERE otp_code IS NOT NULL AND timestamp_ms < ?',
      [olderThanMs]
    );
    return res.changes;
  }
}
