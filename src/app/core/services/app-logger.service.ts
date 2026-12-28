import { Injectable, isDevMode } from '@angular/core';

const SENSITIVE_KEY_PATTERN =
  /otp|body|message|text|content|password|passphrase|secret|token|key|amount|phone|address|sender/i;

export type LogMeta = Record<string, string | number | boolean | null | undefined>;

/**
 * Privacy-first logger.
 * Never logs SMS bodies, OTP codes, phone numbers, financial amounts, tokens, or encryption keys.
 */
@Injectable({ providedIn: 'root' })
export class AppLoggerService {
  info(scope: string, event: string, meta?: LogMeta): void {
    if (!isDevMode()) return;
    const safe = this.sanitize(meta);
    console.warn(`[SmartSMS:${scope}] ${event}`, safe ?? '');
  }

  warn(scope: string, event: string, meta?: LogMeta): void {
    const safe = this.sanitize(meta);
    console.warn(`[SmartSMS:${scope}] ${event}`, safe ?? '');
  }

  error(scope: string, event: string, errorCode?: string): void {
    console.error(`[SmartSMS:${scope}] ${event}`, errorCode ? { code: errorCode } : '');
  }

  private sanitize(meta?: LogMeta): LogMeta | undefined {
    if (!meta) return undefined;
    const output: LogMeta = {};
    for (const [k, v] of Object.entries(meta)) {
      output[k] = SENSITIVE_KEY_PATTERN.test(k) ? '[REDACTED]' : v;
    }
    return output;
  }
}
