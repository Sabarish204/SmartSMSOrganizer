import { Injectable, inject } from '@angular/core';
import { DatabaseService } from '../database/database.service';
import { ConversationRow, PageQuery, PageResult, SqlValue } from '../models/db-entities';

export interface ConversationFilterOptions {
  filter?: 'all' | 'unread' | 'pinned' | 'archived' | 'blocked';
  categoryId?: string;
}

@Injectable({ providedIn: 'root' })
export class ConversationDao {
  private readonly db = inject(DatabaseService);

  async findPage(
    page: PageQuery,
    options: ConversationFilterOptions = {}
  ): Promise<PageResult<ConversationRow>> {
    const clauses: string[] = [];
    const params: SqlValue[] = [];

    if (options.filter === 'archived') {
      clauses.push('is_archived = 1');
    } else if (options.filter === 'blocked') {
      clauses.push('is_blocked = 1');
    } else {
      clauses.push('is_archived = 0', 'is_blocked = 0');
    }

    if (options.filter === 'unread') {
      clauses.push('unread_count > 0');
    }
    if (options.filter === 'pinned') {
      clauses.push('is_pinned = 1');
    }
    if (options.categoryId && options.categoryId !== 'all') {
      clauses.push('primary_category_id = ?');
      params.push(options.categoryId);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const countRows = await this.db.query<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM conversations ${where}`,
      params
    );
    const total = countRows[0]?.cnt ?? 0;

    const items = await this.db.query<ConversationRow>(
      `SELECT * FROM conversations ${where}
       ORDER BY is_pinned DESC, last_message_at DESC
       LIMIT ? OFFSET ?`,
      [...params, page.limit, page.offset]
    );

    return {
      items,
      total,
      limit: page.limit,
      offset: page.offset,
      hasMore: page.offset + items.length < total,
    };
  }

  async findById(id: number): Promise<ConversationRow | null> {
    const rows = await this.db.query<ConversationRow>(
      'SELECT * FROM conversations WHERE id = ?',
      [id]
    );
    return rows[0] ?? null;
  }

  async findByNormalizedSender(senderNormalized: string): Promise<ConversationRow | null> {
    const rows = await this.db.query<ConversationRow>(
      'SELECT * FROM conversations WHERE sender_normalized = ?',
      [senderNormalized]
    );
    return rows[0] ?? null;
  }

  async upsertForSender(input: {
    senderAddress: string;
    senderNormalized: string;
    systemThreadId?: number | null;
    displayName?: string | null;
    primaryCategoryId: string;
    defaultSubId?: number | null;
  }): Promise<number> {
    const existing = await this.findByNormalizedSender(input.senderNormalized);
    if (existing) return existing.id;

    const now = Date.now();
    const res = await this.db.run(
      `INSERT INTO conversations
       (system_thread_id, sender_address, sender_normalized, display_name, primary_category_id, default_sub_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.systemThreadId ?? null,
        input.senderAddress,
        input.senderNormalized,
        input.displayName ?? null,
        input.primaryCategoryId,
        input.defaultSubId ?? null,
        now,
        now,
      ]
    );
    return res.lastInsertId ?? 0;
  }

  async recalculateStats(conversationId: number): Promise<void> {
    const stats = await this.db.query<{
      msg_count: number;
      unread_count: number;
      last_id: number | null;
      last_ts: number | null;
      last_body: string | null;
      last_cat: string | null;
    }>(
      `SELECT
         COUNT(*) AS msg_count,
         SUM(CASE WHEN is_read = 0 AND direction = 'incoming' THEN 1 ELSE 0 END) AS unread_count,
         (SELECT id FROM sms_messages WHERE conversation_id = ? AND is_deleted_local = 0 ORDER BY timestamp_ms DESC, id DESC LIMIT 1) AS last_id,
         (SELECT timestamp_ms FROM sms_messages WHERE conversation_id = ? AND is_deleted_local = 0 ORDER BY timestamp_ms DESC, id DESC LIMIT 1) AS last_ts,
         (SELECT body FROM sms_messages WHERE conversation_id = ? AND is_deleted_local = 0 ORDER BY timestamp_ms DESC, id DESC LIMIT 1) AS last_body,
         (SELECT category_id FROM sms_messages WHERE conversation_id = ? AND is_deleted_local = 0 ORDER BY timestamp_ms DESC, id DESC LIMIT 1) AS last_cat
       FROM sms_messages
       WHERE conversation_id = ? AND is_deleted_local = 0`,
      [conversationId, conversationId, conversationId, conversationId, conversationId]
    );

    const s = stats[0];
    if (!s) return;
    const preview = s.last_body ? s.last_body.slice(0, 160) : null;
    await this.db.run(
      `UPDATE conversations
       SET message_count = ?,
           unread_count = ?,
           last_message_id = ?,
           last_message_at = ?,
           last_message_preview = ?,
           primary_category_id = COALESCE(?, primary_category_id),
           updated_at = ?
       WHERE id = ?`,
      [
        s.msg_count ?? 0,
        s.unread_count ?? 0,
        s.last_id ?? null,
        s.last_ts ?? 0,
        preview,
        s.last_cat ?? null,
        Date.now(),
        conversationId,
      ]
    );
  }

  async setFlag(
    id: number,
    flag: 'is_pinned' | 'is_archived' | 'is_muted' | 'is_blocked',
    value: boolean
  ): Promise<void> {
    await this.db.run(`UPDATE conversations SET ${flag} = ?, updated_at = ? WHERE id = ?`, [
      value ? 1 : 0,
      Date.now(),
      id,
    ]);
  }

  async deleteById(id: number): Promise<void> {
    await this.db.run('DELETE FROM conversations WHERE id = ?', [id]);
  }

  async getTotalUnread(): Promise<number> {
    const rows = await this.db.query<{ cnt: number }>(
      'SELECT COALESCE(SUM(unread_count), 0) AS cnt FROM conversations WHERE is_archived = 0 AND is_blocked = 0'
    );
    return rows[0]?.cnt ?? 0;
  }
}
