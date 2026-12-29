import { ClassificationRuleRow } from '../../data-access/models/db-entities';
import { classifySms, safeRegexTest } from './classifier.engine';

describe('classifier.engine', () => {
  it('routes messages accurately across core SMS categories', () => {
    expect(classifySms('VK-SBIOTP', '482913 is your OTP for payment. Valid for 5 minutes.').categoryId).toBe('otp');
    expect(classifySms('JD-LOANSP', 'Pre-approved instant loan click bit.ly/xyz').categoryId).toBe('spam');
    expect(classifySms('AX-INDIGO', 'PNR K9X2MP confirmed: Flight BLR to DEL Terminal 1').categoryId).toBe('travel');
    expect(classifySms('JM-BESCOM', 'Electricity bill of Rs.2340 is due on 30-12-2026').categoryId).toBe('bills');
    expect(classifySms('VM-HDFCBK', 'Debited Rs.890.00 from HDFC Bank A/c **4821 to Swiggy Ref 1122334455').categoryId).toBe('transactions');
    expect(classifySms('BP-AMZNIN', 'Your package is out for delivery today. Delivery PIN: 551920.').categoryId).toBe('business');
    expect(classifySms('CP-SWIGGY', 'Flat 60% OFF! Apply coupon DEMO60').categoryId).toBe('offers');
    expect(classifySms('BZ-MEGASL', 'New Year Clearance Sale is live! Shop now.').categoryId).toBe('promotions');
    expect(classifySms('+919800000101', 'Are we meeting at 7 PM?', { isSavedContact: true }).categoryId).toBe('personal');
    expect(classifySms('+919800000999', 'Hi is this the carpool number?').categoryId).toBe('unknown');
    expect(classifySms('AX-HDFCBN-P', 'Best deal alert! Get a Loan of Rs. 86000').categoryId).toBe('promotions');
    expect(classifySms('JK-KOTAKB-P', 'Dear Customer, Bills due? Get instant credit').categoryId).toBe('promotions');
    expect(classifySms('JM-HDFCBK-S', 'A transaction of Rs. 15.00 was made using your card').categoryId).toBe('transactions');
    expect(classifySms('AD-IPBMSG-S', 'Dear Customer, thank you for contacting us').categoryId).toBe('business');
    expect(classifySms('+919800000102', 'Please send your account number for the loan EMI', { isSavedContact: true }).categoryId).toBe('personal');
  });

  it('honors blocked senders and user-defined rule priority', () => {
    const customRule: ClassificationRuleRow = {
      id: 'rule-coffee',
      name: 'Coffee as Business',
      match_field: 'body',
      match_type: 'contains',
      pattern: 'Blue Tokai',
      target_category_id: 'business',
      priority: 5,
      is_enabled: 1,
      is_user_defined: 1,
      hit_count: 0,
      created_at: 1,
      updated_at: 1,
    };

    const blocked = classifySms('VM-HDFCBK', 'Debited Rs.500', { blockedSenders: new Set(['VM-HDFCBK']) });
    expect(blocked.categoryId).toBe('spam');

    const overridden = classifySms('VM-HDFCBK', 'Sent Rs.450 to Blue Tokai', { userRules: [customRule] });
    expect(overridden.categoryId).toBe('business');
    expect(overridden.source).toBe('user_rule');
    expect(overridden.matchedRuleId).toBe('rule-coffee');
  });

  it('blocks obvious ReDoS nested quantifier regexes safely', () => {
    expect(safeRegexTest('(a+)+$', 'aaaaaaaaaaaaaaaaaaaa!')).toBe(false);
    expect(safeRegexTest('[unclosed', 'hello')).toBe(false);
    expect(safeRegexTest('\\buber\\b', 'Your Uber cab is arriving')).toBe(true);
  });
});
