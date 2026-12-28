import { MESSAGE_CATEGORIES, getCategoryMeta } from './category.model';

describe('category.model', () => {
  it('defines all 12 unique smart SMS categories', () => {
    expect(MESSAGE_CATEGORIES.length).toBe(12);
    const ids = new Set(MESSAGE_CATEGORIES.map((c) => c.id));
    expect(ids.size).toBe(12);
  });

  it('returns matching metadata for known category IDs', () => {
    const otp = getCategoryMeta('otp');
    expect(otp.label).toBe('OTP');
    expect(otp.colorVar).toBe('--cat-otp');
  });
});
