import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  LucideCircleCheck,
  LucideCircleX,
  LucideCloudDownload,
  LucideCloudUpload,
  LucideFileDown,
  LucideFileUp,
  LucideLock,
  LucideRefreshCw,
  LucideTrash,
  LucideTriangleExclamationPoint,
  LucideWifi,
  LucideX,
} from '@lucide/angular';
import { BackupCryptoService } from '../../core/backup/backup-crypto.service';
import {
  BackupOrchestratorService,
  buildBackupFileName,
} from '../../core/backup/backup-orchestrator.service';
import { BackupSerializerService } from '../../core/backup/backup-serializer.service';
import {
  DriveBackupPreview,
  RestoreOrchestratorService,
  RestoreSummary,
} from '../../core/backup/restore-orchestrator.service';
import { BackupHistoryItem } from '../../core/models/sms.model';
import { DEVICE_INFO_PLUGIN } from '../../core/native/native-plugins';
import { SmsSyncService } from '../../core/services/sms-sync.service';
import { SyntheticDataService } from '../../core/services/synthetic-data.service';
import { ToastService } from '../../core/services/toast.service';
import { DatabaseService } from '../../data-access/database/database.service';
import { SettingsRepository } from '../../data-access/repositories/settings.repository';
import { AppCardComponent } from '../../shared/components/app-card/app-card.component';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { SectionHeaderComponent } from '../../shared/components/section-header/section-header.component';
import { formatBytes, formatRelativeTime } from '../../shared/utils/formatters';

type BackupModal =
  | null
  | 'connect'
  | 'drive-backup'
  | 'local-export'
  | 'drive-restore'
  | 'local-import';

const PREF_BACKUP_FREQ = 'backup.frequency';
const PREF_BACKUP_WIFI = 'backup.wifi_only';

@Component({
  selector: 'app-backup-page',
  standalone: true,
  imports: [
    FormsModule,
    LucideCloudUpload,
    LucideCloudDownload,
    LucideFileDown,
    LucideFileUp,
    LucideLock,
    LucideRefreshCw,
    LucideTrash,
    LucideWifi,
    LucideTriangleExclamationPoint,
    LucideCircleCheck,
    LucideCircleX,
    LucideX,
    PageHeaderComponent,
    SectionHeaderComponent,
    AppCardComponent,
  ],
  template: `
    <div class="page-shell">
      <app-page-header
        title="Backup & Restore"
        subtitle="Encrypted Google Drive & local backups"
        backLink="/settings"
      />

      <app-card [elevated]="true">
        <div class="status-top">
          <div class="status-info">
            <div class="label-sm">Google Drive Status</div>
            <strong class="status-title">
              {{ driveConnected() ? 'Connected' : 'Not Connected' }}
            </strong>
            <div class="muted-note">
              @if (driveConnected() && accountEmail()) {
                {{ accountEmail() }} · appDataFolder scope
              } @else {
                Scope: drive.appdata (private hidden app folder)
              }
            </div>
          </div>
          @if (driveConnected()) {
            <button type="button" class="btn-secondary btn-sm" (click)="disconnectDrive()">
              Disconnect
            </button>
          } @else {
            <button type="button" class="btn-primary btn-sm" (click)="openModal('connect')">
              Connect
            </button>
          }
        </div>

        <div class="action-grid">
          <button
            type="button"
            class="btn-primary"
            [disabled]="isBusy()"
            (click)="driveConnected() ? openModal('drive-backup') : openModal('connect')"
          >
            <svg lucideCloudUpload [size]="16"></svg>
            Back Up Now
          </button>
          <button
            type="button"
            class="btn-secondary"
            [disabled]="isBusy()"
            (click)="driveConnected() ? loadCloudBackups() : openModal('connect')"
          >
            <svg lucideCloudDownload [size]="16"></svg>
            Restore
          </button>
        </div>

        @if (isBusy()) {
          <div class="progress-wrap" role="status">
            <div class="progress-label">
              <span>{{ activeStatusLabel() }}</span>
              <span>{{ activeProgress() }}%</span>
            </div>
            <div class="progress-track">
              <div class="progress-fill" [style.width.%]="activeProgress()"></div>
            </div>
          </div>
        }
      </app-card>

      <app-section-header title="Encrypted Local File (.enc)" />
      <app-card>
        <p class="muted-note local-note">
          Works completely offline — no Google OAuth setup required. Uses the same
          <strong>PBKDF2-HMAC-SHA256 + AES-256-GCM</strong> encryption envelope.
        </p>
        <div class="action-grid">
          <button
            type="button"
            class="btn-secondary"
            [disabled]="isBusy()"
            (click)="openModal('local-export')"
          >
            <svg lucideFileDown [size]="16"></svg>
            Export .enc
          </button>
          <label class="btn-secondary file-label" [class.disabled]="isBusy()">
            <svg lucideFileUp [size]="16"></svg>
            Import .enc
            <input
              type="file"
              accept=".enc,application/octet-stream"
              class="sr-only"
              [disabled]="isBusy()"
              (change)="onLocalFileSelected($event)"
            />
          </label>
        </div>
      </app-card>

      <div class="preview-banner key-warn">
        <svg lucideTriangleExclamationPoint [size]="18"></svg>
        <span>
          <strong>AES-256-GCM Encryption:</strong> Keys are never stored inside backups. If your
          passphrase is lost and your device is reset, backups cannot be decrypted.
        </span>
      </div>

      @if (lastSummary(); as sum) {
        <app-card>
          <div class="summary-head">
            <svg lucideCircleCheck [size]="18" class="ok-ic"></svg>
            <strong>Restore Complete</strong>
          </div>
          <p class="muted-note">
            Inserted {{ sum.insertedMessages }} messages ({{ sum.skippedDuplicates }} duplicates
            skipped), {{ sum.restoredTransactions }} transactions, {{ sum.restoredReminders }}
            reminders.
          </p>
          @if (sum.systemRestoreSkippedReason) {
            <p class="muted-note">{{ sum.systemRestoreSkippedReason }}</p>
          } @else if (sum.systemInserted > 0 || sum.systemSkipped > 0) {
            <p class="muted-note">
              System SMS: {{ sum.systemInserted }} restored, {{ sum.systemSkipped }} skipped.
            </p>
          }
        </app-card>
      }

      @if (lastError(); as err) {
        <div class="preview-banner err-banner" role="alert">
          <svg lucideCircleX [size]="18"></svg>
          <span>{{ err }}</span>
        </div>
      }

      <app-section-header title="Schedule & Preferences" />
      <app-card>
        <div class="chip-row">
          <button
            type="button"
            class="chip"
            [class.active]="frequency() === 'manual'"
            (click)="setFrequency('manual')"
          >
            Manual
          </button>
          <button
            type="button"
            class="chip"
            [class.active]="frequency() === 'daily'"
            (click)="setFrequency('daily')"
          >
            Daily
          </button>
          <button
            type="button"
            class="chip"
            [class.active]="frequency() === 'weekly'"
            (click)="setFrequency('weekly')"
          >
            Weekly
          </button>
        </div>
        <div class="pref-row">
          <div class="pref-left">
            <svg lucideWifi [size]="18"></svg>
            <div>
              <div class="label-bold">Wi-Fi only</div>
              <div class="muted-note">Avoid mobile data during uploads</div>
            </div>
          </div>
          <button
            type="button"
            class="toggle-btn"
            [class.on]="wifiOnly()"
            aria-label="Toggle Wi-Fi only backups"
            (click)="toggleWifiOnly()"
          ></button>
        </div>
        <div class="pref-row">
          <div class="pref-left">
            <svg lucideLock [size]="18"></svg>
            <div>
              <div class="label-bold">Encryption</div>
              <div class="muted-note">PBKDF2-HMAC-SHA256 (210k) + AES-256-GCM</div>
            </div>
          </div>
          <span class="enc-pill">Active</span>
        </div>
      </app-card>

      @if (driveConnected()) {
        <app-section-header title="Cloud Backups (appDataFolder)" />
        <app-card>
          <div class="cloud-head">
            <span class="muted-note">{{ cloudBackups().length }} encrypted archive(s)</span>
            <button type="button" class="chip" [disabled]="isBusy()" (click)="loadCloudBackups()">
              <svg lucideRefreshCw [size]="13" [class.spin]="restoreOrchestrator.phase() === 'listing'"></svg>
              Refresh
            </button>
          </div>
          @if (cloudBackups().length === 0) {
            <p class="muted-note">No backups found in Google Drive appDataFolder yet.</p>
          } @else {
            <div class="list-stack cloud-list">
              @for (item of cloudBackups(); track item.fileId) {
                <div class="hist-row cloud-row">
                  <div class="hist-left">
                    <svg lucideCloudDownload [size]="18" class="ok-ic"></svg>
                    <div>
                      <div class="label-bold">{{ item.backupType }} · {{ item.messageCount }} msgs</div>
                      <div class="muted-note">
                        {{ bytes(item.sizeBytes) }} · v{{ item.schemaVersion }} ·
                        {{ item.keyId.slice(0, 8) || 'key' }}
                      </div>
                    </div>
                  </div>
                  <div class="cloud-btns">
                    <button type="button" class="chip" (click)="selectCloudRestore(item)">
                      Restore
                    </button>
                    <button
                      type="button"
                      class="mini-del"
                      aria-label="Delete cloud backup"
                      (click)="deleteCloud(item.fileId)"
                    >
                      <svg lucideTrash [size]="14"></svg>
                    </button>
                  </div>
                </div>
              }
            </div>
          }
        </app-card>
      }

      <app-section-header title="Backup History" />
      @if (history().length === 0) {
        <app-card>
          <p class="muted-note">No backups recorded yet on this device.</p>
        </app-card>
      } @else {
        <div class="list-stack">
          @for (item of history(); track item.id) {
            <app-card>
              <div class="hist-row">
                <div class="hist-left">
                  @if (item.status === 'success') {
                    <svg lucideCircleCheck [size]="20" class="ok-ic"></svg>
                  } @else {
                    <svg lucideCircleX [size]="20" class="fail-ic"></svg>
                  }
                  <div>
                    <div class="label-bold">
                      {{ item.backupType }} backup · {{ relative(item.createdAtMs) }}
                    </div>
                    <div class="muted-note">
                      @if (item.status === 'success') {
                        {{ item.messageCount }} msgs · {{ bytes(item.sizeBytes) }} · key
                        {{ item.keyId.slice(0, 8) }}
                      } @else {
                        {{ item.errorMessage }}
                      }
                    </div>
                  </div>
                </div>
              </div>
            </app-card>
          }
        </div>
      }

      @if (activeModal(); as modal) {
        <div class="sheet-backdrop" (click)="closeModal()" role="presentation">
          <div
            class="sheet-panel"
            (click)="$event.stopPropagation()"
            (keydown.escape)="closeModal()"
            role="dialog"
            aria-label="Backup action"
          >
            <div class="sheet-header">
              <h2>{{ modalTitle(modal) }}</h2>
              <button type="button" class="icon-btn" aria-label="Close" (click)="closeModal()">
                <svg lucideX [size]="18"></svg>
              </button>
            </div>

            @if (modal === 'connect') {
              <p class="muted-note">
                Stored encrypted in hardware <strong>AndroidKeyStore</strong>. Use an OAuth 2.0
                access token limited strictly to <code>drive.appdata</code>. See
                <code>docs/BACKUP_RESTORE.md</code> to configure your personal Google Cloud OAuth
                Client ID (no secrets are shipped inside this APK).
              </p>
              <div class="field">
                <label for="driveEmail">Google Account Email (optional label)</label>
                <input
                  id="driveEmail"
                  type="email"
                  placeholder="you@gmail.com"
                  [ngModel]="emailInput()"
                  (ngModelChange)="emailInput.set($event)"
                />
              </div>
              <div class="field">
                <label for="driveToken">Google OAuth 2.0 Access Token</label>
                <input
                  id="driveToken"
                  type="password"
                  placeholder="ya29...."
                  [ngModel]="tokenInput()"
                  (ngModelChange)="tokenInput.set($event)"
                />
              </div>
              <button type="button" class="btn-primary full" (click)="connectDrive()">
                Save &amp; Connect Drive
              </button>
            }

            @if (modal === 'drive-backup' || modal === 'local-export') {
              <p class="muted-note">
                Choose a strong passphrase (at least 8 characters). It is never saved inside the
                backup file or sent anywhere.
              </p>
              <div class="field">
                <label for="bkPass">Encryption Passphrase</label>
                <input
                  id="bkPass"
                  type="password"
                  placeholder="Enter passphrase"
                  [ngModel]="passphrase()"
                  (ngModelChange)="passphrase.set($event)"
                />
              </div>
              <div class="field">
                <label for="bkPass2">Confirm Passphrase</label>
                <input
                  id="bkPass2"
                  type="password"
                  placeholder="Re-enter passphrase"
                  [ngModel]="passphraseConfirm()"
                  (ngModelChange)="passphraseConfirm.set($event)"
                />
              </div>
              <button
                type="button"
                class="btn-primary full"
                [disabled]="isBusy()"
                (click)="modal === 'drive-backup' ? executeDriveBackup() : executeLocalExport()"
              >
                {{ modal === 'drive-backup' ? 'Encrypt & Upload to Drive' : 'Encrypt & Export File' }}
              </button>
            }

            @if (modal === 'drive-restore' && selectedCloud(); as target) {
              <p class="muted-note">
                Non-destructive merge via <code>dedup_hash</code>. Existing messages are preserved.
              </p>
              <dl class="r-grid">
                <dt>Messages</dt><dd>{{ target.messageCount }}</dd>
                <dt>Size</dt><dd>{{ bytes(target.sizeBytes) }}</dd>
                <dt>Schema</dt><dd>v{{ target.schemaVersion }}</dd>
                <dt>Key ID</dt><dd>{{ target.keyId.slice(0, 12) || '—' }}</dd>
              </dl>
              <div class="field">
                <label for="rsPass">Backup Passphrase</label>
                <input
                  id="rsPass"
                  type="password"
                  placeholder="Enter passphrase"
                  [ngModel]="passphrase()"
                  (ngModelChange)="passphrase.set($event)"
                />
              </div>
              <label class="chk-row">
                <input
                  type="checkbox"
                  [ngModel]="restoreSystemSms()"
                  (ngModelChange)="restoreSystemSms.set($event)"
                />
                <span>Also restore into System SMS (requires Default SMS App)</span>
              </label>
              <button
                type="button"
                class="btn-primary full"
                [disabled]="isBusy()"
                (click)="executeDriveRestore(target)"
              >
                Verify, Decrypt &amp; Restore
              </button>
            }

            @if (modal === 'local-import') {
              <p class="muted-note">
                Selected: <strong>{{ selectedFileName() }}</strong>
                ({{ bytes(selectedFileBytes()?.byteLength ?? 0) }}). Non-destructive merge via
                <code>dedup_hash</code>.
              </p>
              <div class="field">
                <label for="liPass">Backup Passphrase</label>
                <input
                  id="liPass"
                  type="password"
                  placeholder="Enter passphrase"
                  [ngModel]="passphrase()"
                  (ngModelChange)="passphrase.set($event)"
                />
              </div>
              <label class="chk-row">
                <input
                  type="checkbox"
                  [ngModel]="restoreSystemSms()"
                  (ngModelChange)="restoreSystemSms.set($event)"
                />
                <span>Also restore into System SMS (requires Default SMS App)</span>
              </label>
              <button
                type="button"
                class="btn-primary full"
                [disabled]="isBusy()"
                (click)="executeLocalImport()"
              >
                Verify, Decrypt &amp; Import
              </button>
            }
          </div>
        </div>
      }
    </div>
  `,
  styles: `
    .status-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 14px; }
    .status-info { min-width: 0; }
    .label-sm { font-size: var(--text-xs); color: var(--text-muted); font-weight: 600; }
    .status-title { display: block; font-size: var(--text-lg); margin: 2px 0; }
    .action-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .local-note { margin: 0 0 12px; }
    .file-label { cursor: pointer; }
    .file-label.disabled { opacity: 0.5; pointer-events: none; }
    .progress-wrap { margin-top: 14px; }
    .progress-label { display: flex; justify-content: space-between; font-size: var(--text-xs); color: var(--text-secondary); margin-bottom: 6px; font-weight: 600; }
    .progress-track { height: 6px; border-radius: var(--radius-pill); background: var(--bg-surface-muted); overflow: hidden; }
    .progress-fill { height: 100%; background: var(--accent); transition: width 180ms ease; }
    .key-warn { margin-top: 12px; background: var(--warning-soft); border-color: color-mix(in srgb, var(--warning) 30%, transparent); }
    .err-banner { margin-top: 12px; background: var(--danger-soft); border-color: color-mix(in srgb, var(--danger) 30%, transparent); color: var(--danger); }
    .summary-head { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; font-size: var(--text-sm); }
    .pref-row { display: flex; justify-content: space-between; align-items: center; padding: 12px 0; border-top: 1px solid var(--border-subtle); gap: 10px; }
    .pref-left { display: flex; align-items: center; gap: 12px; color: var(--text-secondary); }
    .label-bold { font-size: var(--text-sm); font-weight: 700; color: var(--text-primary); text-transform: capitalize; }
    .enc-pill { padding: 3px 10px; border-radius: var(--radius-pill); background: var(--success-soft); color: var(--success); font-size: 11px; font-weight: 700; }
    .cloud-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
    .cloud-list { gap: 10px; }
    .cloud-row { padding-top: 8px; border-top: 1px solid var(--border-subtle); }
    .cloud-btns { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
    .mini-del { width: 32px; height: 32px; border-radius: 50%; border: 1px solid var(--border-subtle); background: transparent; color: var(--danger); display: grid; place-items: center; cursor: pointer; }
    .spin { animation: rotate 0.8s linear infinite; }
    @keyframes rotate { to { transform: rotate(360deg); } }
    .hist-row { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
    .hist-left { display: flex; align-items: center; gap: 10px; min-width: 0; }
    .ok-ic { color: var(--success); flex-shrink: 0; }
    .fail-ic { color: var(--danger); flex-shrink: 0; }
    .r-grid { display: grid; grid-template-columns: 90px 1fr; gap: 8px; margin: 14px 0 18px; font-size: var(--text-sm); }
    .r-grid dt { color: var(--text-muted); font-weight: 600; }
    .r-grid dd { margin: 0; font-weight: 600; word-break: break-all; }
    .chk-row { display: flex; align-items: center; gap: 8px; font-size: var(--text-xs); color: var(--text-secondary); margin: 8px 0 14px; }
    .full { width: 100%; }
  `,
})
export class BackupPageComponent implements OnInit {
  readonly store = inject(SyntheticDataService);
  readonly backupOrchestrator = inject(BackupOrchestratorService);
  readonly restoreOrchestrator = inject(RestoreOrchestratorService);
  private readonly serializer = inject(BackupSerializerService);
  private readonly crypto = inject(BackupCryptoService);
  private readonly settingsRepo = inject(SettingsRepository);
  private readonly db = inject(DatabaseService);
  private readonly deviceInfo = inject(DEVICE_INFO_PLUGIN);
  private readonly smsSync = inject(SmsSyncService);
  private readonly toast = inject(ToastService);

  readonly driveConnected = signal(false);
  readonly accountEmail = signal<string | null>(null);
  readonly frequency = signal<'manual' | 'daily' | 'weekly'>('daily');
  readonly wifiOnly = signal(true);
  readonly history = signal<BackupHistoryItem[]>([]);
  readonly cloudBackups = signal<DriveBackupPreview[]>([]);
  readonly lastSummary = signal<RestoreSummary | null>(null);
  readonly lastError = signal<string | null>(null);

  readonly activeModal = signal<BackupModal>(null);
  readonly emailInput = signal('');
  readonly tokenInput = signal('');
  readonly passphrase = signal('');
  readonly passphraseConfirm = signal('');
  readonly restoreSystemSms = signal(false);
  readonly selectedCloud = signal<DriveBackupPreview | null>(null);
  readonly selectedFileName = signal('');
  readonly selectedFileBytes = signal<Uint8Array | null>(null);
  private readonly localBusy = signal(false);

  readonly isBusy = computed(() => {
    const bp = this.backupOrchestrator.phase();
    const rp = this.restoreOrchestrator.phase();
    return (
      this.localBusy() ||
      (bp !== 'idle' && bp !== 'done' && bp !== 'error') ||
      (rp !== 'idle' && rp !== 'done' && rp !== 'error')
    );
  });

  readonly activeProgress = computed(() => {
    const bp = this.backupOrchestrator.phase();
    if (bp !== 'idle' && bp !== 'done' && bp !== 'error') {
      return this.backupOrchestrator.progress();
    }
    return this.restoreOrchestrator.progress();
  });

  readonly activeStatusLabel = computed(() => {
    const bp = this.backupOrchestrator.phase();
    if (bp !== 'idle' && bp !== 'done' && bp !== 'error') return `Backup: ${bp}…`;
    const rp = this.restoreOrchestrator.phase();
    if (rp !== 'idle' && rp !== 'done' && rp !== 'error') return `Restore: ${rp}…`;
    return 'Working…';
  });

  ngOnInit(): void {
    void this.loadState();
  }

  private async loadState(): Promise<void> {
    try {
      const connected = await this.backupOrchestrator.isConnected();
      this.driveConnected.set(connected);
      if (connected) {
        this.accountEmail.set(await this.backupOrchestrator.getConnectedAccountEmail());
      }
    } catch {
      this.driveConnected.set(false);
    }

    if (this.db.status() === 'ready') {
      try {
        this.frequency.set(
          await this.settingsRepo.getPreference<'manual' | 'daily' | 'weekly'>(
            PREF_BACKUP_FREQ,
            'daily'
          )
        );
        this.wifiOnly.set(await this.settingsRepo.getPreference<boolean>(PREF_BACKUP_WIFI, true));
        await this.reloadHistory();
      } catch {
        // Keep defaults if settings table is not yet available.
      }
    } else {
      this.history.set(this.store.backupHistory());
    }
  }

  private async reloadHistory(): Promise<void> {
    if (this.db.status() !== 'ready') return;
    const rows = await this.settingsRepo.getBackupHistory(30);
    this.history.set(
      rows.map((r) => ({
        id: r.id,
        createdAtMs: r.completed_at ?? r.started_at,
        backupType: r.backup_type,
        status: r.status === 'success' ? 'success' : 'failed',
        sizeBytes: r.size_bytes,
        messageCount: r.message_count,
        schemaVersion: r.schema_version,
        keyId: r.key_id,
        errorMessage: r.error_message ?? undefined,
      }))
    );
  }

  relative(ts: number): string {
    return formatRelativeTime(ts);
  }

  bytes(size: number): string {
    return formatBytes(size);
  }

  modalTitle(modal: NonNullable<BackupModal>): string {
    switch (modal) {
      case 'connect':
        return 'Connect Google Drive';
      case 'drive-backup':
        return 'Encrypted Drive Backup';
      case 'local-export':
        return 'Export Encrypted Backup';
      case 'drive-restore':
        return 'Restore from Drive';
      case 'local-import':
        return 'Import Encrypted Backup';
    }
  }

  openModal(modal: NonNullable<BackupModal>): void {
    this.lastError.set(null);
    this.passphrase.set('');
    this.passphraseConfirm.set('');
    this.activeModal.set(modal);
  }

  closeModal(): void {
    this.activeModal.set(null);
    this.tokenInput.set('');
    this.passphrase.set('');
    this.passphraseConfirm.set('');
  }

  async connectDrive(): Promise<void> {
    const token = this.tokenInput().trim();
    if (!token) {
      this.toast.show('Enter a valid OAuth 2.0 access token', 'warning');
      return;
    }
    try {
      await this.backupOrchestrator.saveOAuthToken(token, this.emailInput().trim() || undefined);
      this.driveConnected.set(true);
      this.accountEmail.set(this.emailInput().trim() || null);
      this.closeModal();
      this.toast.show('Google Drive connected securely', 'success');
      await this.loadCloudBackups();
    } catch {
      this.toast.show('Could not store token in SecureStorage', 'warning');
    }
  }

  async disconnectDrive(): Promise<void> {
    await this.backupOrchestrator.disconnectGoogleDrive();
    this.driveConnected.set(false);
    this.accountEmail.set(null);
    this.cloudBackups.set([]);
    this.toast.show('Google Drive disconnected', 'info');
  }

  async setFrequency(freq: 'manual' | 'daily' | 'weekly'): Promise<void> {
    this.frequency.set(freq);
    this.store.backupFrequency.set(freq);
    if (this.db.status() === 'ready') {
      await this.settingsRepo.setPreference(PREF_BACKUP_FREQ, freq);
    }
  }

  async toggleWifiOnly(): Promise<void> {
    const next = !this.wifiOnly();
    this.wifiOnly.set(next);
    this.store.backupWifiOnly.set(next);
    if (this.db.status() === 'ready') {
      await this.settingsRepo.setPreference(PREF_BACKUP_WIFI, next);
    }
  }

  async executeDriveBackup(): Promise<void> {
    const pass = this.validateNewPassphrase();
    if (!pass) return;
    if (this.db.status() !== 'ready') {
      this.lastError.set('Local SQLite database is only available on the Android device.');
      this.closeModal();
      return;
    }

    this.closeModal();
    this.lastError.set(null);
    const res = await this.backupOrchestrator.runBackup({
      passphrase: pass,
      backupType: 'manual',
      wifiOnly: this.wifiOnly(),
    });
    await this.reloadHistory();

    if (res.status === 'success') {
      this.toast.show(
        `Backed up ${res.messageCount} messages (${this.bytes(res.encryptedSizeBytes)})`,
        'success'
      );
      await this.loadCloudBackups();
    } else {
      this.lastError.set(res.errorMessage ?? 'Encrypted backup failed.');
      this.toast.show(res.errorMessage ?? 'Backup failed', 'warning');
    }
  }

  async executeLocalExport(): Promise<void> {
    const pass = this.validateNewPassphrase();
    if (!pass) return;
    if (this.db.status() !== 'ready') {
      this.lastError.set('Local SQLite database is only available on the Android device.');
      this.closeModal();
      return;
    }

    this.closeModal();
    this.localBusy.set(true);
    this.lastError.set(null);
    try {
      const info = await this.deviceInfo.getInfo();
      const payload = await this.serializer.exportPayload({
        appVersion: info.appVersion,
        deviceLabel: `${info.manufacturer} ${info.model}`.trim(),
      });
      const encrypted = await this.crypto.encryptPayload(JSON.stringify(payload), pass);
      const id = `local_${Date.now()}`;
      const fileName = buildBackupFileName(payload.schemaVersion, id, Date.now());
      const blobBytes = new Uint8Array(encrypted.bytes.byteLength);
      blobBytes.set(encrypted.bytes);
      const blob = new Blob([blobBytes], { type: 'application/octet-stream' });

      const shared = await this.tryShareFile(fileName, blob);
      if (!shared) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      }

      await this.settingsRepo.recordBackup({
        id,
        drive_file_id: null,
        schema_version: payload.schemaVersion,
        app_version: payload.appVersion,
        backup_type: 'manual',
        status: 'success',
        size_bytes: encrypted.encryptedSizeBytes,
        message_count: payload.data.messages.length,
        sha256_ciphertext: encrypted.sha256Ciphertext,
        encryption_alg: 'AES-256-GCM',
        key_id: encrypted.keyId,
        error_message: null,
        started_at: Date.now(),
        completed_at: Date.now(),
      });
      await this.reloadHistory();
      this.toast.show(
        `Exported ${payload.data.messages.length} encrypted messages`,
        'success'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Local export failed.';
      this.lastError.set(msg);
      this.toast.show(msg, 'warning');
    } finally {
      this.localBusy.set(false);
    }
  }

  private async tryShareFile(fileName: string, blob: Blob): Promise<boolean> {
    try {
      const file = new File([blob], fileName, { type: 'application/octet-stream' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ title: 'SmartSMS Encrypted Backup', files: [file] });
        return true;
      }
    } catch {
      // Fall back to anchor download if share sheet is cancelled or unavailable.
    }
    return false;
  }

  async loadCloudBackups(): Promise<void> {
    this.lastError.set(null);
    try {
      const list = await this.restoreOrchestrator.listAvailableBackups();
      this.cloudBackups.set(list);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not list Drive backups.';
      this.lastError.set(msg);
      this.toast.show(msg, 'warning');
    }
  }

  selectCloudRestore(item: DriveBackupPreview): void {
    this.selectedCloud.set(item);
    this.restoreSystemSms.set(this.store.isDefaultSmsApp());
    this.openModal('drive-restore');
  }

  async executeDriveRestore(target: DriveBackupPreview): Promise<void> {
    const pass = this.passphrase();
    if (!pass) {
      this.toast.show('Enter your backup passphrase', 'warning');
      return;
    }
    if (this.db.status() !== 'ready') {
      this.lastError.set('Local SQLite database is only available on the Android device.');
      this.closeModal();
      return;
    }

    this.closeModal();
    this.lastError.set(null);
    this.lastSummary.set(null);
    try {
      const archive = await this.restoreOrchestrator.downloadAndVerifyArchive(target, pass);
      const summary = await this.restoreOrchestrator.applyRestore(archive, {
        restoreToSystemSms: this.restoreSystemSms(),
        rescheduleReminders: true,
      });
      this.lastSummary.set(summary);
      await this.smsSync.hydrateStoreFromDatabase();
      this.toast.show(`Restored ${summary.insertedMessages} messages`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Restore failed.';
      this.lastError.set(msg);
      this.toast.show(msg, 'warning');
    }
  }

  async deleteCloud(fileId: string): Promise<void> {
    try {
      await this.restoreOrchestrator.deleteCloudBackup(fileId);
      this.cloudBackups.update((list) => list.filter((f) => f.fileId !== fileId));
      this.toast.show('Cloud backup deleted', 'info');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Delete failed.';
      this.toast.show(msg, 'warning');
    }
  }

  async onLocalFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;

    const bytes = new Uint8Array(await file.arrayBuffer());
    this.selectedFileName.set(file.name);
    this.selectedFileBytes.set(bytes);
    this.restoreSystemSms.set(this.store.isDefaultSmsApp());
    this.openModal('local-import');
  }

  async executeLocalImport(): Promise<void> {
    const pass = this.passphrase();
    const bytes = this.selectedFileBytes();
    if (!pass || !bytes) {
      this.toast.show('Enter your backup passphrase', 'warning');
      return;
    }
    if (this.db.status() !== 'ready') {
      this.lastError.set('Local SQLite database is only available on the Android device.');
      this.closeModal();
      return;
    }

    this.closeModal();
    this.lastError.set(null);
    this.lastSummary.set(null);
    try {
      const archive = await this.restoreOrchestrator.verifyAndDecryptBytes(bytes, pass);
      const summary = await this.restoreOrchestrator.applyRestore(archive, {
        restoreToSystemSms: this.restoreSystemSms(),
        rescheduleReminders: true,
      });
      this.lastSummary.set(summary);
      await this.smsSync.hydrateStoreFromDatabase();
      this.toast.show(`Imported ${summary.insertedMessages} messages`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Import failed.';
      this.lastError.set(msg);
      this.toast.show(msg, 'warning');
    }
  }

  private validateNewPassphrase(): string | null {
    const p1 = this.passphrase();
    const p2 = this.passphraseConfirm();
    if (p1.length < 8) {
      this.toast.show('Use at least 8 characters for the passphrase', 'warning');
      return null;
    }
    if (p1 !== p2) {
      this.toast.show('Passphrases do not match', 'warning');
      return null;
    }
    return p1;
  }
}
