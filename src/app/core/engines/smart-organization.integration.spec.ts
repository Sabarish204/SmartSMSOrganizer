import { TestBed } from '@angular/core/testing';
import { NodeSqliteDriver } from '../../../testing/node-sqlite.driver';
import { DatabaseService } from '../../data-access/database/database.service';
import { FinanceRepository } from '../../data-access/repositories/finance.repository';
import { SmsRepository } from '../../data-access/repositories/sms.repository';
import { SmartOrganizationService } from './smart-organization.service';

describe('SmartOrganizationService SQLite Integration', () => {
  let db: DatabaseService;
  let organizer: SmartOrganizationService;
  let smsRepo: SmsRepository;
  let financeRepo: FinanceRepository;

  beforeEach(async () => {
    TestBed.configureTestingModule({});
    db = TestBed.inject(DatabaseService);
    organizer = TestBed.inject(SmartOrganizationService);
    smsRepo = TestBed.inject(SmsRepository);
    financeRepo = TestBed.inject(FinanceRepository);
    await db.initialize(new NodeSqliteDriver());
  });

  afterEach(async () => {
    await db.close();
  });

  it('classifies incoming SMS, persists OTP and parsed transaction, and remembers manual sender corrections', async () => {
    const txRes = await organizer.classifyAndIngest({
      address: 'VM-HDFCBK',
      body: 'Sent Rs.1,450.00 from HDFC Bank A/c **4821 to Blue Tokai via UPI. Ref 636129840112.',
      direction: 'incoming',
      status: 'received',
      timestampMs: 1_766_862_000_000,
      isRead: false,
    });
    expect(txRes.classification.categoryId).toBe('transactions');
    expect((await financeRepo.getTotals()).debitMinor).toBe(145000);

    const otpRes = await organizer.classifyAndIngest({
      address: 'VK-SBIOTP',
      body: '482913 is your OTP for online payment. Valid for 5 minutes.',
      direction: 'incoming',
      status: 'received',
      timestampMs: 1_766_862_100_000,
      isRead: false,
    });
    expect(otpRes.classification.categoryId).toBe('otp');
    expect((await smsRepo.getRecentOtps())[0].otp_code).toBe('482913');

    // Manual user correction with "remember for sender" creates a high-priority user rule
    const firstConv = (await smsRepo.getConversationsPage({ limit: 10, offset: 0 })).items.find(
      (c) => c.sender_address === 'VM-HDFCBK'
    )!;
    await organizer.applyManualCorrection({
      messageId: txRes.messageId!,
      conversationId: firstConv.id,
      senderAddress: 'VM-HDFCBK',
      newCategoryId: 'banking',
      rememberForSender: true,
    });

    // Future message from VM-HDFCBK now routes to 'banking' via remembered user rule
    const nextRes = await organizer.classifyAndIngest({
      address: 'VM-HDFCBK',
      body: 'Sent Rs.300.00 from HDFC Bank A/c **4821 to Cafe via UPI. Ref 636129840999.',
      direction: 'incoming',
      status: 'received',
      timestampMs: 1_766_862_200_000,
      isRead: false,
    });
    expect(nextRes.classification.categoryId).toBe('banking');
    expect(nextRes.classification.source).toBe('user_rule');
  });
});
