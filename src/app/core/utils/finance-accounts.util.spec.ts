import { aggregateFinanceAccounts } from './finance-accounts.util';
import { SmsMessageItem, TransactionItem } from '../models/sms.model';

describe('aggregateFinanceAccounts', () => {
  it('groups balances by bank and last 4 digits keeping the newest timestamp', () => {
    const txs: TransactionItem[] = [
      {
        id: 1,
        messageId: 10,
        conversationId: 100,
        txType: 'debit',
        amountMinor: 50000,
        currency: 'INR',
        bankName: 'HDFC Bank',
        accountLast4: '1234',
        merchant: 'Coffee Shop',
        balanceMinor: 1200000,
        timestampMs: 1_766_000_000_000,
        confidence: 0.9,
        isAmbiguous: false,
        isManualOverride: false,
        categoryTag: 'Banking',
      },
      {
        id: 2,
        messageId: 11,
        conversationId: 100,
        txType: 'credit',
        amountMinor: 250000,
        currency: 'INR',
        bankName: 'HDFC Bank',
        accountLast4: '1234',
        merchant: 'Refund',
        balanceMinor: 1450000,
        timestampMs: 1_766_100_000_000,
        confidence: 0.9,
        isAmbiguous: false,
        isManualOverride: false,
        categoryTag: 'Banking',
      },
    ];

    const msgs: SmsMessageItem[] = [
      {
        id: 20,
        conversationId: 101,
        address: 'VK-ICICIB',
        body: 'Dear Customer, Avbl Bal in A/c XX5678 is INR 45,210.50 as on 28 Dec.',
        direction: 'incoming',
        timestampMs: 1_766_200_000_000,
        isRead: true,
        isStarred: false,
        categoryId: 'banking',
        categorySource: 'rule',
        status: 'received',
      },
    ];

    const accounts = aggregateFinanceAccounts(txs, msgs);
    expect(accounts.length).toBe(2);
    expect(accounts[0].label).toBe('ICICI XX5678');
    expect(accounts[0].balanceMinor).toBe(4521050);
    expect(accounts[1].label).toBe('HDFC XX1234');
    expect(accounts[1].balanceMinor).toBe(1450000);
  });
});
