import { Injectable, inject } from '@angular/core';
import { DatabaseService } from '../database/database.service';
import { StarredMessageRow } from '../models/db-entities';

@Injectable({ providedIn: 'root' })
export class StarredMessageDao {
  private readonly db = inject(DatabaseService);

  async star(messageId: number, dedupHash: string, note: string | null = null): Promise<void> {
    await this.db.run(
      `INSERT OR IGNORE INTO starred_messages (message_id, dedup_hash, note, starred_at)
       VALUES (?, ?, ?, ?)`,
      [messageId, dedupHash, note, Date.now()]
    );
  }

  async unstar(messageId: number): Promise<void> {
    await this.db.run('DELETE FROM starred_messages WHERE message_id = ?', [messageId]);
  }

  async isStarred(messageId: number): Promise<boolean> {
    const rows = await this.db.query<{ id: number }>(
      'SELECT id FROM starred_messages WHERE message_id = ?',
      [messageId]
    );
    return rows.length > 0;
  }

  findAll(): Promise<StarredMessageRow[]> {
    return this.db.query<StarredMessageRow>(
      'SELECT * FROM starred_messages ORDER BY starred_at DESC'
    );
  }
}
