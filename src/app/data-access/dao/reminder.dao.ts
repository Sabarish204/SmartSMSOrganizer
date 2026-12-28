import { Injectable, inject } from '@angular/core';
import { DatabaseService } from '../database/database.service';
import { ReminderRow, ReminderStatusDb } from '../models/db-entities';

@Injectable({ providedIn: 'root' })
export class ReminderDao {
  private readonly db = inject(DatabaseService);

  async upsert(reminder: ReminderRow): Promise<void> {
    await this.db.run(
      `INSERT INTO reminders (
        id, message_id, message_dedup_hash, title, description, reminder_type,
        due_at_ms, snoozed_until_ms, recurrence_rule, status, amount_minor,
        currency, notification_id, completed_at_ms, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title,
        description = excluded.description,
        due_at_ms = excluded.due_at_ms,
        snoozed_until_ms = excluded.snoozed_until_ms,
        recurrence_rule = excluded.recurrence_rule,
        status = excluded.status,
        completed_at_ms = excluded.completed_at_ms,
        updated_at = excluded.updated_at`,
      [
        reminder.id,
        reminder.message_id,
        reminder.message_dedup_hash,
        reminder.title,
        reminder.description,
        reminder.reminder_type,
        reminder.due_at_ms,
        reminder.snoozed_until_ms,
        reminder.recurrence_rule,
        reminder.status,
        reminder.amount_minor,
        reminder.currency,
        reminder.notification_id,
        reminder.completed_at_ms,
        reminder.created_at,
        reminder.updated_at,
      ]
    );
  }

  findAll(): Promise<ReminderRow[]> {
    return this.db.query<ReminderRow>('SELECT * FROM reminders ORDER BY due_at_ms ASC');
  }

  findUpcoming(limit = 50): Promise<ReminderRow[]> {
    return this.db.query<ReminderRow>(
      `SELECT * FROM reminders
       WHERE status IN ('pending', 'snoozed')
       ORDER BY due_at_ms ASC
       LIMIT ?`,
      [limit]
    );
  }

  async updateStatus(id: string, status: ReminderStatusDb, snoozedUntilMs: number | null = null): Promise<void> {
    const now = Date.now();
    await this.db.run(
      `UPDATE reminders
       SET status = ?, snoozed_until_ms = ?, completed_at_ms = ?, updated_at = ?
       WHERE id = ?`,
      [status, snoozedUntilMs, status === 'completed' ? now : null, now, id]
    );
  }

  async deleteById(id: string): Promise<void> {
    await this.db.run('DELETE FROM reminders WHERE id = ?', [id]);
  }
}
