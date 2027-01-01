export type BackupFrequency = 'manual' | 'daily' | 'weekly' | 'monthly';

export const BACKUP_FREQUENCY_ORDER: readonly BackupFrequency[] = [
  'daily',
  'weekly',
  'monthly',
  'manual',
];

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export function getBackupIntervalMs(frequency: BackupFrequency): number | null {
  switch (frequency) {
    case 'daily':
      return DAY_MS;
    case 'weekly':
      return 7 * DAY_MS;
    case 'monthly':
      return 30 * DAY_MS;
    case 'manual':
      return null;
  }
}

export function formatBackupFrequency(frequency: BackupFrequency): string {
  switch (frequency) {
    case 'daily':
      return 'Daily (every 24h)';
    case 'weekly':
      return 'Weekly (every 7 days)';
    case 'monthly':
      return 'Monthly (every 30 days)';
    case 'manual':
      return 'Manual only';
  }
}

export function formatBackupTypeTitle(type: BackupFrequency): string {
  switch (type) {
    case 'daily':
      return 'Daily auto-backup';
    case 'weekly':
      return 'Weekly auto-backup';
    case 'monthly':
      return 'Monthly auto-backup';
    case 'manual':
      return 'Manual backup';
  }
}

export function computeNextBackupDueMs(
  lastSuccessAtMs: number | null,
  frequency: BackupFrequency
): number | null {
  const intervalMs = getBackupIntervalMs(frequency);
  if (intervalMs === null) return null;
  if (!lastSuccessAtMs || lastSuccessAtMs <= 0) return 0;
  return lastSuccessAtMs + intervalMs;
}

export function isAutoBackupDue(
  lastSuccessAtMs: number | null,
  frequency: BackupFrequency,
  nowMs = Date.now()
): boolean {
  const dueAt = computeNextBackupDueMs(lastSuccessAtMs, frequency);
  if (dueAt === null) return false;
  return nowMs >= dueAt;
}

export type BackupHealthStatus = 'backed_up' | 'overdue' | 'never_backed_up';

export function evaluateBackupHealth(
  lastSuccessAtMs: number | null,
  frequency: BackupFrequency,
  autoBackupReady: boolean,
  nowMs = Date.now()
): BackupHealthStatus {
  if (!lastSuccessAtMs || lastSuccessAtMs <= 0) {
    return 'never_backed_up';
  }
  if (autoBackupReady && isAutoBackupDue(lastSuccessAtMs, frequency, nowMs)) {
    return 'overdue';
  }
  return 'backed_up';
}
