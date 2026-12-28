import { Injectable, inject } from '@angular/core';
import { NOTIFICATION_PLUGIN } from '../native/native-plugins';
import { ReminderRow, ReminderTypeDb } from '../../data-access/models/db-entities';
import {
  CreateReminderRequest,
  ReminderRepository,
} from '../../data-access/repositories/reminder.repository';

export type RecurrenceFrequency = 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface ScheduleReminderResult {
  id: string;
  scheduled: boolean;
  permissionGranted: boolean;
}

export function computeNextRecurrenceMs(
  baseDueAtMs: number,
  recurrence: RecurrenceFrequency
): number {
  const date = new Date(baseDueAtMs);
  switch (recurrence) {
    case 'daily':
      date.setDate(date.getDate() + 1);
      return date.getTime();
    case 'weekly':
      date.setDate(date.getDate() + 7);
      return date.getTime();
    case 'monthly': {
      const targetDay = date.getDate();
      date.setDate(1);
      date.setMonth(date.getMonth() + 1);
      const daysInTargetMonth = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
      date.setDate(Math.min(targetDay, daysInTargetMonth));
      return date.getTime();
    }
    case 'yearly': {
      const targetMonth = date.getMonth();
      const targetDay = date.getDate();
      date.setFullYear(date.getFullYear() + 1);
      if (date.getMonth() !== targetMonth) {
        date.setDate(0);
      } else {
        date.setDate(targetDay);
      }
      return date.getTime();
    }
  }
}

function channelForReminderType(type: ReminderTypeDb): 'reminders' | 'bills' | 'travel' {
  if (type === 'bill') return 'bills';
  if (type === 'travel') return 'travel';
  return 'reminders';
}

@Injectable({ providedIn: 'root' })
export class ReminderSchedulerService {
  private readonly repo = inject(ReminderRepository);
  private readonly notifications = inject(NOTIFICATION_PLUGIN);

  async ensureChannelsAndPermission(requestIfNeeded = false): Promise<boolean> {
    await this.notifications.ensureChannels();
    const status = await this.notifications.checkPermission();
    if (status.granted) return true;
    if (!requestIfNeeded) return false;
    const requested = await this.notifications.requestPermission();
    return requested.granted;
  }

  async createReminder(
    req: CreateReminderRequest,
    requestPermission = false
  ): Promise<ScheduleReminderResult> {
    await this.repo.create(req);
    const permissionGranted = await this.ensureChannelsAndPermission(requestPermission);
    if (!permissionGranted) {
      return { id: req.id, scheduled: false, permissionGranted: false };
    }

    const res = await this.notifications.scheduleReminder({
      reminderId: req.id,
      title: req.title.trim(),
      body: req.description?.trim() ?? '',
      triggerAtMs: req.dueAtMs,
      channelId: channelForReminderType(req.type),
      recurrence: (req.recurrenceRule as RecurrenceFrequency | null | undefined) ?? undefined,
    });

    return { id: req.id, scheduled: res.scheduled, permissionGranted: true };
  }

  async snoozeReminder(id: string, snoozeDurationMs: number): Promise<number | null> {
    const all = await this.repo.getAll();
    const target = all.find((r) => r.id === id);
    if (!target) return null;

    const snoozedUntilMs = Math.max(Date.now(), target.due_at_ms) + snoozeDurationMs;
    await this.repo.setStatus(id, 'snoozed', snoozedUntilMs);

    const granted = await this.ensureChannelsAndPermission(false);
    if (granted) {
      await this.notifications.scheduleReminder({
        reminderId: target.id,
        title: target.title,
        body: target.description ?? '',
        triggerAtMs: snoozedUntilMs,
        channelId: channelForReminderType(target.reminder_type),
        recurrence: (target.recurrence_rule as RecurrenceFrequency | null) ?? undefined,
      });
    }
    return snoozedUntilMs;
  }

  async completeReminder(id: string): Promise<{ nextReminderId: string | null }> {
    const all = await this.repo.getAll();
    const target = all.find((r) => r.id === id);
    await this.repo.setStatus(id, 'completed', null);
    await this.notifications.cancelReminder({ reminderId: id });

    if (target?.recurrence_rule) {
      const rec = target.recurrence_rule as RecurrenceFrequency;
      const nextDue = computeNextRecurrenceMs(target.due_at_ms, rec);
      const nextId = `${id}_next_${nextDue}`;
      await this.createReminder({
        id: nextId,
        messageId: target.message_id,
        messageDedupHash: target.message_dedup_hash,
        title: target.title,
        description: target.description,
        type: target.reminder_type,
        dueAtMs: nextDue,
        recurrenceRule: rec,
        amountMinor: target.amount_minor,
        currency: target.currency,
      });
      return { nextReminderId: nextId };
    }
    return { nextReminderId: null };
  }

  async deleteReminder(id: string): Promise<void> {
    await this.notifications.cancelReminder({ reminderId: id });
    await this.repo.remove(id);
  }

  async rescheduleAllUpcoming(): Promise<number> {
    const granted = await this.ensureChannelsAndPermission(false);
    if (!granted) return 0;

    const upcoming = await this.repo.getUpcoming(200);
    let count = 0;
    for (const rem of upcoming) {
      await this.scheduleRow(rem);
      count += 1;
    }
    return count;
  }

  private async scheduleRow(rem: ReminderRow): Promise<void> {
    const triggerAt =
      rem.status === 'snoozed' && rem.snoozed_until_ms ? rem.snoozed_until_ms : rem.due_at_ms;
    await this.notifications.scheduleReminder({
      reminderId: rem.id,
      title: rem.title,
      body: rem.description ?? '',
      triggerAtMs: triggerAt,
      channelId: channelForReminderType(rem.reminder_type),
      recurrence: (rem.recurrence_rule as RecurrenceFrequency | null) ?? undefined,
    });
  }
}
