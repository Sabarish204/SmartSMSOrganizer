import { Injectable, inject } from '@angular/core';
import { DatabaseService } from '../database/database.service';
import { UserPreferenceRow } from '../models/db-entities';

@Injectable({ providedIn: 'root' })
export class UserPreferenceDao {
  private readonly db = inject(DatabaseService);

  async set<T>(key: string, value: T): Promise<void> {
    await this.db.run(
      `INSERT INTO user_preferences (key, value_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      [key, JSON.stringify(value), Date.now()]
    );
  }

  async get<T>(key: string, fallback: T): Promise<T> {
    const rows = await this.db.query<UserPreferenceRow>(
      'SELECT key, value_json, updated_at FROM user_preferences WHERE key = ?',
      [key]
    );
    if (!rows[0]) return fallback;
    try {
      return JSON.parse(rows[0].value_json) as T;
    } catch {
      return fallback;
    }
  }

  async delete(key: string): Promise<void> {
    await this.db.run('DELETE FROM user_preferences WHERE key = ?', [key]);
  }
}
