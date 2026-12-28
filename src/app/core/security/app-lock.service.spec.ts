import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { SECURE_STORAGE_PLUGIN } from '../native/native-plugins';
import type { SecureStoragePluginContract } from '../native/plugins.types';
import { AppLockService } from './app-lock.service';

describe('AppLockService', () => {
  let vault: Map<string, string>;
  let secureMock: SecureStoragePluginContract;
  let service: AppLockService;

  beforeEach(() => {
    vault = new Map<string, string>();
    secureMock = {
      set: vi.fn(async ({ key, value }) => { vault.set(key, value); }),
      get: vi.fn(async ({ key }) => ({ value: vault.get(key) ?? null })),
      remove: vi.fn(async ({ key }) => { vault.delete(key); }),
      has: vi.fn(async ({ key }) => ({ exists: vault.has(key) })),
      setScreenSecurity: vi.fn(async ({ enabled }) => ({ enabled })),
      isBiometricAvailable: vi.fn(async () => ({ available: true, biometryType: 'strong' as const })),
      authenticateBiometric: vi.fn(async () => ({ authenticated: true })),
    };

    TestBed.configureTestingModule({
      providers: [{ provide: SECURE_STORAGE_PLUGIN, useValue: secureMock }],
    });
    service = TestBed.inject(AppLockService);
  });

  it('enables biometric lock, auto-locks after delay, and unlocks on auth success', async () => {
    const enabled = await service.setEnabled(true);
    expect(enabled).toBe(true);
    expect(service.isEnabled()).toBe(true);

    await service.setAutoLockDelay(60);
    service.onAppBackgrounded(1_000_000);
    service.onAppForegrounded(1_030_000); // 30s < 60s -> stays unlocked
    expect(service.isLocked()).toBe(false);

    service.onAppBackgrounded(1_000_000);
    service.onAppForegrounded(1_070_000); // 70s >= 60s -> locks
    expect(service.isLocked()).toBe(true);

    const unlocked = await service.unlock();
    expect(unlocked).toBe(true);
    expect(service.isLocked()).toBe(false);
  });

  it('refuses enabling lock when biometrics are unavailable and toggles FLAG_SECURE', async () => {
    vi.mocked(secureMock.isBiometricAvailable).mockResolvedValue({ available: false, biometryType: 'none' });
    const enabled = await service.setEnabled(true);
    expect(enabled).toBe(false);
    expect(service.authError()).toBeTruthy();

    await service.setFlagSecure(true);
    expect(service.flagSecureEnabled()).toBe(true);
    expect(secureMock.setScreenSecurity).toHaveBeenCalledWith({ enabled: true });
  });

  it('initializes locked when previously enabled and enforces saved FLAG_SECURE', async () => {
    vault.set('security.app_lock_enabled', 'true');
    vault.set('security.flag_secure', 'true');
    await service.initialize();

    expect(service.isEnabled()).toBe(true);
    expect(service.isLocked()).toBe(true);
    expect(secureMock.setScreenSecurity).toHaveBeenCalledWith({ enabled: true });
  });
});
