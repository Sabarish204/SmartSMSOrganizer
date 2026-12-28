import { parseTransaction } from './transaction-parser.engine';

describe('transaction-parser.engine', () => {
  it('parses UPI debit SMS into integer minor units with full metadata', () => {
    const tx = parseTransaction(
      'VM-HDFCBK',
      'Sent Rs.1,450.50 from HDFC Bank A/c **4821 to Blue Tokai Coffee on 27-12-26 via UPI. Ref 636129840112. Avl Bal Rs.42,180.50.'
    );
    expect(tx).not.toBeNull();
    expect(tx?.txType).toBe('debit');
    expect(tx?.amountMinor).toBe(145050);
    expect(tx?.currency).toBe('INR');
    expect(tx?.bankName).toBe('HDFC Bank');
    expect(tx?.accountLast4).toBe('4821');
    expect(tx?.merchant).toBe('Blue Tokai Coffee');
    expect(tx?.referenceNo).toBe('636129840112');
    expect(tx?.balanceMinor).toBe(4218050);
    expect(tx?.isAmbiguous).toBe(false);
  });

  it('parses salary credit, refund, and bill due messages', () => {
    const credit = parseTransaction(
      'AD-ICICIB',
      'Your A/c XX3190 is credited with INR 78,500.00 from Acme Corp on 27-12-26.'
    );
    expect(credit?.txType).toBe('credit');
    expect(credit?.amountMinor).toBe(7_850_000);
    expect(credit?.bankName).toBe('ICICI Bank');

    const refund = parseTransaction(
      'VM-HDFCBK',
      'Refund of Rs.649.00 credited to HDFC Bank A/c **4821 from Zomato. Ref 635982011244.'
    );
    expect(refund?.txType).toBe('refund');
    expect(refund?.amountMinor).toBe(64900);

    const bill = parseTransaction(
      'JM-BESCOM',
      'Electricity bill of Rs.2,340.00 is due on 30-12-2026.'
    );
    expect(bill?.txType).toBe('bill_due');
    expect(bill?.isAmbiguous).toBe(true);
  });

  it('rejects OTP messages and promotional loan bait', () => {
    expect(parseTransaction('VK-SBIOTP', '482913 is your OTP for online payment of Rs.1,299.00. Do not share.')).toBeNull();
    expect(parseTransaction('JD-LOANSP', 'Pre-approved instant loan Rs.5,00,000 zero docs apply now!')).toBeNull();
    expect(parseTransaction('CP-SWIGGY', 'You could save Rs.500 on dinner today!')).toBeNull();
  });
});
