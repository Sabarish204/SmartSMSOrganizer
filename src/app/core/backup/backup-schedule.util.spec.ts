import {
  computeNextBackupDueMs,
  evaluateBackupHealth,
  formatBackupFrequency,
  formatBackupTypeTitle,
  getBackupIntervalMs,
  isAutoBackupDue,
} from './backup-schedule.util';

describe('backup-schedule.util', () => {
  const DAY = 24 * 3_600_000;
  const BASE = 1_767_000_000_000;

  it('returns exact intervals for daily, weekly, monthly, and manual schedules', () => {
    expect(getBackupIntervalMs('daily')).toBe(DAY);
    expect(getBackupIntervalMs('weekly')).toBe(7 * DAY);
    expect(getBackupIntervalMs('monthly')).toBe(30 * DAY);
    expect(getBackupIntervalMs('manual')).toBeNull();
  });

  it('computes next due timestamps and overdue checks accurately', () => {
    expect(computeNextBackupDueMs(BASE, 'manual')).toBeNull();
    expect(computeNextBackupDueMs(null, 'monthly')).toBe(0);
    expect(computeNextBackupDueMs(BASE, 'monthly')).toBe(BASE + 30 * DAY);

    expect(isAutoBackupDue(BASE, 'daily', BASE + DAY - 1)).toBe(false);
    expect(isAutoBackupDue(BASE, 'daily', BASE + DAY)).toBe(true);
    expect(isAutoBackupDue(BASE, 'weekly', BASE + 6 * DAY)).toBe(false);
    expect(isAutoBackupDue(BASE, 'weekly', BASE + 7 * DAY)).toBe(true);
    expect(isAutoBackupDue(BASE, 'monthly', BASE + 29 * DAY)).toBe(false);
    expect(isAutoBackupDue(BASE, 'monthly', BASE + 30 * DAY)).toBe(true);
    expect(isAutoBackupDue(null, 'manual', BASE)).toBe(false);
  });

  it('evaluates backup health status cleanly for UI display', () => {
    expect(evaluateBackupHealth(null, 'daily', true, BASE)).toBe('never_backed_up');
    expect(evaluateBackupHealth(BASE, 'monthly', true, BASE + 10 * DAY)).toBe('backed_up');
    expect(evaluateBackupHealth(BASE, 'monthly', true, BASE + 31 * DAY)).toBe('overdue');
    // When auto-backup is not active/ready, an older successful backup still shows backed_up.
    expect(evaluateBackupHealth(BASE, 'daily', false, BASE + 5 * DAY)).toBe('backed_up');
  });

  it('formats readable labels for every frequency', () => {
    expect(formatBackupFrequency('daily')).toContain('24h');
    expect(formatBackupFrequency('weekly')).toContain('7 days');
    expect(formatBackupFrequency('monthly')).toContain('30 days');
    expect(formatBackupTypeTitle('monthly')).toBe('Monthly auto-backup');
  });
});
