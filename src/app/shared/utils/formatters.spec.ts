import { formatBytes, formatDayGroupLabel, formatInrMinor, formatRelativeTime } from './formatters';

describe('formatters', () => {
  it('formats INR minor units accurately', () => {
    expect(formatInrMinor(145000)).toContain('1,450.00');
    expect(formatInrMinor(7850000)).toContain('78,500.00');
  });

  it('formats relative past and future timestamps', () => {
    const now = 1_700_000_000_000;
    expect(formatRelativeTime(now - 20_000, now)).toBe('Just now');
    expect(formatRelativeTime(now - 5 * 60_000, now)).toBe('5m ago');
    expect(formatRelativeTime(now + 2 * 3_600_000, now)).toBe('in 2h');
  });

  it('formats byte sizes cleanly', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(2 * 1024 * 1024)).toBe('2.00 MB');
  });

  it('groups conversation dates into Today, Yesterday, or full date', () => {
    const now = new Date(2026, 11, 29, 12, 0, 0).getTime();
    const todayMorning = new Date(2026, 11, 29, 6, 30, 0).getTime();
    const yesterday = new Date(2026, 11, 28, 22, 15, 0).getTime();
    const older = new Date(2018, 1, 17, 6, 18, 0).getTime();

    expect(formatDayGroupLabel(todayMorning, now)).toBe('Today');
    expect(formatDayGroupLabel(yesterday, now)).toBe('Yesterday');
    expect(formatDayGroupLabel(older, now)).toContain('2018');
  });
});
