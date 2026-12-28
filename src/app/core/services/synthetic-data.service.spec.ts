import { TestBed } from '@angular/core/testing';
import { SyntheticDataService } from './synthetic-data.service';

describe('SyntheticDataService', () => {
  let service: SyntheticDataService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(SyntheticDataService);
  });

  it('loads synthetic conversations, OTPs, transactions, and reminders', () => {
    expect(service.conversations().length).toBeGreaterThanOrEqual(10);
    expect(service.otpMessages().length).toBeGreaterThanOrEqual(2);
    expect(service.transactions().length).toBeGreaterThanOrEqual(5);
    expect(service.upcomingReminders().length).toBeGreaterThanOrEqual(2);
  });

  it('supports pinning, sending synthetic replies, and marking read', () => {
    const conv = service.getConversation(3)!;
    const beforePinned = conv.isPinned;
    const beforeCount = service.getMessagesForConversation(3).length;

    service.togglePin(3);
    expect(service.getConversation(3)?.isPinned).toBe(!beforePinned);

    service.sendSyntheticReply(3, 'On my way!', 1);
    expect(service.getMessagesForConversation(3).length).toBe(beforeCount + 1);
    expect(service.getConversation(3)?.defaultSimSlot).toBe(1);

    service.markConversationRead(3);
    expect(service.getConversation(3)?.unreadCount).toBe(0);
  });

  it('supports manual category override and blocking/unblocking senders', () => {
    service.overrideMessageCategory(101, 'banking');
    expect(service.messages().find((m) => m.id === 101)?.categoryId).toBe('banking');
    expect(service.messages().find((m) => m.id === 101)?.categorySource).toBe('manual');

    service.blockSender('XX-TESTSPAM', 'Test spam');
    const added = service.blockedSenders().find((b) => b.address === 'XX-TESTSPAM');
    expect(added).toBeTruthy();

    service.unblockSender(added!.id);
    expect(service.blockedSenders().some((b) => b.address === 'XX-TESTSPAM')).toBe(false);
  });
});
