import { extractReminderFromSms } from './reminder-extractor.engine';

describe('reminder-extractor.engine', () => {
  const REF = new Date(2027, 0, 1, 10, 0, 0).getTime(); // 01 Jan 2027

  it('extracts credit card bill due date and amount', () => {
    const r = extractReminderFromSms(
      'VM-HDFCBK',
      'Your HDFC credit card bill of Rs. 12,450.50 is due on 15 Jan 2027.',
      REF
    );
    expect(r).not.toBeNull();
    expect(r?.reminderType).toBe('bill');
    expect(r?.amountMinor).toBe(1_245_050);
    expect(new Date(r!.dueAtMs).getDate()).toBe(15);
    expect(new Date(r!.dueAtMs).getMonth()).toBe(0);
  });

  it('ignores already paid bill confirmations', () => {
    const r = extractReminderFromSms(
      'VM-HDFCBK',
      'Thank you for your payment of Rs. 12,450.50 towards credit card bill due on 15 Jan.',
      REF
    );
    expect(r).toBeNull();
  });

  it('extracts flight PNR travel reminders', () => {
    const r = extractReminderFromSms(
      'AD-INDIGO',
      'IndiGo flight 6E-204 PNR AB12CD departs on 20/01/2027. Happy journey!',
      REF
    );
    expect(r).not.toBeNull();
    expect(r?.reminderType).toBe('travel');
    expect(r?.title).toContain('AB12CD');
    expect(new Date(r!.dueAtMs).getDate()).toBe(20);
  });

  it('extracts appointment reminders with tomorrow keyword', () => {
    const r = extractReminderFromSms(
      'AX-CLINIC',
      'Your dental consultation appointment is confirmed for tomorrow.',
      REF
    );
    expect(r).not.toBeNull();
    expect(r?.reminderType).toBe('appointment');
    expect(new Date(r!.dueAtMs).getDate()).toBe(2);
  });
});
