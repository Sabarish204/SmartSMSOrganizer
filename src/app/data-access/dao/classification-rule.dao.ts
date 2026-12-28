import { Injectable, inject } from '@angular/core';
import { DatabaseService } from '../database/database.service';
import { ClassificationRuleRow } from '../models/db-entities';

@Injectable({ providedIn: 'root' })
export class ClassificationRuleDao {
  private readonly db = inject(DatabaseService);

  async upsert(rule: ClassificationRuleRow): Promise<void> {
    await this.db.run(
      `INSERT INTO classification_rules (
        id, name, match_field, match_type, pattern, target_category_id,
        priority, is_enabled, is_user_defined, hit_count, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        match_field = excluded.match_field,
        match_type = excluded.match_type,
        pattern = excluded.pattern,
        target_category_id = excluded.target_category_id,
        priority = excluded.priority,
        is_enabled = excluded.is_enabled,
        updated_at = excluded.updated_at`,
      [
        rule.id,
        rule.name,
        rule.match_field,
        rule.match_type,
        rule.pattern,
        rule.target_category_id,
        rule.priority,
        rule.is_enabled,
        rule.is_user_defined,
        rule.hit_count,
        rule.created_at,
        rule.updated_at,
      ]
    );
  }

  findEnabled(): Promise<ClassificationRuleRow[]> {
    return this.db.query<ClassificationRuleRow>(
      'SELECT * FROM classification_rules WHERE is_enabled = 1 ORDER BY priority ASC'
    );
  }

  findAll(): Promise<ClassificationRuleRow[]> {
    return this.db.query<ClassificationRuleRow>(
      'SELECT * FROM classification_rules ORDER BY priority ASC'
    );
  }

  async setEnabled(id: string, enabled: boolean): Promise<void> {
    await this.db.run(
      'UPDATE classification_rules SET is_enabled = ?, updated_at = ? WHERE id = ?',
      [enabled ? 1 : 0, Date.now(), id]
    );
  }

  async incrementHitCount(id: string): Promise<void> {
    await this.db.run('UPDATE classification_rules SET hit_count = hit_count + 1 WHERE id = ?', [
      id,
    ]);
  }

  async deleteById(id: string): Promise<void> {
    await this.db.run('DELETE FROM classification_rules WHERE id = ?', [id]);
  }
}
