import { Injectable, inject } from '@angular/core';
import { ReminderDao } from '../dao/reminder.dao';
import { ReminderRow, ReminderStatusDb, ReminderTypeDb } from '../models/db-entities';

export interface CreateReminderRequest {
  id: string;
  messageId?: number | null;
  messageDedupHash?: string | null;
  title: string;
  description?: string | null;
  type: ReminderTypeDb;
  dueAtMs: number;
  recurrenceRule?: string | null;
  amountMinor?: number | null;
  currency?: string | null;
}

@Injectable({ providedIn: 'root' })
export class ReminderRepository {
  private readonly reminders = inject(ReminderDao);

  async create(req: CreateReminderRequest): Promise<void> {
    const now = Date.now();
    const row: ReminderRow = {
      id: req.id,
      message_id: req.messageId ?? null,
      message_dedup_hash: req.messageDedupHash ?? null,
      title: req.title.trim(),
      description: req.description?.trim() ?? null,
      reminder_type: req.type,
      due_at_ms: req.dueAtMs,
      snoozed_until_ms: null,
      recurrence_rule: req.recurrenceRule ?? null,
      status: 'pending',
      amount_minor: req.amountMinor ?? null,
      currency: req.currency ?? null,
      notification_id: null,
      completed_at_ms: null,
      created_at: now,
      updated_at: now,
    };
    await this.reminders.upsert(row);
  }

  getAll(): Promise<ReminderRow[]> {
    return this.reminders.findAll();
  }

  getUpcoming(limit = 50): Promise<ReminderRow[]> {
    return this.reminders.findUpcoming(limit);
  }

  setStatus(id: string, status: ReminderStatusDb, snoozedUntilMs: number | null = null): Promise<void> {
    return this.reminders.updateStatus(id, status, snoozedUntilMs);
  }

  remove(id: string): Promise<void> {
    return this.reminders.deleteById(id);
  }
}
