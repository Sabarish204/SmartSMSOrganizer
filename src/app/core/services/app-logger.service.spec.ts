import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { AppLoggerService } from './app-logger.service';

describe('AppLoggerService', () => {
  let logger: AppLoggerService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    logger = TestBed.inject(AppLoggerService);
  });

  it('redacts sensitive metadata fields before logging', () => {
    const spy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    logger.warn('SmsReader', 'event', {
      otpCode: '123456',
      body: 'Secret bank message',
      accessToken: 'ya29.secret',
      phoneNumber: '+919999999999',
      amountMinor: 50000,
      batchCount: 25,
    });

    expect(spy).toHaveBeenCalledWith('[SmartSMS:SmsReader] event', {
      otpCode: '[REDACTED]',
      body: '[REDACTED]',
      accessToken: '[REDACTED]',
      phoneNumber: '[REDACTED]',
      amountMinor: '[REDACTED]',
      batchCount: 25,
    });

    spy.mockRestore();
  });
});
