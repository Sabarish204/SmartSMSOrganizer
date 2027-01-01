import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { NodeSqliteDriver } from '../../../testing/node-sqlite.driver';
import { DatabaseService } from '../../data-access/database/database.service';
import { NOTIFICATION_PLUGIN } from '../native/native-plugins';
import type { NotificationPluginContract } from '../native/plugins.types';
import {
  ReminderSchedulerService,
  computeNextRecurrenceMs,
} from './reminder-scheduler.service';

describe('ReminderSchedulerService', () => {
  let db: DatabaseService;
  let scheduler: ReminderSchedulerService;
  let notifMock: NotificationPluginContract;

  beforeEach(async () => {
    notifMock = {
      checkPermission: vi.fn().mockResolvedValue({ granted: true }),
      requestPermission: vi.fn().mockResolvedValue({ granted: true }),
      ensureChannels: vi.fn().mockResolvedValue(undefined),
      showSmsNotification: vi.fn().mockResolvedValue(undefined),
      cancelNotification: vi.fn().mockResolvedValue(undefined),
      scheduleReminder: vi.fn().mockResolvedValue({ scheduled: true }),
      cancelReminder: vi.fn().mockResolvedValue(undefined),
      openNotificationSettings: vi.fn().mockResolvedValue(undefined),
      consumePendingOpen: vi.fn().mockResolvedValue({}),
      drainPendingActions: vi.fn().mockResolvedValue({ actions: [] }),
      addListener: vi.fn().mockResolvedValue({ remove: async () => undefined }),
    };

    TestBed.configureTestingModule({
      providers: [{ provide: NOTIFICATION_PLUGIN, useValue: notifMock }],
    });
    db = TestBed.inject(DatabaseService);
    scheduler = TestBed.inject(ReminderSchedulerService);
    await db.initialize(new NodeSqliteDriver());
  });

  afterEach(async () => {
    await db.close();
  });

  it('clamps monthly and leap-year recurrences accurately', () => {
    const jan31 = new Date(2026, 0, 31, 9, 0, 0).getTime();
    const feb = new Date(computeNextRecurrenceMs(jan31, 'monthly'));
    expect(feb.getMonth()).toBe(1);
    expect(feb.getDate()).toBe(28);

    const leapDay = new Date(2024, 1, 29, 9, 0, 0).getTime();
    const nextYear = new Date(computeNextRecurrenceMs(leapDay, 'yearly'));
    expect(nextYear.getFullYear()).toBe(2025);
    expect(nextYear.getMonth()).toBe(1);
    expect(nextYear.getDate()).toBe(28);
  });

  it('creates, snoozes, completes recurring reminders, and deletes cleanly', async () => {
    const due = Date.now() + 86_400_000;
    const created = await scheduler.createReminder({
      id: 'rem-bill-1',
      title: 'Electricity Bill',
      description: 'Consumer #44219',
      type: 'bill',
      dueAtMs: due,
      recurrenceRule: 'monthly',
    });
    expect(created.scheduled).toBe(true);
    expect(notifMock.scheduleReminder).toHaveBeenCalledWith(
      expect.objectContaining({ reminderId: 'rem-bill-1', channelId: 'bills' })
    );

    const snoozedTo = await scheduler.snoozeReminder('rem-bill-1', 3_600_000);
    expect(snoozedTo).toBeGreaterThan(due);

    const done = await scheduler.completeReminder('rem-bill-1');
    expect(done.nextReminderId).toBeTruthy();
    expect(notifMock.cancelReminder).toHaveBeenCalledWith({ reminderId: 'rem-bill-1' });

    await scheduler.deleteReminder(done.nextReminderId!);
    expect(notifMock.cancelReminder).toHaveBeenCalledWith({
      reminderId: done.nextReminderId,
    });
  });

  it('saves reminder to SQLite even when notification permission is denied', async () => {
    vi.mocked(notifMock.checkPermission).mockResolvedValue({ granted: false });
    const res = await scheduler.createReminder({
      id: 'rem-no-perm',
      title: 'Appointment',
      type: 'appointment',
      dueAtMs: Date.now() + 3_600_000,
    });
    expect(res.permissionGranted).toBe(false);
    expect(res.scheduled).toBe(false);
  });
});
