import { Injectable, inject, signal } from '@angular/core';
import { SECURE_STORAGE_PLUGIN } from '../native/native-plugins';

export const KEY_LOCK_ENABLED = 'security.app_lock_enabled';
export const KEY_LOCK_DELAY_SEC = 'security.app_lock_delay_sec';
export const KEY_FLAG_SECURE = 'security.flag_secure';

export type AutoLockDelaySec = 0 | 60 | 300 | 900;

/**
 * Coordinates BiometricPrompt app lock, background auto-lock timeouts,
 * and native Android FLAG_SECURE screenshot/recents protection.
 */
@Injectable({ providedIn: 'root' })
export class AppLockService {
  private readonly secureStorage = inject(SECURE_STORAGE_PLUGIN);

  readonly isEnabled = signal(false);
  readonly isLocked = signal(false);
  readonly flagSecureEnabled = signal(false);
  readonly autoLockDelaySec = signal<AutoLockDelaySec>(60);
  readonly biometricAvailable = signal(false);
  readonly authError = signal<string | null>(null);

  private backgroundedAtMs: number | null = null;

  async initialize(): Promise<void> {
    const [avail, enabledRes, delayRes, secureRes] = await Promise.all([
      this.secureStorage.isBiometricAvailable(),
      this.secureStorage.get({ key: KEY_LOCK_ENABLED }),
      this.secureStorage.get({ key: KEY_LOCK_DELAY_SEC }),
      this.secureStorage.get({ key: KEY_FLAG_SECURE }),
    ]);

    this.biometricAvailable.set(avail.available);
    const enabled = enabledRes.value === 'true';
    this.isEnabled.set(enabled);

    const parsedDelay = Number(delayRes.value ?? 60);
    if (parsedDelay === 0 || parsedDelay === 60 || parsedDelay === 300 || parsedDelay === 900) {
      this.autoLockDelaySec.set(parsedDelay);
    }

    const flagSecure = secureRes.value === 'true';
    this.flagSecureEnabled.set(flagSecure);
    await this.secureStorage.setScreenSecurity({ enabled: flagSecure });

    if (enabled) {
      this.isLocked.set(true);
    }
  }

  async setEnabled(enabled: boolean): Promise<boolean> {
    if (enabled) {
      const avail = await this.secureStorage.isBiometricAvailable();
      this.biometricAvailable.set(avail.available);
      if (!avail.available) {
        this.authError.set('Biometric authentication is not enrolled on this device.');
        return false;
      }
      const ok = await this.unlock();
      if (!ok) return false;
    }

    await this.secureStorage.set({ key: KEY_LOCK_ENABLED, value: String(enabled) });
    this.isEnabled.set(enabled);
    if (!enabled) this.isLocked.set(false);
    this.authError.set(null);
    return true;
  }

  async setAutoLockDelay(delaySec: AutoLockDelaySec): Promise<void> {
    await this.secureStorage.set({ key: KEY_LOCK_DELAY_SEC, value: String(delaySec) });
    this.autoLockDelaySec.set(delaySec);
  }

  async setFlagSecure(enabled: boolean): Promise<void> {
    await this.secureStorage.set({ key: KEY_FLAG_SECURE, value: String(enabled) });
    await this.secureStorage.setScreenSecurity({ enabled });
    this.flagSecureEnabled.set(enabled);
  }

  onAppBackgrounded(nowMs = Date.now()): void {
    this.backgroundedAtMs = nowMs;
  }

  onAppForegrounded(nowMs = Date.now()): void {
    if (!this.isEnabled() || this.backgroundedAtMs === null) return;
    const elapsedSec = (nowMs - this.backgroundedAtMs) / 1000;
    this.backgroundedAtMs = null;
    if (elapsedSec >= this.autoLockDelaySec()) {
      this.isLocked.set(true);
    }
  }

  async unlock(): Promise<boolean> {
    this.authError.set(null);
    const res = await this.secureStorage.authenticateBiometric({
      title: 'Unlock SmartSMS Organizer',
      subtitle: 'Verify your fingerprint to view messages',
    });
    if (res.authenticated) {
      this.isLocked.set(false);
      return true;
    }
    this.authError.set('Authentication cancelled or failed. Try again.');
    return false;
  }
}
