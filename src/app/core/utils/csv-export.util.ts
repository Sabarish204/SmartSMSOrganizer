import { TransactionItem } from '../models/sms.model';

/**
 * Escapes a single CSV field (RFC-4180) and neutralizes Excel/Sheets formula injection.
 */
export function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  // Prevent formula execution in spreadsheet apps when opening untrusted SMS merchant names.
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function buildTransactionsCsv(transactions: readonly TransactionItem[]): string {
  const header = [
    'Date',
    'Type',
    'Amount',
    'Currency',
    'Bank',
    'Account',
    'Merchant',
    'Reference',
    'Balance',
    'Ambiguous',
  ].join(',');

  const rows = transactions.map((t) => {
    const isoDate = new Date(t.timestampMs).toISOString();
    const amount = (t.amountMinor / 100).toFixed(2);
    const balance = t.balanceMinor !== undefined ? (t.balanceMinor / 100).toFixed(2) : '';
    return [
      escapeCsvCell(isoDate),
      escapeCsvCell(t.txType),
      escapeCsvCell(amount),
      escapeCsvCell(t.currency),
      escapeCsvCell(t.bankName),
      escapeCsvCell(t.accountLast4),
      escapeCsvCell(t.merchant),
      escapeCsvCell(t.referenceNo ?? ''),
      escapeCsvCell(balance),
      escapeCsvCell(t.isAmbiguous ? 'yes' : 'no'),
    ].join(',');
  });

  return [header, ...rows].join('\r\n');
}

export function triggerCsvDownload(fileName: string, csvContent: string): boolean {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return false;
  try {
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}
