import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { NodeSqliteDriver } from '../../../testing/node-sqlite.driver';
import { DatabaseService } from '../../data-access/database/database.service';
import { SettingsRepository } from '../../data-access/repositories/settings.repository';
import { SmsRepository } from '../../data-access/repositories/sms.repository';
import { DEVICE_INFO_PLUGIN, SECURE_STORAGE_PLUGIN } from '../native/native-plugins';
import type { DeviceInfoPluginContract, SecureStoragePluginContract } from '../native/plugins.types';
import { BackupOrchestratorService } from './backup-orchestrator.service';
import { DriveApiError, GoogleDriveClientService } from './google-drive-client.service';

describe('BackupOrchestratorService', () => {
  let db: DatabaseService;
  let orchestrator: BackupOrchestratorService;
  let smsRepo: SmsRepository;
  let settingsRepo: SettingsRepository;
  let drive: GoogleDriveClientService;
  let vault: Map<string, string>;
  let networkState: { connected: boolean; isWifi: boolean };

  beforeEach(async () => {
    vault = new Map<string, string>();
    networkState = { connected: true, isWifi: true };

    const secureMock: SecureStoragePluginContract = {
      set: vi.fn(async ({ key, value }) => { vault.set(key, value); }),
      get: vi.fn(async ({ key }) => ({ value: vault.get(key) ?? null })),
      remove: vi.fn(async ({ key }) => { vault.delete(key); }),
      has: vi.fn(async ({ key }) => ({ exists: vault.has(key) })),
      setScreenSecurity: vi.fn(async ({ enabled }) => ({ enabled })),
      isBiometricAvailable: vi.fn(async () => ({ available: true, biometryType: 'strong' as const })),
      authenticateBiometric: vi.fn(async () => ({ authenticated: true })),
    };

    const deviceMock: DeviceInfoPluginContract = {
      getInfo: vi.fn(async () => ({
        manufacturer: 'OnePlus',
        model: '15R',
        androidVersion: '16',
        sdkInt: 36,
        appVersion: '1.0',
        appBuild: '1',
        isBatteryOptimizationIgnored: true,
        hasDualSim: true,
        supportsDynamicColor: true,
      })),
      requestIgnoreBatteryOptimization: vi.fn(async () => ({ opened: true })),
      getNetworkType: vi.fn(async () => networkState),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: SECURE_STORAGE_PLUGIN, useValue: secureMock },
        { provide: DEVICE_INFO_PLUGIN, useValue: deviceMock },
      ],
    });

    db = TestBed.inject(DatabaseService);
    orchestrator = TestBed.inject(BackupOrchestratorService);
    smsRepo = TestBed.inject(SmsRepository);
    settingsRepo = TestBed.inject(SettingsRepository);
    drive = TestBed.inject(GoogleDriveClientService);

    await db.initialize(new NodeSqliteDriver());
    await smsRepo.ingestMessage({
      address: 'VM-HDFCBK',
      body: 'Sent Rs.100 to Test Cafe',
      direction: 'incoming',
      status: 'received',
      timestampMs: 1_766_900_000_000,
      isRead: true,
      categoryId: 'transactions',
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await db.close();
  });

  it('serializes SQLite, encrypts, retries transient 429, uploads, and records history', async () => {
    await orchestrator.saveOAuthToken('tok-abc', 'user@example.com');
    const uploadSpy = vi
      .spyOn(drive, 'uploadEncryptedBackup')
      .mockRejectedValueOnce(new DriveApiError(429, 'RATE_LIMITED', 'Retry me'))
      .mockResolvedValueOnce({ id: 'drive-file-99', name: 'backup.enc' });

    const res = await orchestrator.runBackup({
      passphrase: 'StrongBackupPass#2026',
      backupType: 'manual',
      wifiOnly: true,
      kdfIterations: 10_000,
    });

    expect(res.status).toBe('success');
    expect(res.driveFileId).toBe('drive-file-99');
    expect(res.messageCount).toBe(1);
    expect(uploadSpy).toHaveBeenCalledTimes(2);

    const last = await settingsRepo.getLastSuccessfulBackup();
    expect(last?.drive_file_id).toBe('drive-file-99');
    expect(last?.encryption_alg).toBe('AES-256-GCM');
  });

  it('blocks upload when Wi-Fi-only is enabled on cellular and records failed history', async () => {
    await orchestrator.saveOAuthToken('tok-abc');
    networkState = { connected: true, isWifi: false };
    const uploadSpy = vi.spyOn(drive, 'uploadEncryptedBackup');

    const res = await orchestrator.runBackup({
      passphrase: 'StrongBackupPass#2026',
      backupType: 'daily',
      wifiOnly: true,
      kdfIterations: 10_000,
    });

    expect(res.status).toBe('failed');
    expect(res.errorMessage).toContain('Wi-Fi');
    expect(uploadSpy).not.toHaveBeenCalled();
    expect((await settingsRepo.getBackupHistory())[0].status).toBe('failed');
  });

  it('revokes token and purges SecureStorage on disconnect', async () => {
    const revokeSpy = vi.spyOn(drive, 'revokeTokenBestEffort').mockResolvedValue(undefined);
    await orchestrator.saveOAuthToken('tok-revoke', 'user@example.com');
    await orchestrator.disconnectGoogleDrive();

    expect(revokeSpy).toHaveBeenCalledWith('tok-revoke');
    expect(vault.size).toBe(0);
    expect(await orchestrator.getConnectedAccountEmail()).toBeNull();
  });

  it('automatically prunes older Google Drive backups beyond the latest 3 after upload', async () => {
    await orchestrator.saveOAuthToken('tok-retain', 'user@example.com');
    vi.spyOn(drive, 'uploadEncryptedBackup').mockResolvedValue({ id: 'b5', name: 'b5.enc' });
    vi.spyOn(drive, 'listBackups').mockResolvedValue([
      { id: 'b1', name: 'b1.enc', createdTime: '2026-12-27T10:00:00Z', size: 100, appProperties: {} },
      { id: 'b5', name: 'b5.enc', createdTime: '2026-12-31T10:00:00Z', size: 100, appProperties: {} },
      { id: 'b3', name: 'b3.enc', createdTime: '2026-12-29T10:00:00Z', size: 100, appProperties: {} },
      { id: 'b2', name: 'b2.enc', createdTime: '2026-12-28T10:00:00Z', size: 100, appProperties: {} },
      { id: 'b4', name: 'b4.enc', createdTime: '2026-12-30T10:00:00Z', size: 100, appProperties: {} },
    ]);
    const deleteSpy = vi.spyOn(drive, 'deleteBackup').mockResolvedValue(undefined);

    const res = await orchestrator.runBackup({
      passphrase: 'StrongBackupPass#2026',
      backupType: 'manual',
      wifiOnly: true,
      kdfIterations: 10_000,
    });

    expect(res.status).toBe('success');
    expect(deleteSpy).toHaveBeenCalledTimes(2);
    expect(deleteSpy).toHaveBeenCalledWith('tok-retain', 'b2');
    expect(deleteSpy).toHaveBeenCalledWith('tok-retain', 'b1');
  });
});
