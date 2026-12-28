import { Injectable, inject } from '@angular/core';
import { DatabaseService } from '../database/database.service';
import { SearchHistoryRow } from '../models/db-entities';

@Injectable({ providedIn: 'root' })
export class SearchHistoryDao {
  private readonly db = inject(DatabaseService);

  async record(query: string, filterJson: string | null = null): Promise<void> {
    const clean = query.trim();
    if (!clean) return;
    await this.db.run(
      `INSERT INTO search_history (query, filter_json, searched_at)
       VALUES (?, ?, ?)
       ON CONFLICT(query) DO UPDATE SET filter_json = excluded.filter_json, searched_at = excluded.searched_at`,
      [clean, filterJson, Date.now()]
    );
  }

  findRecent(limit = 10): Promise<SearchHistoryRow[]> {
    return this.db.query<SearchHistoryRow>(
      'SELECT * FROM search_history ORDER BY searched_at DESC LIMIT ?',
      [limit]
    );
  }

  async clearAll(): Promise<void> {
    await this.db.run('DELETE FROM search_history');
  }
}
