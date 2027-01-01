import { TransactionItem } from '../models/sms.model';
import { buildTransactionsCsv, escapeCsvCell } from './csv-export.util';

describe('csv-export.util', () => {
  it('escapes quotes/commas and neutralizes spreadsheet formula injection', () => {
    expect(escapeCsvCell('Coffee, "Hot"')).toBe('"Coffee, ""Hot"""');
    expect(escapeCsvCell('=CMD|calc')).toBe("'=CMD|calc");
    expect(escapeCsvCell('+SUM(A1)')).toBe("'+SUM(A1)");
    expect(escapeCsvCell('-100')).toBe("'-100");
    expect(escapeCsvCell('@evil')).toBe("'@evil");
    expect(escapeCsvCell(125.5)).toBe('125.5');
  });

  it('builds a clean RFC-4180 CSV from transactions', () => {
    const sample: TransactionItem[] = [
      {
        id: 1,
        messageId: 10,
        conversationId: 2,
        txType: 'debit',
        amountMinor: 145000,
        currency: 'INR',
        bankName: 'HDFC Bank',
        accountLast4: '4821',
        merchant: 'Blue Tokai, Indiranagar',
        referenceNo: 'UPI12345',
        balanceMinor: 5000000,
        timestampMs: Date.UTC(2027, 0, 1, 8, 30, 0),
        confidence: 0.95,
        isAmbiguous: false,
        isManualOverride: false,
        categoryTag: 'Banking',
      },
    ];
    const csv = buildTransactionsCsv(sample);
    const lines = csv.split('\r\n');
    expect(lines.length).toBe(2);
    expect(lines[0]).toContain('Date,Type,Amount,Currency,Bank');
    expect(lines[1]).toContain('1450.00');
    expect(lines[1]).toContain('"Blue Tokai, Indiranagar"');
    expect(lines[1]).toContain('50000.00');
  });
});
