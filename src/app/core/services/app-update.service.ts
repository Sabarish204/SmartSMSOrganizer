import { Injectable, inject, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { APP_UPDATER_PLUGIN, DEVICE_INFO_PLUGIN } from '../native/native-plugins';
import {
  AvailableUpdateInfo,
  GitHubReleaseResponse,
  parseSha256ForAsset,
  resolveAvailableUpdate,
} from '../utils/app-update.util';
import { AppLoggerService } from './app-logger.service';
import { ToastService } from './toast.service';

const RELEASES_LATEST_URL =
  'https://api.github.com/repos/Sabarish204/SmartSMSOrganizer/releases/latest';
const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
const KEY_LAST_CHECK = 'smartsms.last_update_check_ms';
const KEY_DISMISSED_TAG = 'smartsms.dismissed_update_tag';
const KEY_LAST_CLEANED_BUILD = 'smartsms.last_cleaned_apk_build';

export type UpdatePhase = 'idle' | 'downloading' | 'verifying' | 'installing';

@Injectable({ providedIn: 'root' })
export class AppUpdateService {
  private readonly deviceInfo = inject(DEVICE_INFO_PLUGIN);
  private readonly updater = inject(APP_UPDATER_PLUGIN);
  private readonly toast = inject(ToastService);
  private readonly logger = inject(AppLoggerService);

  readonly installedVersion = signal('2.11');
  readonly installedBuild = signal<number | null>(null);
  readonly availableUpdate = signal<AvailableUpdateInfo | null>(null);
  readonly showPrompt = signal(false);
  readonly checking = signal(false);
  readonly downloading = signal(false);
  readonly progress = signal(0);
  readonly phase = signal<UpdatePhase>('idle');
  readonly error = signal<string | null>(null);
  readonly needsInstallPermission = signal(false);
  readonly lastStatusNote = signal<string | null>(null);

  private listenerRemove: (() => Promise<void>) | null = null;

  async initOnLaunch(): Promise<void> {
    if (!Capacitor.isNativePlatform()) return;
    try {
      const info = await this.deviceInfo.getInfo();
      this.installedVersion.set(info.appVersion || '2.11');
      const buildNum = Number.parseInt(info.appBuild, 10);
      this.installedBuild.set(Number.isFinite(buildNum) ? buildNum : null);

      const cleanedBuild = this.readStorage(KEY_LAST_CLEANED_BUILD);
      if (info.appBuild && cleanedBuild !== info.appBuild) {
        await this.updater.clearCachedUpdates();
        this.writeStorage(KEY_LAST_CLEANED_BUILD, info.appBuild);
      }
    } catch {
      // Ignore info read errors silently on launch.
    }

    await this.checkForUpdates({ manual: false });
  }

  async checkForUpdates(options?: { manual?: boolean }): Promise<AvailableUpdateInfo | null> {
    const manual = options?.manual ?? false;
    if (this.checking() || this.downloading()) return this.availableUpdate();

    if (!manual) {
      const lastMs = Number.parseInt(this.readStorage(KEY_LAST_CHECK) ?? '0', 10);
      if (Number.isFinite(lastMs) && Date.now() - lastMs < CHECK_INTERVAL_MS) {
        return null;
      }
    }

    this.checking.set(true);
    if (manual) {
      this.error.set(null);
      this.lastStatusNote.set('Checking GitHub Releases…');
    }

    try {
      const info = await this.getInstalledInfoSafe();
      const response = await fetch(RELEASES_LATEST_URL, {
        headers: {
          Accept: 'application/vnd.github+json',
        },
      });
      this.writeStorage(KEY_LAST_CHECK, String(Date.now()));

      if (response.status === 404) {
        this.availableUpdate.set(null);
        this.lastStatusNote.set('No public release published yet');
        if (manual) this.toast.show('No public release published yet', 'info');
        return null;
      }
      if (!response.ok) {
        throw new Error(`GitHub returned HTTP ${response.status}`);
      }

      const release = (await response.json()) as GitHubReleaseResponse;
      const update = resolveAvailableUpdate(release, info.version, info.build);
      this.availableUpdate.set(update);

      if (!update) {
        this.lastStatusNote.set('Up to date');
        if (manual) this.toast.show(`SmartSMS v${info.version} is up to date`, 'success');
        return null;
      }

      this.lastStatusNote.set(`Update available: v${update.versionName}`);
      const dismissedTag = this.readStorage(KEY_DISMISSED_TAG);
      if (manual || dismissedTag !== update.tagName) {
        this.needsInstallPermission.set(false);
        this.error.set(null);
        this.showPrompt.set(true);
      }
      return update;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to check for updates';
      this.logger.warn('Updater', 'Update check failed', { msg });
      if (manual) {
        this.lastStatusNote.set('Update check failed');
        this.toast.show(msg, 'warning');
      }
      return null;
    } finally {
      this.checking.set(false);
    }
  }

  async startDownloadAndInstall(): Promise<void> {
    const update = this.availableUpdate();
    if (!update || this.downloading()) return;

    if (!Capacitor.isNativePlatform()) {
      window.open(update.releaseUrl, '_blank', 'noopener');
      return;
    }

    this.error.set(null);
    this.needsInstallPermission.set(false);

    const perm = await this.updater.canInstallPackages();
    if (!perm.granted) {
      this.needsInstallPermission.set(true);
      this.error.set(
        'Allow "Install unknown apps" permission once for SmartSMS Organizer, then tap Update now again.'
      );
      return;
    }

    this.downloading.set(true);
    this.progress.set(0);
    this.phase.set('downloading');

    try {
      const expectedSha256 = await this.fetchExpectedSha256(update);
      const handle = await this.updater.addListener('downloadProgress', (evt) => {
        this.progress.set(evt.progress);
        this.phase.set(evt.phase);
      });
      this.listenerRemove = handle.remove;

      await this.updater.downloadAndInstall({
        apkUrl: update.apkUrl,
        fileName: update.apkName,
        expectedSha256: expectedSha256 ?? undefined,
      });

      this.toast.show('Opening Android installer…', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Update download failed';
      if (/permission|unknown apps/i.test(msg)) {
        this.needsInstallPermission.set(true);
      }
      this.error.set(msg);
      this.toast.show('Update could not start', 'warning');
    } finally {
      if (this.listenerRemove) {
        try {
          await this.listenerRemove();
        } catch {
          // Ignore listener removal errors.
        }
        this.listenerRemove = null;
      }
      this.downloading.set(false);
      this.phase.set('idle');
    }
  }

  async openInstallSettings(): Promise<void> {
    await this.updater.openInstallPermissionSettings();
  }

  dismissPrompt(): void {
    if (this.downloading()) return;
    const update = this.availableUpdate();
    if (update) {
      this.writeStorage(KEY_DISMISSED_TAG, update.tagName);
    }
    this.showPrompt.set(false);
  }

  openPromptIfAvailable(): void {
    if (this.availableUpdate()) {
      this.error.set(null);
      this.showPrompt.set(true);
    }
  }

  private async fetchExpectedSha256(update: AvailableUpdateInfo): Promise<string | null> {
    if (!update.checksumUrl) return null;
    try {
      const res = await fetch(update.checksumUrl);
      if (!res.ok) return null;
      const text = await res.text();
      return parseSha256ForAsset(text, update.apkName);
    } catch {
      return null;
    }
  }

  private async getInstalledInfoSafe(): Promise<{ version: string; build: number | null }> {
    if (Capacitor.isNativePlatform()) {
      try {
        const info = await this.deviceInfo.getInfo();
        const buildNum = Number.parseInt(info.appBuild, 10);
        this.installedVersion.set(info.appVersion || this.installedVersion());
        this.installedBuild.set(Number.isFinite(buildNum) ? buildNum : null);
        return {
          version: info.appVersion || this.installedVersion(),
          build: Number.isFinite(buildNum) ? buildNum : null,
        };
      } catch {
        // Fallback to cached signal values.
      }
    }
    return { version: this.installedVersion(), build: this.installedBuild() };
  }

  private readStorage(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  private writeStorage(key: string, value: string): void {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Ignore storage errors.
    }
  }
}
