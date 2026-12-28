import { extractOtp } from './otp.engine';

describe('otp.engine', () => {
  it('extracts leading and trailing numeric OTP codes with expiry', () => {
    const r1 = extractOtp('482913 is your OTP for card payment. Valid for 5 minutes. Do not share.');
    expect(r1?.otpCode).toBe('482913');
    expect(r1?.expiresInMinutes).toBe(5);
    expect(r1?.isDeliveryPin).toBe(false);

    const r2 = extractOtp('Your verification code is 719044. Expires in 10 mins.');
    expect(r2?.otpCode).toBe('719044');
    expect(r2?.expiresInMinutes).toBe(10);
  });

  it('extracts prefixed alphanumeric OTP and delivery PINs', () => {
    expect(extractOtp('G-492018 is your Google verification code.')?.otpCode).toBe('G-492018');

    const pin = extractOtp('Your Amazon package is out for delivery. Delivery PIN: 551920.');
    expect(pin?.otpCode).toBe('551920');
    expect(pin?.isDeliveryPin).toBe(true);
  });

  it('does not false-match amounts, account masks, dates, or years', () => {
    expect(extractOtp('Sent Rs.1450.00 from A/c **4821 on 27-12-2026 via UPI.')).toBeNull();
    expect(extractOtp('Save Rs.5000 on your next holiday package!')).toBeNull();
    expect(extractOtp('Your order #403-9910 has shipped.')).toBeNull();
  });
});
