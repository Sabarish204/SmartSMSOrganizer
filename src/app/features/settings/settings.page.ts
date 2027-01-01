import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  LucideArrowLeft,
  LucideArrowLeftRight,
  LucideBell,
  LucideClock,
  LucideCloudUpload,
  LucideContrast,
  LucideDownload,
  LucideFilter,
  LucideFlag,
  LucideInfo,
  LucideMessageSquare,
  LucidePalette,
  LucideRefreshCw,
  LucideShieldCheck,
  LucideTrash,
  LucideX,
} from '@lucide/angular';
import { BackupOrchestratorService } from '../../core/backup/backup-orchestrator.service';
import {
  BackupFrequency,
  evaluateBackupHealth,
} from '../../core/backup/backup-schedule.util';
import { NOTIFICATION_PLUGIN } from '../../core/native/native-plugins';
import { AppUpdateService } from '../../core/services/app-update.service';
import { SmsSyncService } from '../../core/services/sms-sync.service';
import { SyntheticDataService } from '../../core/services/synthetic-data.service';
import { ThemeService } from '../../core/services/theme.service';
import { ToastService } from '../../core/services/toast.service';
import { DatabaseService } from '../../data-access/database/database.service';
import { SettingsRepository } from '../../data-access/repositories/settings.repository';
import { formatRelativeTime } from '../../shared/utils/formatters';

@Component({
  selector: 'app-settings-page',
  standalone: true,
  imports: [
    RouterLink,
    LucideArrowLeft,
    LucideFlag,
    LucideRefreshCw,
    LucideCloudUpload,
    LucideClock,
    LucideDownload,
    LucideFilter,
    LucideTrash,
    LucideBell,
    LucideArrowLeftRight,
    LucidePalette,
    LucideContrast,
    LucideShieldCheck,
    LucideMessageSquare,
    LucideInfo,
    LucideX,
  ],
  template: `
    <div class="settings-shell">
      <header class="slate-header">
        <a class="back-btn" routerLink="/messages" aria-label="Back to messages">
          <svg lucideArrowLeft [size]="22"></svg>
        </a>
        <h1>Settings</h1>
      </header>

      <div class="settings-list">
        <button type="button" class="s-row" (click)="statusOpen.set(true)">
          <svg lucideFlag [size]="21" class="s-ic"></svg>
          <span class="s-label">App status</span>
          <span class="s-val">{{ store.isDefaultSmsApp() ? 'Default SMS app' : 'Not default' }}</span>
        </button>

        <button type="button" class="s-row" (click)="grantAndSync()">
          <svg lucideRefreshCw [size]="21" class="s-ic" [class.spin]="smsSync.isSyncing()"></svg>
          <span class="s-label">Sync &amp; permissions</span>
          <span class="s-val">{{ store.readSmsPermission() === 'granted' ? store.totalMessages() + ' msgs' : 'Grant SMS' }}</span>
        </button>

        <a class="s-row" routerLink="/backup">
          <svg lucideCloudUpload [size]="21" class="s-ic"></svg>
          <span class="s-label">Backup &amp; restore</span>
        </a>

        <a class="s-row" routerLink="/settings/backups">
          <svg lucideClock [size]="21" class="s-ic"></svg>
          <span class="s-label">Past backups &amp; status</span>
          <span class="s-val">{{ backupStatusLabel() }}</span>
        </a>

        <a class="s-row" routerLink="/settings/rules">
          <svg lucideFilter [size]="21" class="s-ic"></svg>
          <span class="s-label">Message rules</span>
        </a>

        <a class="s-row" routerLink="/settings/trash">
          <svg lucideTrash [size]="21" class="s-ic"></svg>
          <span class="s-label">Trash</span>
          <span class="s-val">Restore</span>
        </a>

        <button type="button" class="s-row" (click)="openNotifications()">
          <svg lucideBell [size]="21" class="s-ic"></svg>
          <span class="s-label">Notifications</span>
        </button>

        <button type="button" class="s-row" (click)="toggleSwipeAction()">
          <svg lucideArrowLeftRight [size]="21" class="s-ic"></svg>
          <span class="s-label">Swipe actions</span>
          <span class="s-val">{{ store.swipeAction() === 'tab_change' ? 'Tab change' : 'Archive / Read' }}</span>
        </button>

        <button type="button" class="s-row" (click)="cycleTheme()">
          <svg lucidePalette [size]="21" class="s-ic"></svg>
          <span class="s-label">Theme</span>
          <span class="s-val">{{ themeLabel() }}</span>
        </button>

        <div class="s-row">
          <svg lucideContrast [size]="21" class="s-ic"></svg>
          <span class="s-label">Use system theme</span>
          <button
            type="button"
            class="toggle-btn"
            [class.on]="theme.mode() === 'system'"
            aria-label="Toggle system theme"
            (click)="toggleSystemTheme()"
          ></button>
        </div>

        <div class="s-row">
          <svg lucideShieldCheck [size]="21" class="s-ic"></svg>
          <span class="s-label">Enable security for Finance</span>
          <button
            type="button"
            class="toggle-btn"
            [class.on]="store.financeSecurityEnabled()"
            aria-label="Toggle Finance biometric lock"
            (click)="store.financeSecurityEnabled.set(!store.financeSecurityEnabled())"
          ></button>
        </div>

        <div class="s-row">
          <svg lucideMessageSquare [size]="21" class="s-ic"></svg>
          <span class="s-label">Show quick replies</span>
          <button
            type="button"
            class="toggle-btn"
            [class.on]="store.showQuickReplies()"
            aria-label="Toggle quick replies"
            (click)="store.showQuickReplies.set(!store.showQuickReplies())"
          ></button>
        </div>

        <a class="s-row" routerLink="/settings/privacy">
          <svg lucideShieldCheck [size]="21" class="s-ic"></svg>
          <span class="s-label">Privacy &amp; App Lock</span>
        </a>

        <button type="button" class="s-row" [disabled]="appUpdate.checking()" (click)="checkForUpdates()">
          <svg lucideDownload [size]="21" class="s-ic"></svg>
          <span class="s-label">Check for updates</span>
          <span class="s-val">{{ updateStatusLabel() }}</span>
        </button>

        <button type="button" class="s-row" (click)="aboutOpen.set(true)">
          <svg lucideInfo [size]="21" class="s-ic"></svg>
          <span class="s-label">About</span>
          <span class="s-val">v2.19</span>
        </button>
      </div>

      @if (statusOpen()) {
        <div class="sheet-backdrop" (click)="statusOpen.set(false)" role="presentation">
          <div class="sheet-panel" (click)="$event.stopPropagation()" (keydown.escape)="statusOpen.set(false)" role="dialog" aria-label="App status">
            <div class="sheet-header">
              <h2>App status &amp; permissions</h2>
              <button type="button" class="icon-btn" aria-label="Close" (click)="statusOpen.set(false)">
                <svg lucideX [size]="18"></svg>
              </button>
            </div>
            <p class="muted-note">
              SMS: <strong>{{ store.readSmsPermission() }}</strong> · DB: <strong>{{ db.status() }}</strong> · Synced: <strong>{{ store.totalMessages() }}</strong>
            </p>
            @if (smsSync.lastError(); as err) {
              <p class="diag-err">{{ err }}</p>
            } @else if (db.lastError(); as dbErr) {
              <p class="diag-err">{{ dbErr }}</p>
            } @else {
              <p class="muted-note">
                On Android 15/16 sideloaded APKs, if SMS permission is blocked, open <strong>App Info</strong> → ⋮ → <strong>Allow restricted settings</strong> → allow SMS &amp; Contacts.
              </p>
            }
            <div class="sheet-actions">
              <button type="button" class="btn-primary" (click)="setDefaultSms()">
                {{ store.isDefaultSmsApp() ? 'Default SMS Active' : 'Set Default SMS' }}
              </button>
              <button type="button" class="btn-secondary" (click)="grantAndSync()">Grant &amp; Sync</button>
              <button type="button" class="btn-secondary" (click)="openDefaultApps()">Default Apps</button>
              <button type="button" class="btn-secondary" (click)="openAppInfo()">App Info</button>
            </div>
          </div>
        </div>
      }

      @if (aboutOpen()) {
        <div class="sheet-backdrop" (click)="aboutOpen.set(false)" role="presentation">
          <div class="sheet-panel" (click)="$event.stopPropagation()" (keydown.escape)="aboutOpen.set(false)" role="dialog" aria-label="About SmartSMS Organizer">
            <div class="sheet-header">
              <h2>SmartSMS Organizer</h2>
              <button type="button" class="icon-btn" aria-label="Close" (click)="aboutOpen.set(false)">
                <svg lucideX [size]="18"></svg>
              </button>
            </div>
            <p class="muted-note">Version 2.19 (Midnight Minimal UI). Offline SMS organizer with inline notification reply &amp; grouping, saved drafts, 5s Undo &amp; Trash, auto-detected bill/travel reminders, opt-in OTP auto-cleanup, Finance CSV export, scheduled SMS send, in-chat search, per-contact SIM memory, Daily/Weekly/Monthly AES-256-GCM Drive backup, and built-in GitHub Releases updater.</p>
          </div>
        </div>
      }
    </div>
  `,
  styles: `
    .settings-shell {
      min-height: 100%;
      max-width: 720px;
      margin: 0 auto;
      padding-bottom: calc(var(--bottom-nav-height) + var(--safe-bottom) + 20px);
      background: var(--bg-app);
      color: var(--text-primary);
    }
    .slate-header {
      position: sticky;
      top: 0;
      z-index: 10;
      display: flex;
      align-items: center;
      gap: 12px;
      padding: calc(var(--safe-top) + 12px) 12px 14px;
      background: var(--bg-header-slate);
      border-bottom: 1px solid var(--divider);
    }
    .slate-header h1 { margin: 0; font-size: 22px; font-weight: 400; color: var(--text-primary); }
    .back-btn {
      width: 40px; height: 40px; border-radius: 50%;
      display: grid; place-items: center; color: var(--text-primary); text-decoration: none;
    }
    .settings-list { display: flex; flex-direction: column; }
    .s-row {
      display: flex;
      align-items: center;
      gap: 18px;
      width: 100%;
      min-height: 58px;
      padding: 0 20px;
      border: none;
      border-bottom: 1px solid var(--divider);
      background: transparent;
      color: var(--text-primary);
      font-size: 16px;
      text-align: left;
      text-decoration: none;
      cursor: pointer;
    }
    .s-row:active { background: rgba(255, 255, 255, 0.04); }
    .s-ic { color: var(--text-primary); opacity: 0.9; flex-shrink: 0; }
    .s-label { flex: 1; }
    .s-val { font-size: 14px; color: var(--text-muted); white-space: nowrap; }
    .spin { animation: rotate 0.8s linear infinite; }
    @keyframes rotate { to { transform: rotate(360deg); } }
    .diag-err { font-size: 13px; color: var(--danger); line-height: 1.4; }
    .sheet-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 14px; }
  `,
})
export class SettingsPageComponent implements OnInit {
  readonly theme = inject(ThemeService);
  readonly store = inject(SyntheticDataService);
  readonly smsSync = inject(SmsSyncService);
  readonly appUpdate = inject(AppUpdateService);
  readonly db = inject(DatabaseService);
  private readonly settingsRepo = inject(SettingsRepository);
  private readonly backupOrchestrator = inject(BackupOrchestratorService);
  private readonly notifications = inject(NOTIFICATION_PLUGIN);
  private readonly toast = inject(ToastService);

  readonly statusOpen = signal(false);
  readonly aboutOpen = signal(false);
  readonly backupStatusLabel = signal('View');

  ngOnInit(): void {
    void this.smsSync.refreshStatus();
    void this.loadBackupStatus();
  }

  private async loadBackupStatus(): Promise<void> {
    if (this.db.status() !== 'ready') return;
    try {
      const [connected, hasPass, freq, lastSuccess, recent] = await Promise.all([
        this.backupOrchestrator.isConnected().catch(() => false),
        this.backupOrchestrator.hasCachedPassphrase().catch(() => false),
        this.settingsRepo.getPreference<BackupFrequency>('backup.frequency', 'daily'),
        this.settingsRepo.getLastSuccessfulBackup(),
        this.settingsRepo.getBackupHistory(1),
      ]);
      const latestFailed = recent[0]?.status === 'failed';
      const lastOkAt = lastSuccess?.completed_at ?? lastSuccess?.started_at ?? null;
      const health = evaluateBackupHealth(
        lastOkAt,
        freq,
        freq !== 'manual' && connected && hasPass
      );
      if (health === 'never_backed_up') {
        this.backupStatusLabel.set(latestFailed ? 'Last failed' : 'Not backed up');
      } else if (health === 'overdue') {
        this.backupStatusLabel.set('Due now');
      } else if (lastOkAt) {
        this.backupStatusLabel.set(
          latestFailed ? `Failed · ok ${formatRelativeTime(lastOkAt)}` : formatRelativeTime(lastOkAt)
        );
      }
    } catch {
      this.backupStatusLabel.set('View');
    }
  }

  themeLabel(): string {
    const m = this.theme.mode();
    if (m === 'dark') return 'Midnight';
    if (m === 'light') return 'Light';
    return 'System';
  }

  cycleTheme(): void {
    const next = this.theme.mode() === 'dark' ? 'light' : 'dark';
    this.theme.setMode(next);
  }

  toggleSystemTheme(): void {
    this.theme.setMode(this.theme.mode() === 'system' ? 'dark' : 'system');
  }

  toggleSwipeAction(): void {
    this.store.swipeAction.set(
      this.store.swipeAction() === 'tab_change' ? 'archive_read' : 'tab_change'
    );
  }

  async openNotifications(): Promise<void> {
    try {
      await this.notifications.openNotificationSettings();
    } catch {
      this.toast.show('Open system notification settings on device', 'info');
    }
  }

  async setDefaultSms(): Promise<void> {
    const granted = await this.smsSync.requestDefaultSmsRole();
    this.toast.show(
      granted ? 'SmartSMS Organizer is now default SMS app' : 'Could not set default — try Default Apps',
      granted ? 'success' : 'warning'
    );
  }

  async openDefaultApps(): Promise<void> {
    await this.smsSync.openDefaultAppsSettings();
  }

  async openAppInfo(): Promise<void> {
    await this.smsSync.openAppSettings();
  }

  async grantAndSync(): Promise<void> {
    const res = await this.smsSync.requestPermissionsAndSync();
    if (this.store.readSmsPermission() === 'granted' && this.db.status() === 'ready') {
      this.toast.show(`Synced ${res.processed} SMS messages`, 'success');
    } else if (this.smsSync.lastError()) {
      this.statusOpen.set(true);
    }
  }

  updateStatusLabel(): string {
    if (this.appUpdate.checking()) return 'Checking…';
    const available = this.appUpdate.availableUpdate();
    if (available) return `v${available.versionName} available`;
    return this.appUpdate.lastStatusNote() ?? `v${this.appUpdate.installedVersion()}`;
  }

  async checkForUpdates(): Promise<void> {
    if (this.appUpdate.availableUpdate()) {
      this.appUpdate.openPromptIfAvailable();
      return;
    }
    await this.appUpdate.checkForUpdates({ manual: true });
  }
}
