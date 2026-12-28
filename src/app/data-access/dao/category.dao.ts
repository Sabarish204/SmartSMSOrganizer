import { Injectable, inject } from '@angular/core';
import { DatabaseService } from '../database/database.service';
import { MessageCategoryRow } from '../models/db-entities';

@Injectable({ providedIn: 'root' })
export class CategoryDao {
  private readonly db = inject(DatabaseService);

  findAll(): Promise<MessageCategoryRow[]> {
    return this.db.query<MessageCategoryRow>(
      'SELECT * FROM message_categories ORDER BY sort_order ASC'
    );
  }

  async findById(id: string): Promise<MessageCategoryRow | null> {
    const rows = await this.db.query<MessageCategoryRow>(
      'SELECT * FROM message_categories WHERE id = ?',
      [id]
    );
    return rows[0] ?? null;
  }

  async setNotificationsEnabled(id: string, enabled: boolean): Promise<void> {
    await this.db.run(
      'UPDATE message_categories SET notifications_enabled = ?, updated_at = ? WHERE id = ?',
      [enabled ? 1 : 0, Date.now(), id]
    );
  }
}
