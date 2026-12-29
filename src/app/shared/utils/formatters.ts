const INR_FORMATTER = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 2,
});

export function formatInrMinor(amountMinor: number): string {
  return INR_FORMATTER.format(amountMinor / 100);
}

export function formatRelativeTime(timestampMs: number, now = Date.now()): string {
  const diffSec = Math.round((timestampMs - now) / 1000);
  const absSec = Math.abs(diffSec);

  if (absSec < 60) return 'Just now';
  if (absSec < 3600) {
    const mins = Math.round(absSec / 60);
    return diffSec < 0 ? `${mins}m ago` : `in ${mins}m`;
  }
  if (absSec < 86400) {
    const hrs = Math.round(absSec / 3600);
    return diffSec < 0 ? `${hrs}h ago` : `in ${hrs}h`;
  }
  const days = Math.round(absSec / 86400);
  if (days < 7) {
    return diffSec < 0 ? `${days}d ago` : `in ${days}d`;
  }
  return new Date(timestampMs).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
  });
}

export function formatShortTime(timestampMs: number): string {
  return new Date(timestampMs).toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatDateHeader(timestampMs: number): string {
  return new Date(timestampMs).toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function formatShortDate(timestampMs: number): string {
  return new Date(timestampMs).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatFullDateTime(timestampMs: number): string {
  const dt = new Date(timestampMs);
  const datePart = dt.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const timePart = dt
    .toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true })
    .toUpperCase();
  return `${datePart}, ${timePart}`;
}

export function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
