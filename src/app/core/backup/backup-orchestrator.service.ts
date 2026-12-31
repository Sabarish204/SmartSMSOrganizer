import { Injectable, inject, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { BackupMetadataRow } from '../../data-access/models/db-entities';
import { SettingsRepository } from '../../data-access/repositories/settings.repository';
import {
  DEVICE_INFO_PLUGIN,
  GOOGLE_AUTH_PLUGIN,
  SECURE_STORAGE_PLUGIN,
} from '../native/native-plugins';
import { AppLoggerService } from '../services/app-logger.service';
import { BackupCryptoService } from './backup-crypto.service';
import { BackupSerializerService } from './backup-serializer.service';
import {
  DriveApiError,
  DriveBackupAppProperties,
  GoogleDriveClientService,
} from './google-drive-client.service';

export const SECURE_KEY_ACCESS_TOKEN = 'gdrive.access_token';
export const SECURE_KEY_ACCOUNT_EMAIL = 'gdrive.account_email';
export const SECURE_KEY_BACKUP_PASSPHRASE = 'backup.cached_passphrase';
export const MAX_DRIVE_BACKUPS = 3;

export type BackupPhase = 'idle' | 'serializing' | 'encrypting' | 'uploading' | 'done' | 'error';

export interface RunBackupResult {
  backupId: string;
  driveFileId: string | null;
  status: 'success' | 'failed';
  messageCount: number;
  encryptedSizeBytes: number;
  errorMessage?: string;
}

export function buildBackupFileName(schemaVersion: number, backupId: string, nowMs = Date.now()): string {
  const stamp = new Date(nowMs).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const shortId = backupId.slice(0, 8);
  return `smartsms_backup_v${schemaVersion}_${stamp}_${shortId}.enc`;
}

/**
 * Orchestrates encrypted Google Drive backups:
 * Native 1-tap OAuth / silent token refresh -> Wi-Fi check -> serialize ->
 * gzip + AES-256-GCM encrypt -> Drive appDataFolder upload with retry -> record backup_metadata row.
 * NEVER logs passphrases, OAuth tokens, SMS content, or keys.
 */
@Injectable({ providedIn: 'root' })
export class BackupOrchestratorService {
  private readonly serializer = inject(BackupSerializerService);
  private readonly crypto = inject(BackupCryptoService);
  private readonly drive = inject(GoogleDriveClientService);
  private readonly settingsRepo = inject(SettingsRepository);
  private readonly googleAuth = inject(GOOGLE_AUTH_PLUGIN);
  private readonly secureStorage = inject(SECURE_STORAGE_PLUGIN);
  private readonly deviceInfo = inject(DEVICE_INFO_PLUGIN);
  private readonly logger = inject(AppLoggerService);

  readonly phase = signal<BackupPhase>('idle');
  readonly progress = signal(0);
  private autoBackupInFlight = false;

  async connectWithGoogleNative(): Promise<{ connected: boolean; email: string }> {
    const res = await this.googleAuth.authorize();
    const label = 'Google Drive (Connected)';
    await this.saveOAuthToken(res.accessToken, label);
    this.logger.info('Backup', 'Connected Google Drive account via native AuthorizationClient');
    return { connected: true, email: label };
  }

  async saveOAuthToken(accessToken: string, email?: string): Promise<void> {
    await this.secureStorage.set({ key: SECURE_KEY_ACCESS_TOKEN, value: accessToken });
    if (email) {
      await this.secureStorage.set({ key: SECURE_KEY_ACCOUNT_EMAIL, value: email });
    }
  }

  async ensureFreshToken(): Promise<string | null> {
    if (Capacitor.isNativePlatform()) {
      try {
        const refreshed = await this.googleAuth.getAccessTokenSilent();
        if (refreshed.accessToken) {
          await this.secureStorage.set({
            key: SECURE_KEY_ACCESS_TOKEN,
            value: refreshed.accessToken,
          });
          return refreshed.accessToken;
        }
      } catch {
        // Fallback to cached token when offline or if user previously pasted a manual token.
      }
    }
    const stored = await this.secureStorage.get({ key: SECURE_KEY_ACCESS_TOKEN });
    return stored.value;
  }

  async saveCachedPassphrase(passphrase: string): Promise<void> {
    await this.secureStorage.set({ key: SECURE_KEY_BACKUP_PASSPHRASE, value: passphrase });
  }

  async getCachedPassphrase(): Promise<string | null> {
    const res = await this.secureStorage.get({ key: SECURE_KEY_BACKUP_PASSPHRASE });
    return res.value;
  }

  async hasCachedPassphrase(): Promise<boolean> {
    const res = await this.secureStorage.has({ key: SECURE_KEY_BACKUP_PASSPHRASE });
    return res.exists;
  }

  async clearCachedPassphrase(): Promise<void> {
    await this.secureStorage.remove({ key: SECURE_KEY_BACKUP_PASSPHRASE });
  }

  async isConnected(): Promise<boolean> {
    const res = await this.secureStorage.has({ key: SECURE_KEY_ACCESS_TOKEN });
    return res.exists;
  }

  async getConnectedAccountEmail(): Promise<string | null> {
    const res = await this.secureStorage.get({ key: SECURE_KEY_ACCOUNT_EMAIL });
    return res.value;
  }

  async disconnectGoogleDrive(): Promise<void> {
    const stored = await this.secureStorage.get({ key: SECURE_KEY_ACCESS_TOKEN });
    if (stored.value) {
      await this.drive.revokeTokenBestEffort(stored.value);
    }
    await this.secureStorage.remove({ key: SECURE_KEY_ACCESS_TOKEN });
    await this.secureStorage.remove({ key: SECURE_KEY_ACCOUNT_EMAIL });
    await this.secureStorage.remove({ key: SECURE_KEY_BACKUP_PASSPHRASE });
    this.logger.info('Backup', 'Disconnected Google Drive account');
  }

  /**
   * Automatically runs a silent encrypted backup when scheduled (daily/weekly),
   * connected, Wi-Fi condition is met, and passphrase is cached in Android Keystore.
   */
  async maybeRunScheduledAutoBackup(): Promise<void> {
    if (!Capacitor.isNativePlatform() || this.autoBackupInFlight) return;
    if (this.phase() !== 'idle' && this.phase() !== 'done' && this.phase() !== 'error') return;

    this.autoBackupInFlight = true;
    try {
      const connected = await this.isConnected();
      if (!connected) return;

      const freq = await this.settingsRepo.getPreference<'manual' | 'daily' | 'weekly'>(
        'backup.frequency',
        'daily'
      );
      if (freq === 'manual') return;

      const cachedPass = await this.getCachedPassphrase();
      if (!cachedPass) return;

      const last = await this.settingsRepo.getLastSuccessfulBackup();
      const lastAt = last?.completed_at ?? last?.started_at ?? 0;
      const intervalMs = freq === 'daily' ? 24 * 3_600_000 : 7 * 24 * 3_600_000;
      if (Date.now() - lastAt < intervalMs) return;

      const wifiOnly = await this.settingsRepo.getPreference<boolean>('backup.wifi_only', true);
      const net = await this.deviceInfo.getNetworkType();
      if (!net.connected || (wifiOnly && !net.isWifi)) return;

      await this.runBackup({
        passphrase: cachedPass,
        backupType: freq,
        wifiOnly,
      });
    } catch {
      // Silent background failure must never interrupt app usage.
    } finally {
      this.autoBackupInFlight = false;
    }
  }

  async runBackup(options: {
    passphrase: string;
    backupType: 'manual' | 'daily' | 'weekly';
    wifiOnly: boolean;
    maxRetries?: number;
    kdfIterations?: number;
  }): Promise<RunBackupResult> {
    const backupId = `bkp_${Date.now()}_${Math.random().toString(16).slice(2, 8)}`;
    const startedAt = Date.now();
    this.phase.set('serializing');
    this.progress.set(10);

    try {
      const token = await this.ensureFreshToken();
      if (!token) {
        return await this.recordFailure(backupId, options.backupType, startedAt, 'Google Drive is not connected.');
      }

      const net = await this.deviceInfo.getNetworkType();
      if (!net.connected) {
        return await this.recordFailure(backupId, options.backupType, startedAt, 'No internet connection available.');
      }
      if (options.wifiOnly && !net.isWifi) {
        return await this.recordFailure(
          backupId,
          options.backupType,
          startedAt,
          'Waiting for unmetered Wi-Fi connection.'
        );
      }

      const info = await this.deviceInfo.getInfo();
      const payload = await this.serializer.exportPayload({
        appVersion: info.appVersion,
        deviceLabel: `${info.manufacturer} ${info.model}`.trim(),
      });

      this.phase.set('encrypting');
      this.progress.set(40);
      const encrypted = await this.crypto.encryptPayload(
        JSON.stringify(payload),
        options.passphrase,
        options.kdfIterations
      );

      this.phase.set('uploading');
      this.progress.set(70);
      const fileName = buildBackupFileName(payload.schemaVersion, backupId, startedAt);
      const props: DriveBackupAppProperties = {
        schemaVersion: String(payload.schemaVersion),
        appVersion: payload.appVersion,
        backupType: options.backupType,
        createdAtMs: String(startedAt),
        messageCount: String(payload.data.messages.length),
        plainSizeBytes: String(encrypted.plainSizeBytes),
        keyId: encrypted.keyId,
        sha256Ciphertext: encrypted.sha256Ciphertext,
      };

      const uploaded = await this.uploadWithRetry(
        token,
        fileName,
        encrypted.bytes,
        props,
        options.maxRetries ?? 2
      );

      const meta: BackupMetadataRow = {
        id: backupId,
        drive_file_id: uploaded.id,
        schema_version: payload.schemaVersion,
        app_version: payload.appVersion,
        backup_type: options.backupType,
        status: 'success',
        size_bytes: encrypted.encryptedSizeBytes,
        message_count: payload.data.messages.length,
        sha256_ciphertext: encrypted.sha256Ciphertext,
        encryption_alg: 'AES-256-GCM',
        key_id: encrypted.keyId,
        error_message: null,
        started_at: startedAt,
        completed_at: Date.now(),
      };
      await this.settingsRepo.recordBackup(meta);
      await this.pruneOldBackupsBestEffort(token, MAX_DRIVE_BACKUPS);

      this.phase.set('done');
      this.progress.set(100);
      this.logger.info('Backup', 'Encrypted backup uploaded', {
        type: options.backupType,
        messageCount: meta.message_count,
        sizeBytes: meta.size_bytes,
      });

      return {
        backupId,
        driveFileId: uploaded.id,
        status: 'success',
        messageCount: meta.message_count,
        encryptedSizeBytes: meta.size_bytes,
      };
    } catch (err) {
      const sanitized = err instanceof Error ? err.message : 'Backup failed.';
      return this.recordFailure(backupId, options.backupType, startedAt, sanitized);
    }
  }

  private async pruneOldBackupsBestEffort(accessToken: string, keepCount = MAX_DRIVE_BACKUPS): Promise<void> {
    try {
      const files = await this.drive.listBackups(accessToken);
      if (files.length <= keepCount) return;
      const sorted = [...files].sort((a, b) => {
        const ta = Date.parse(a.createdTime) || 0;
        const tb = Date.parse(b.createdTime) || 0;
        return tb - ta;
      });
      const toDelete = sorted.slice(keepCount);
      for (const file of toDelete) {
        await this.drive.deleteBackup(accessToken, file.id);
      }
      this.logger.info('Backup', 'Pruned old Drive backups', {
        deleted: toDelete.length,
        kept: keepCount,
      });
    } catch {
      // Best-effort retention cleanup must never fail a newly uploaded backup.
    }
  }

  private async uploadWithRetry(
    accessToken: string,
    fileName: string,
    bytes: Uint8Array,
    props: DriveBackupAppProperties,
    maxRetries: number
  ): Promise<{ id: string; name: string }> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        return await this.drive.uploadEncryptedBackup(accessToken, fileName, bytes, props);
      } catch (err) {
        lastError = err;
        const retryable =
          err instanceof DriveApiError && err.code === 'RATE_LIMITED';
        if (!retryable || attempt === maxRetries) {
          throw err;
        }
        await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
      }
    }
    throw lastError;
  }

  private async recordFailure(
    backupId: string,
    backupType: 'manual' | 'daily' | 'weekly',
    startedAt: number,
    errorMessage: string
  ): Promise<RunBackupResult> {
    this.phase.set('error');
    this.progress.set(0);
    await this.settingsRepo.recordBackup({
      id: backupId,
      drive_file_id: null,
      schema_version: 1,
      app_version: '1.0',
      backup_type: backupType,
      status: 'failed',
      size_bytes: 0,
      message_count: 0,
      sha256_ciphertext: null,
      encryption_alg: 'AES-256-GCM',
      key_id: 'none',
      error_message: errorMessage,
      started_at: startedAt,
      completed_at: Date.now(),
    });
    this.logger.warn('Backup', 'Backup attempt failed', { reason: errorMessage });
    return {
      backupId,
      driveFileId: null,
      status: 'failed',
      messageCount: 0,
      encryptedSizeBytes: 0,
      errorMessage,
    };
  }
}
