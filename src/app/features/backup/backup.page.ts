import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  LucideArrowLeft,
  LucideCalendarClock,
  LucideCircleCheck,
  LucideCircleX,
  LucideClock,
  LucideEye,
  LucideEyeOff,
  LucideFileDown,
  LucideFileUp,
  LucideHardDrive,
  LucideLock,
  LucideTrash,
  LucideWifi,
  LucideX,
} from '@lucide/angular';
import { BackupCryptoService } from '../../core/backup/backup-crypto.service';
import {
  BackupOrchestratorService,
  MAX_DRIVE_BACKUPS,
  buildBackupFileName,
} from '../../core/backup/backup-orchestrator.service';
import {
  BACKUP_FREQUENCY_ORDER,
  BackupFrequency,
  formatBackupFrequency,
} from '../../core/backup/backup-schedule.util';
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
import { formatBytes, formatFullDateTime } from '../../shared/utils/formatters';

type BackupModal =
  | null
  | 'connect'
  | 'disconnect'
  | 'drive-backup'
  | 'manage-password'
  | 'delete-backup'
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
    RouterLink,
    LucideArrowLeft,
    LucideHardDrive,
    LucideCalendarClock,
    LucideClock,
    LucideLock,
    LucideWifi,
    LucideFileDown,
    LucideFileUp,
    LucideCircleCheck,
    LucideCircleX,
    LucideEye,
    LucideEyeOff,
    LucideTrash,
    LucideX,
  ],
  template: `
    <div class="bkp-shell">
      <header class="slate-header">
        <a class="back-btn" routerLink="/settings" aria-label="Back to settings">
          <svg lucideArrowLeft [size]="22"></svg>
        </a>
        <h1>Backup &amp; restore</h1>
      </header>

      <section class="top-block">
        <div class="total-size">Total size: {{ totalSizeLabel() }}</div>
        <p class="desc">
          Back up your SMS to Google Drive (encrypted with AES-256-GCM) or export an offline
          encrypted file. If you switch devices, you can restore your messages safely.
        </p>

        <div class="pill-actions">
          <button
            type="button"
            class="solid-pill"
            [disabled]="isBusy()"
            (click)="onBackupButtonClick()"
          >
            Backup
          </button>
          <button
            type="button"
            class="outline-pill"
            [disabled]="isBusy()"
            (click)="driveConnected() ? loadCloudBackups() : openLocalHint()"
          >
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

        @if (lastSummary(); as sum) {
          <div class="status-msg ok">
            <svg lucideCircleCheck [size]="16"></svg>
            <span>Restored {{ sum.insertedMessages }} messages ({{ sum.skippedDuplicates }} skipped).</span>
          </div>
        }
        @if (lastError(); as err) {
          <div class="status-msg err" role="alert">
            <svg lucideCircleX [size]="16"></svg>
            <span>{{ err }}</span>
          </div>
        }
      </section>

      <div class="flat-list">
        <button type="button" class="b-row" [disabled]="connectingGoogle() || disconnectingGoogle()" (click)="onDriveAccountRowClick()">
          <svg lucideHardDrive [size]="21" class="b-ic"></svg>
          <div class="b-text">
            <span class="b-title">Google Drive account</span>
            <span class="b-sub">
              @if (connectingGoogle()) {
                Opening Google sign-in…
              } @else if (driveConnected()) {
                {{ accountEmail() || 'Connected' }} · Tap to manage
              } @else {
                Not connected · Tap to connect
              }
            </span>
          </div>
        </button>

        <button type="button" class="b-row" (click)="cycleFrequency()">
          <svg lucideCalendarClock [size]="21" class="b-ic"></svg>
          <div class="b-text">
            <span class="b-title">Auto backup</span>
            <span class="b-sub">{{ autoBackupLabel() }}</span>
          </div>
        </button>

        @if (driveConnected()) {
          <button type="button" class="b-row" (click)="openModal('manage-password')">
            <svg lucideLock [size]="21" class="b-ic"></svg>
            <div class="b-text">
              <span class="b-title">Backup password</span>
              <span class="b-sub">
                {{ hasCachedPass() ? 'Saved on this device · Tap to change or forget' : 'Not set · Tap to create' }}
              </span>
            </div>
          </button>
        }

        <div class="b-row">
          <svg lucideWifi [size]="21" class="b-ic"></svg>
          <div class="b-text">
            <span class="b-title">Wi-Fi only</span>
            <span class="b-sub">Avoid mobile data during uploads</span>
          </div>
          <button
            type="button"
            class="toggle-btn"
            [class.on]="wifiOnly()"
            aria-label="Toggle Wi-Fi only"
            (click)="toggleWifiOnly()"
          ></button>
        </div>

        <a class="b-row" routerLink="/settings/backups">
          <svg lucideClock [size]="21" class="b-ic"></svg>
          <div class="b-text">
            <span class="b-title">Past backups &amp; status</span>
            <span class="b-sub">See auto-backup schedule, last backup, and history</span>
          </div>
        </a>

        <button type="button" class="b-row" (click)="openModal('local-export')">
          <svg lucideFileDown [size]="21" class="b-ic"></svg>
          <div class="b-text">
            <span class="b-title">Export encrypted file (.enc)</span>
            <span class="b-sub">Works offline without Google OAuth</span>
          </div>
        </button>

        <label class="b-row file-row">
          <svg lucideFileUp [size]="21" class="b-ic"></svg>
          <div class="b-text">
            <span class="b-title">Import encrypted file (.enc)</span>
            <span class="b-sub">Non-destructive merge via dedup_hash</span>
          </div>
          <input
            type="file"
            accept=".enc,application/octet-stream"
            class="sr-only"
            [disabled]="isBusy()"
            (change)="onLocalFileSelected($event)"
          />
        </label>
      </div>

      @if (driveConnected() && cloudBackups().length > 0) {
        <div class="sub-head">Google Drive Backups · Keeps latest {{ maxBackups }}</div>
        <div class="flat-list">
          @for (item of cloudBackups(); track item.fileId) {
            <div class="b-row">
              <div class="b-text">
                <span class="b-title">{{ formatBackupTime(item.createdTime) }}</span>
                <span class="b-sub">{{ item.backupType }} · {{ item.messageCount }} msgs · {{ bytes(item.sizeBytes) }}</span>
              </div>
              <button type="button" class="outline-pill sm" (click)="selectCloudRestore(item)">Restore</button>
              <button
                type="button"
                class="del-ic"
                aria-label="Delete backup from Google Drive"
                [disabled]="deletingCloudId() === item.fileId"
                (click)="confirmDeleteCloud(item)"
              >
                <svg lucideTrash [size]="15"></svg>
              </button>
            </div>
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
            aria-label="Backup dialog"
          >
            <div class="sheet-header">
              <h2>{{ modalTitle(modal) }}</h2>
              <button type="button" class="icon-btn" aria-label="Close" (click)="closeModal()">
                <svg lucideX [size]="18"></svg>
              </button>
            </div>

            @if (modal === 'connect') {
              <p class="muted-note">
                Sign in with Google using the least-privilege <code>drive.appdata</code> scope.
                Tokens stay encrypted in hardware <strong>AndroidKeyStore</strong>.
              </p>
              @if (lastError(); as err) {
                <div class="status-msg err" role="alert">
                  <svg lucideCircleX [size]="16"></svg>
                  <span>{{ err }}</span>
                </div>
              }
              <button
                type="button"
                class="btn-primary full"
                [disabled]="connectingGoogle()"
                (click)="connectGoogleDriveNative()"
              >
                {{ connectingGoogle() ? 'Signing in…' : 'Sign in with Google' }}
              </button>
              <button type="button" class="outline-pill full gap-top" (click)="closeModal()">
                Cancel
              </button>
              <button
                type="button"
                class="link-btn"
                (click)="showManualToken.set(!showManualToken())"
              >
                {{ showManualToken() ? 'Hide manual token option' : 'Use manual token (advanced)' }}
              </button>
              @if (showManualToken()) {
                <div class="field">
                  <label for="driveEmail">Google Account Email (optional label)</label>
                  <input id="driveEmail" type="email" placeholder="you@gmail.com" [ngModel]="emailInput()" (ngModelChange)="emailInput.set($event)" />
                </div>
                <div class="field">
                  <label for="driveToken">OAuth 2.0 Access Token</label>
                  <input id="driveToken" type="password" placeholder="ya29...." [ngModel]="tokenInput()" (ngModelChange)="tokenInput.set($event)" />
                </div>
                <button type="button" class="outline-pill full" (click)="connectDrive()">Save Manual Token</button>
              }
            }

            @if (modal === 'disconnect') {
              <p class="muted-note">
                Connected as <strong>{{ accountEmail() || 'Google Drive' }}</strong>.
                Disconnecting removes the saved access token{{ hasCachedPass() ? ' and cached auto-backup passphrase' : '' }} from this device.
                Existing backups already stored in your Google Drive are <strong>not</strong> deleted.
              </p>
              <div class="modal-actions">
                <button type="button" class="outline-pill full" (click)="closeModal()">
                  Cancel
                </button>
                <button
                  type="button"
                  class="danger-pill full"
                  [disabled]="disconnectingGoogle()"
                  (click)="disconnectDrive()"
                >
                  {{ disconnectingGoogle() ? 'Disconnecting…' : 'Disconnect' }}
                </button>
              </div>
              <button
                type="button"
                class="link-btn"
                [disabled]="connectingGoogle()"
                (click)="connectGoogleDriveNative()"
              >
                Switch / reconnect Google account
              </button>
            }

            @if (modal === 'drive-backup' || modal === 'local-export' || modal === 'manage-password') {
              <p class="muted-note">
                @if (modal === 'manage-password') {
                  {{ hasCachedPass() ? 'Update or remove the backup password saved in Android Keystore. Older backups still need the password used when created.' : 'Create any password (min 8 chars) to enable 1-tap and automatic Google Drive backups.' }}
                } @else {
                  Create any password (min 8 chars) to lock your backup like WhatsApp. Save it safely — you'll only need it when restoring on a new phone.
                }
              </p>
              <div class="field">
                <label for="bkPass">Backup Password</label>
                <div class="pw-wrap">
                  <input
                    id="bkPass"
                    [type]="showPass() ? 'text' : 'password'"
                    [ngModel]="passphrase()"
                    (ngModelChange)="passphrase.set($event)"
                  />
                  <button
                    type="button"
                    class="pw-eye"
                    [attr.aria-label]="showPass() ? 'Hide password' : 'Show password'"
                    (click)="showPass.set(!showPass())"
                  >
                    @if (showPass()) {
                      <svg lucideEyeOff [size]="18"></svg>
                    } @else {
                      <svg lucideEye [size]="18"></svg>
                    }
                  </button>
                </div>
              </div>
              <div class="field">
                <label for="bkPass2">Confirm Password</label>
                <div class="pw-wrap">
                  <input
                    id="bkPass2"
                    [type]="showPassConfirm() ? 'text' : 'password'"
                    [ngModel]="passphraseConfirm()"
                    (ngModelChange)="passphraseConfirm.set($event)"
                  />
                  <button
                    type="button"
                    class="pw-eye"
                    [attr.aria-label]="showPassConfirm() ? 'Hide confirm password' : 'Show confirm password'"
                    (click)="showPassConfirm.set(!showPassConfirm())"
                  >
                    @if (showPassConfirm()) {
                      <svg lucideEyeOff [size]="18"></svg>
                    } @else {
                      <svg lucideEye [size]="18"></svg>
                    }
                  </button>
                </div>
              </div>
              @if (modal === 'drive-backup') {
                <label class="chk-row">
                  <input type="checkbox" [ngModel]="rememberPassphrase()" (ngModelChange)="rememberPassphrase.set($event)" />
                  <span>Remember password on this device for auto-backup</span>
                </label>
              }
              <button
                type="button"
                class="btn-primary full"
                [disabled]="isBusy()"
                (click)="modal === 'manage-password' ? saveManagedPassword() : (modal === 'drive-backup' ? executeDriveBackup() : executeLocalExport())"
              >
                @if (modal === 'manage-password') {
                  {{ hasCachedPass() ? 'Update Password' : 'Save Password' }}
                } @else if (modal === 'drive-backup') {
                  Save Password &amp; Backup
                } @else {
                  Encrypt &amp; Export .enc
                }
              </button>
              @if (modal === 'manage-password' && hasCachedPass()) {
                <button type="button" class="link-btn danger-txt" (click)="clearSavedPassphrase()">
                  Forget saved password
                </button>
              }
            }

            @if (modal === 'delete-backup' && pendingDeleteBackup(); as delTarget) {
              <p class="muted-note">
                Permanently delete backup from <strong>{{ formatBackupTime(delTarget.createdTime) }}</strong>
                ({{ delTarget.messageCount }} msgs · {{ bytes(delTarget.sizeBytes) }}) from Google Drive?
                Local SMS messages on your phone will <strong>not</strong> be affected.
              </p>
              <div class="modal-actions">
                <button type="button" class="outline-pill full" (click)="closeModal()">Cancel</button>
                <button
                  type="button"
                  class="danger-pill full"
                  [disabled]="deletingCloudId() === delTarget.fileId"
                  (click)="executeDeleteCloud(delTarget)"
                >
                  {{ deletingCloudId() === delTarget.fileId ? 'Deleting…' : 'Delete' }}
                </button>
              </div>
            }

            @if (modal === 'drive-restore' && selectedCloud(); as target) {
              <p class="muted-note">
                {{ formatBackupTime(target.createdTime) }} · {{ target.messageCount }} msgs · {{ bytes(target.sizeBytes) }} · non-destructive merge.
              </p>
              @if (hasCachedPass()) {
                <button
                  type="button"
                  class="btn-primary full"
                  [disabled]="isBusy()"
                  (click)="executeDriveRestoreWithCachedPassword(target)"
                >
                  Use saved password &amp; Restore
                </button>
                <div class="or-sep">Or enter different password</div>
              }
              <div class="field">
                <label for="rsPass">Backup Password</label>
                <input id="rsPass" type="password" [ngModel]="passphrase()" (ngModelChange)="passphrase.set($event)" />
              </div>
              <label class="chk-row">
                <input type="checkbox" [ngModel]="restoreSystemSms()" (ngModelChange)="restoreSystemSms.set($event)" />
                <span>Also restore into System SMS</span>
              </label>
              <button
                type="button"
                [class]="hasCachedPass() ? 'outline-pill full' : 'btn-primary full'"
                (click)="executeDriveRestore(target)"
              >
                Verify &amp; Restore
              </button>
            }

            @if (modal === 'local-import') {
              <p class="muted-note">{{ selectedFileName() }} ({{ bytes(selectedFileBytes()?.byteLength ?? 0) }})</p>
              <div class="field">
                <label for="liPass">Backup Password</label>
                <input id="liPass" type="password" [ngModel]="passphrase()" (ngModelChange)="passphrase.set($event)" />
              </div>
              <label class="chk-row">
                <input type="checkbox" [ngModel]="restoreSystemSms()" (ngModelChange)="restoreSystemSms.set($event)" />
                <span>Also restore into System SMS</span>
              </label>
              <button type="button" class="btn-primary full" (click)="executeLocalImport()">Verify &amp; Import</button>
            }
          </div>
        </div>
      }
    </div>
  `,
  styles: `
    .bkp-shell {
      min-height: 100%;
      max-width: 720px;
      margin: 0 auto;
      padding-bottom: calc(var(--bottom-nav-height) + var(--safe-bottom) + 20px);
      background: var(--bg-app);
      color: var(--text-primary);
    }
    .slate-header {
      position: sticky; top: 0; z-index: 10;
      display: flex; align-items: center; gap: 12px;
      padding: calc(var(--safe-top) + 12px) 12px 14px;
      background: var(--bg-header-slate);
      border-bottom: 1px solid var(--divider);
    }
    .slate-header h1 { margin: 0; font-size: 22px; font-weight: 400; }
    .back-btn { width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; color: var(--text-primary); text-decoration: none; }
    .top-block { padding: 18px 20px 20px; border-bottom: 1px solid var(--divider); }
    .total-size { font-size: 16px; font-weight: 500; margin-bottom: 8px; }
    .desc { margin: 0 0 18px; font-size: 14px; line-height: 1.45; color: var(--text-secondary); }
    .pill-actions { display: flex; gap: 12px; }
    .solid-pill, .outline-pill {
      display: inline-flex; align-items: center; justify-content: center;
      min-height: 38px; padding: 0 22px; border-radius: 9999px;
      font-size: 14px; font-weight: 500; cursor: pointer;
    }
    .solid-pill { background: var(--accent); border: 1px solid var(--accent); color: #ffffff; }
    .outline-pill { background: transparent; border: 1px solid var(--accent); color: var(--accent); }
    .outline-pill.sm { min-height: 32px; padding: 0 14px; font-size: 12px; }
    .progress-wrap { margin-top: 14px; }
    .progress-label { display: flex; justify-content: space-between; font-size: 12px; color: var(--text-secondary); margin-bottom: 5px; }
    .progress-track { height: 5px; border-radius: 9999px; background: var(--bg-surface-muted); overflow: hidden; }
    .progress-fill { height: 100%; background: var(--accent); transition: width 180ms ease; }
    .status-msg { display: flex; align-items: center; gap: 8px; margin-top: 12px; font-size: 13px; }
    .status-msg.ok { color: var(--success); }
    .status-msg.err { color: var(--danger); }
    .flat-list { display: flex; flex-direction: column; }
    .b-row {
      display: flex; align-items: center; gap: 18px; width: 100%; min-height: 64px;
      padding: 10px 20px; border: none; border-bottom: 1px solid var(--divider);
      background: transparent; color: var(--text-primary); text-align: left; cursor: pointer;
    }
    .file-row { cursor: pointer; }
    .b-ic { color: var(--text-secondary); flex-shrink: 0; }
    .b-text { flex: 1; display: flex; flex-direction: column; gap: 3px; min-width: 0; }
    .b-title { font-size: 16px; color: var(--text-primary); }
    .b-sub { font-size: 14px; color: var(--text-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .b-sub.cap { text-transform: capitalize; }
    .sub-head { padding: 18px 20px 8px; font-size: 13px; font-weight: 600; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.04em; }
    .del-ic { border: none; background: transparent; color: var(--danger); padding: 6px; cursor: pointer; }
    .chk-row { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--text-secondary); margin: 8px 0 14px; }
    .link-btn { display: block; width: 100%; margin-top: 10px; padding: 6px; border: none; background: transparent; color: var(--accent); font-size: 13px; cursor: pointer; }
    .link-btn.danger-txt { color: var(--danger); }
    .or-sep { margin: 14px 0 8px; text-align: center; font-size: 12px; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.04em; }
    .gap-top { margin-top: 10px; }
    .modal-actions { display: flex; gap: 10px; margin-top: 14px; }
    .danger-pill {
      display: inline-flex; align-items: center; justify-content: center;
      min-height: 38px; padding: 0 22px; border-radius: 9999px;
      background: var(--danger); border: 1px solid var(--danger); color: #ffffff;
      font-size: 14px; font-weight: 500; cursor: pointer;
    }
    .danger-pill:disabled { opacity: 0.6; }
    .pw-wrap { position: relative; display: flex; align-items: center; }
    .pw-wrap input { width: 100%; padding-right: 42px; }
    .pw-eye {
      position: absolute; right: 6px; width: 32px; height: 32px;
      border: none; border-radius: 50%; background: transparent;
      color: var(--text-secondary); display: grid; place-items: center; cursor: pointer;
    }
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
  readonly hasCachedPass = signal(false);
  readonly rememberPassphrase = signal(true);
  readonly connectingGoogle = signal(false);
  readonly disconnectingGoogle = signal(false);
  readonly showManualToken = signal(false);
  readonly frequency = signal<BackupFrequency>('daily');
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
  readonly showPass = signal(false);
  readonly showPassConfirm = signal(false);
  readonly restoreSystemSms = signal(false);
  readonly maxBackups = MAX_DRIVE_BACKUPS;
  readonly selectedCloud = signal<DriveBackupPreview | null>(null);
  readonly pendingDeleteBackup = signal<DriveBackupPreview | null>(null);
  readonly deletingCloudId = signal<string | null>(null);
  readonly selectedFileName = signal('');
  readonly selectedFileBytes = signal<Uint8Array | null>(null);
  private readonly localBusy = signal(false);

  readonly autoBackupLabel = computed(() => {
    const freq = this.frequency();
    if (freq === 'manual') return 'Manual only · Tap to change';
    const label = formatBackupFrequency(freq);
    if (this.driveConnected() && this.hasCachedPass()) {
      return `Active · ${label}${this.wifiOnly() ? ' · Wi-Fi' : ''}`;
    }
    if (this.driveConnected()) {
      return `${label} · Save password to enable auto`;
    }
    return `${label} · Tap to change`;
  });

  readonly totalSizeLabel = computed(() => {
    const latest = this.history().find((h) => h.status === 'success');
    if (latest) return formatBytes(latest.sizeBytes);
    const estBytes = this.store.messages().reduce((s, m) => s + m.body.length + 120, 0);
    return formatBytes(estBytes);
  });

  readonly isBusy = computed(() => {
    const bp = this.backupOrchestrator.phase();
    const rp = this.restoreOrchestrator.phase();
    return (
      this.localBusy() ||
      this.connectingGoogle() ||
      this.disconnectingGoogle() ||
      (bp !== 'idle' && bp !== 'done' && bp !== 'error') ||
      (rp !== 'idle' && rp !== 'done' && rp !== 'error')
    );
  });

  readonly activeProgress = computed(() => {
    const bp = this.backupOrchestrator.phase();
    if (bp !== 'idle' && bp !== 'done' && bp !== 'error') return this.backupOrchestrator.progress();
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
        void this.loadCloudBackups();
      }
      this.hasCachedPass.set(await this.backupOrchestrator.hasCachedPassphrase());
    } catch {
      this.driveConnected.set(false);
      this.hasCachedPass.set(false);
    }

    if (this.db.status() === 'ready') {
      try {
        this.frequency.set(
          await this.settingsRepo.getPreference<'manual' | 'daily' | 'weekly'>(PREF_BACKUP_FREQ, 'daily')
        );
        this.wifiOnly.set(await this.settingsRepo.getPreference<boolean>(PREF_BACKUP_WIFI, true));
        await this.reloadHistory();
      } catch {
        // Ignore if table unavailable.
      }
    }
  }

  private async reloadHistory(): Promise<void> {
    if (this.db.status() !== 'ready') return;
    const rows = await this.settingsRepo.getBackupHistory(20);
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

  bytes(size: number): string {
    return formatBytes(size);
  }

  formatBackupTime(createdTimeIso: string): string {
    const ms = Date.parse(createdTimeIso);
    return Number.isFinite(ms) ? formatFullDateTime(ms) : createdTimeIso;
  }

  modalTitle(modal: NonNullable<BackupModal>): string {
    if (modal === 'connect') return 'Connect Google Drive';
    if (modal === 'disconnect') return 'Disconnect Google Drive?';
    if (modal === 'manage-password') return 'Backup Password';
    if (modal === 'delete-backup') return 'Delete Backup?';
    if (modal === 'drive-backup') return 'Create Backup Password (one-time)';
    if (modal === 'local-export') return 'Export Encrypted Backup';
    if (modal === 'drive-restore') return 'Restore from Drive';
    return 'Import Encrypted Backup';
  }

  openModal(modal: NonNullable<BackupModal>): void {
    this.lastError.set(null);
    this.passphrase.set('');
    this.passphraseConfirm.set('');
    this.showPass.set(false);
    this.showPassConfirm.set(false);
    this.showManualToken.set(false);
    this.rememberPassphrase.set(true);
    this.activeModal.set(modal);
  }

  closeModal(): void {
    this.activeModal.set(null);
    this.pendingDeleteBackup.set(null);
    this.tokenInput.set('');
    this.passphrase.set('');
    this.passphraseConfirm.set('');
    this.showPass.set(false);
    this.showPassConfirm.set(false);
  }

  openLocalHint(): void {
    this.toast.show('Tap "Import encrypted file (.enc)" below or connect Drive', 'info');
  }

  onBackupButtonClick(): void {
    if (!this.driveConnected()) {
      this.openModal('local-export');
      return;
    }
    if (this.hasCachedPass()) {
      void this.executeDriveBackupWithCachedPassphrase();
      return;
    }
    this.openModal('drive-backup');
  }

  onDriveAccountRowClick(): void {
    this.openModal(this.driveConnected() ? 'disconnect' : 'connect');
  }

  async connectGoogleDriveNative(): Promise<void> {
    if (this.connectingGoogle()) return;
    this.connectingGoogle.set(true);
    this.lastError.set(null);
    try {
      const res = await this.backupOrchestrator.connectWithGoogleNative();
      this.driveConnected.set(res.connected);
      this.accountEmail.set(res.email);
      this.closeModal();
      this.toast.show('Google Drive connected', 'success');
      await this.loadCloudBackups();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
      this.lastError.set(msg);
      this.showManualToken.set(false);
      this.activeModal.set('connect');
      this.toast.show('Google sign-in did not complete', 'warning');
    } finally {
      this.connectingGoogle.set(false);
    }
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
      this.toast.show('Google Drive connected', 'success');
      await this.loadCloudBackups();
    } catch {
      this.toast.show('Could not store token in SecureStorage', 'warning');
    }
  }

  async disconnectDrive(): Promise<void> {
    if (this.disconnectingGoogle()) return;
    this.disconnectingGoogle.set(true);
    try {
      await this.backupOrchestrator.disconnectGoogleDrive();
      this.driveConnected.set(false);
      this.accountEmail.set(null);
      this.hasCachedPass.set(false);
      this.cloudBackups.set([]);
      this.closeModal();
      this.toast.show('Google Drive disconnected', 'info');
    } finally {
      this.disconnectingGoogle.set(false);
    }
  }

  async saveManagedPassword(): Promise<void> {
    const pass = this.validateNewPassphrase();
    if (!pass) return;
    try {
      await this.backupOrchestrator.saveCachedPassphrase(pass);
      this.hasCachedPass.set(true);
      this.closeModal();
      this.toast.show('Backup password saved on device', 'success');
    } catch {
      this.toast.show('Could not save password in SecureStorage', 'warning');
    }
  }

  async clearSavedPassphrase(): Promise<void> {
    await this.backupOrchestrator.clearCachedPassphrase();
    this.hasCachedPass.set(false);
    this.closeModal();
    this.toast.show('Saved password removed from device', 'info');
  }

  async cycleFrequency(): Promise<void> {
    const next =
      BACKUP_FREQUENCY_ORDER[
        (BACKUP_FREQUENCY_ORDER.indexOf(this.frequency()) + 1) % BACKUP_FREQUENCY_ORDER.length
      ];
    this.frequency.set(next);
    if (this.db.status() === 'ready') await this.settingsRepo.setPreference(PREF_BACKUP_FREQ, next);
  }

  async toggleWifiOnly(): Promise<void> {
    const next = !this.wifiOnly();
    this.wifiOnly.set(next);
    if (this.db.status() === 'ready') await this.settingsRepo.setPreference(PREF_BACKUP_WIFI, next);
  }

  async executeDriveBackupWithCachedPassphrase(): Promise<void> {
    const cached = await this.backupOrchestrator.getCachedPassphrase();
    if (!cached) {
      this.hasCachedPass.set(false);
      this.toast.show('Saved passphrase unavailable — please enter it again', 'warning');
      return;
    }
    await this.runDriveBackupWithPassphrase(cached, false);
  }

  async executeDriveBackup(): Promise<void> {
    const pass = this.validateNewPassphrase();
    if (!pass) return;
    await this.runDriveBackupWithPassphrase(pass, true);
  }

  private async runDriveBackupWithPassphrase(pass: string, updateCacheChoice: boolean): Promise<void> {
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
      if (updateCacheChoice) {
        if (this.rememberPassphrase()) {
          await this.backupOrchestrator.saveCachedPassphrase(pass);
          this.hasCachedPass.set(true);
        } else {
          await this.backupOrchestrator.clearCachedPassphrase();
          this.hasCachedPass.set(false);
        }
      }
      this.toast.show(`Backed up ${res.messageCount} messages`, 'success');
      await this.loadCloudBackups();
    } else {
      this.lastError.set(res.errorMessage ?? 'Backup failed.');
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
      this.toast.show(`Exported ${payload.data.messages.length} encrypted messages`, 'success');
    } catch (err) {
      this.lastError.set(err instanceof Error ? err.message : 'Local export failed.');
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
      // Fallback to download.
    }
    return false;
  }

  async loadCloudBackups(): Promise<void> {
    this.lastError.set(null);
    try {
      this.cloudBackups.set(await this.restoreOrchestrator.listAvailableBackups());
    } catch (err) {
      this.lastError.set(err instanceof Error ? err.message : 'Could not list Drive backups.');
    }
  }

  selectCloudRestore(item: DriveBackupPreview): void {
    this.selectedCloud.set(item);
    this.restoreSystemSms.set(this.store.isDefaultSmsApp());
    this.openModal('drive-restore');
  }

  async executeDriveRestoreWithCachedPassword(target: DriveBackupPreview): Promise<void> {
    const cached = await this.backupOrchestrator.getCachedPassphrase();
    if (!cached) {
      this.hasCachedPass.set(false);
      this.toast.show('Saved password unavailable — please enter it below', 'warning');
      return;
    }
    await this.runDriveRestore(target, cached);
  }

  async executeDriveRestore(target: DriveBackupPreview): Promise<void> {
    const pass = this.passphrase();
    if (!pass) {
      this.toast.show('Enter your backup password', 'warning');
      return;
    }
    await this.runDriveRestore(target, pass);
  }

  private async runDriveRestore(target: DriveBackupPreview, pass: string): Promise<void> {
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
      this.lastError.set(err instanceof Error ? err.message : 'Restore failed.');
    }
  }

  confirmDeleteCloud(item: DriveBackupPreview): void {
    this.pendingDeleteBackup.set(item);
    this.openModal('delete-backup');
  }

  async executeDeleteCloud(target: DriveBackupPreview): Promise<void> {
    if (this.deletingCloudId()) return;
    this.deletingCloudId.set(target.fileId);
    try {
      await this.restoreOrchestrator.deleteCloudBackup(target.fileId);
      this.cloudBackups.update((list) => list.filter((f) => f.fileId !== target.fileId));
      this.closeModal();
      this.toast.show('Cloud backup deleted from Google Drive', 'info');
    } catch {
      this.toast.show('Delete failed', 'warning');
    } finally {
      this.deletingCloudId.set(null);
    }
  }

  async onLocalFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.selectedFileName.set(file.name);
    this.selectedFileBytes.set(new Uint8Array(await file.arrayBuffer()));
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
      this.lastError.set(err instanceof Error ? err.message : 'Import failed.');
    }
  }

  private validateNewPassphrase(): string | null {
    const p1 = this.passphrase();
    const p2 = this.passphraseConfirm();
    if (p1.length < 8) {
      this.toast.show('Use at least 8 characters', 'warning');
      return null;
    }
    if (p1 !== p2) {
      this.toast.show('Passphrases do not match', 'warning');
      return null;
    }
    return p1;
  }
}
