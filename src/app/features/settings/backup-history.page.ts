import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  LucideArrowLeft,
  LucideCalendarClock,
  LucideCircleCheck,
  LucideCircleX,
  LucideClock,
  LucideCloudUpload,
  LucideHardDrive,
  LucideLock,
  LucideRefreshCw,
  LucideTriangleExclamationPoint,
  LucideWifi,
} from '@lucide/angular';
import { BackupOrchestratorService, MAX_DRIVE_BACKUPS } from '../../core/backup/backup-orchestrator.service';
import {
  BackupFrequency,
  computeNextBackupDueMs,
  evaluateBackupHealth,
  formatBackupFrequency,
  formatBackupTypeTitle,
} from '../../core/backup/backup-schedule.util';
import {
  DriveBackupPreview,
  RestoreOrchestratorService,
} from '../../core/backup/restore-orchestrator.service';
import { BackupHistoryItem } from '../../core/models/sms.model';
import { DatabaseService } from '../../data-access/database/database.service';
import { SettingsRepository } from '../../data-access/repositories/settings.repository';
import { formatBytes, formatFullDateTime, formatRelativeTime } from '../../shared/utils/formatters';

const PREF_BACKUP_FREQ = 'backup.frequency';
const PREF_BACKUP_WIFI = 'backup.wifi_only';

@Component({
  selector: 'app-backup-history-page',
  standalone: true,
  imports: [
    RouterLink,
    LucideArrowLeft,
    LucideCalendarClock,
    LucideCircleCheck,
    LucideCircleX,
    LucideClock,
    LucideCloudUpload,
    LucideHardDrive,
    LucideLock,
    LucideRefreshCw,
    LucideTriangleExclamationPoint,
    LucideWifi,
  ],
  template: `
    <div class="bh-shell">
      <header class="slate-header">
        <a class="back-btn" routerLink="/settings" aria-label="Back to settings">
          <svg lucideArrowLeft [size]="22"></svg>
        </a>
        <h1>Past backups &amp; status</h1>
        <button
          type="button"
          class="hdr-refresh"
          [disabled]="loading()"
          aria-label="Refresh backup status"
          (click)="loadAll()"
        >
          <svg lucideRefreshCw [size]="19" [class.spin]="loading()"></svg>
        </button>
      </header>

      <section
        class="status-card"
        [class.ok]="health() === 'backed_up'"
        [class.warn]="health() === 'overdue'"
        [class.none]="health() === 'never_backed_up'"
        role="status"
      >
        <div class="status-top">
          @if (health() === 'backed_up') {
            <svg lucideCircleCheck [size]="26" class="st-ic ok"></svg>
          } @else if (health() === 'overdue') {
            <svg lucideTriangleExclamationPoint [size]="26" class="st-ic warn"></svg>
          } @else {
            <svg lucideCircleX [size]="26" class="st-ic none"></svg>
          }
          <div class="st-copy">
            <h2>{{ healthTitle() }}</h2>
            <p>{{ healthSubtitle() }}</p>
          </div>
        </div>

        @if (lastSuccess(); as ok) {
          <div class="st-metrics">
            <span>{{ ok.messageCount }} SMS</span>
            <span>·</span>
            <span>{{ bytes(ok.sizeBytes) }}</span>
            <span>·</span>
            <span>{{ typeTitle(ok.backupType) }}</span>
          </div>
        }

        @if (latestAttemptFailed(); as fail) {
          <div class="fail-callout" role="alert">
            <svg lucideTriangleExclamationPoint [size]="15"></svg>
            <span>
              Latest attempt failed ({{ rel(fail.createdAtMs) }}):
              {{ fail.errorMessage || 'Unknown error.' }}
            </span>
          </div>
        }

        <div class="cta-row">
          <a class="solid-pill" routerLink="/backup">Manage Backup &amp; Restore</a>
        </div>
      </section>

      <div class="sub-head">Auto-backup info</div>
      <div class="flat-list">
        <div class="i-row">
          <svg lucideCalendarClock [size]="20" class="i-ic"></svg>
          <span class="i-label">Schedule</span>
          <span class="i-val">{{ freqLabel() }}</span>
        </div>
        <div class="i-row">
          <svg lucideCloudUpload [size]="20" class="i-ic"></svg>
          <span class="i-label">Auto-backup status</span>
          <span class="i-val" [class.accent]="autoBackupReady()">{{ autoStatusLabel() }}</span>
        </div>
        <div class="i-row">
          <svg lucideClock [size]="20" class="i-ic"></svg>
          <span class="i-label">Next backup due</span>
          <span class="i-val">{{ nextDueLabel() }}</span>
        </div>
        <div class="i-row">
          <svg lucideWifi [size]="20" class="i-ic"></svg>
          <span class="i-label">Network rule</span>
          <span class="i-val">{{ wifiOnly() ? 'Wi-Fi only' : 'Wi-Fi or mobile data' }}</span>
        </div>
        <div class="i-row">
          <svg lucideHardDrive [size]="20" class="i-ic"></svg>
          <span class="i-label">Google Drive</span>
          <span class="i-val">{{ driveConnected() ? 'Connected' : 'Not connected' }}</span>
        </div>
        <div class="i-row">
          <svg lucideLock [size]="20" class="i-ic"></svg>
          <span class="i-label">Saved password</span>
          <span class="i-val">{{ hasCachedPass() ? 'Saved on device' : 'Not saved' }}</span>
        </div>
      </div>
      <p class="helper-note">
        Auto-backup runs silently when you open or return to SmartSMS Organizer once the selected
        interval has passed (Daily: 24h, Weekly: 7 days, Monthly: 30 days) and network rules match.
      </p>

      @if (driveConnected()) {
        <div class="sub-head">Google Drive cloud copies · Keeps latest {{ maxBackups }}</div>
        @if (cloudError(); as err) {
          <p class="helper-note err-text">{{ err }}</p>
        } @else if (cloudBackups().length === 0) {
          <p class="helper-note">
            {{ loadingCloud() ? 'Checking Google Drive…' : 'No encrypted backup files found on Google Drive yet.' }}
          </p>
        } @else {
          <div class="flat-list">
            @for (item of cloudBackups(); track item.fileId) {
              <div class="h-row">
                <svg lucideCircleCheck [size]="18" class="h-ic ok"></svg>
                <div class="h-copy">
                  <div class="h-title">{{ formatCloudTime(item.createdTime) }}</div>
                  <div class="h-sub">{{ item.backupType }} · {{ item.messageCount }} SMS · {{ bytes(item.sizeBytes) }}</div>
                </div>
              </div>
            }
          </div>
        }
      }

      <div class="sub-head">Past backups history</div>
      @if (dbReady() && history().length > 0) {
        <div class="flat-list">
          @for (item of history(); track item.id) {
            <div class="h-row">
              @if (item.status === 'success') {
                <svg lucideCircleCheck [size]="19" class="h-ic ok"></svg>
              } @else {
                <svg lucideCircleX [size]="19" class="h-ic fail"></svg>
              }
              <div class="h-copy">
                <div class="h-title-line">
                  <span class="h-title">{{ typeTitle(item.backupType) }}</span>
                  <span class="h-badge" [class.ok]="item.status === 'success'" [class.fail]="item.status !== 'success'">
                    {{ item.status === 'success' ? 'Success' : 'Failed' }}
                  </span>
                </div>
                <div class="h-sub">{{ fullTime(item.createdAtMs) }} · {{ rel(item.createdAtMs) }}</div>
                @if (item.status === 'success') {
                  <div class="h-meta">{{ item.messageCount }} SMS · {{ bytes(item.sizeBytes) }} · AES-256-GCM</div>
                } @else {
                  <div class="h-meta err-text">{{ item.errorMessage || 'Backup did not complete.' }}</div>
                }
              </div>
            </div>
          }
        </div>
      } @else {
        <div class="empty-box">
          <p>
            {{ dbReady() ? 'No backups recorded yet. Run your first encrypted backup to protect your SMS.' : 'Local backup history is available on the Android device.' }}
          </p>
          <a class="outline-pill" routerLink="/backup">Open Backup &amp; Restore</a>
        </div>
      }
    </div>
  `,
  styles: `
    .bh-shell {
      min-height: 100%;
      max-width: 720px;
      margin: 0 auto;
      padding-bottom: calc(var(--bottom-nav-height) + var(--safe-bottom) + 24px);
      background: var(--bg-app);
      color: var(--text-primary);
    }
    .slate-header {
      position: sticky;
      top: 0;
      z-index: 10;
      display: flex;
      align-items: center;
      gap: 10px;
      padding: calc(var(--safe-top) + 12px) 12px 14px;
      background: var(--bg-header-slate);
      border-bottom: 1px solid var(--divider);
    }
    .slate-header h1 { flex: 1; margin: 0; font-size: 20px; font-weight: 400; color: var(--text-primary); }
    .back-btn, .hdr-refresh {
      width: 40px; height: 40px; border-radius: 50%; border: none; background: transparent;
      display: grid; place-items: center; color: var(--text-primary); text-decoration: none; cursor: pointer;
    }
    .hdr-refresh:disabled { opacity: 0.5; }
    .spin { animation: rotate 0.8s linear infinite; }
    @keyframes rotate { to { transform: rotate(360deg); } }

    .status-card {
      margin: 16px;
      padding: 16px;
      border-radius: 16px;
      border: 1px solid var(--divider);
      background: var(--bg-surface);
    }
    .status-card.ok { border-color: rgba(16, 185, 129, 0.35); }
    .status-card.warn { border-color: rgba(245, 158, 11, 0.4); }
    .status-top { display: flex; align-items: flex-start; gap: 12px; }
    .st-ic { flex-shrink: 0; margin-top: 2px; }
    .st-ic.ok, .h-ic.ok { color: #10b981; }
    .st-ic.warn { color: #f59e0b; }
    .st-ic.none, .h-ic.fail { color: var(--danger); }
    .st-copy h2 { margin: 0; font-size: 18px; font-weight: 600; color: var(--text-primary); }
    .st-copy p { margin: 3px 0 0; font-size: 13px; color: var(--text-secondary); line-height: 1.4; }
    .st-metrics { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 12px; font-size: 13px; color: var(--text-primary); }
    .fail-callout {
      display: flex; align-items: flex-start; gap: 7px; margin-top: 12px; padding: 9px 11px;
      border-radius: 10px; background: rgba(239, 68, 68, 0.12); color: var(--danger);
      font-size: 12px; line-height: 1.4;
    }
    .cta-row { margin-top: 14px; }
    .solid-pill, .outline-pill {
      display: inline-flex; align-items: center; justify-content: center;
      min-height: 38px; padding: 0 18px; border-radius: 9999px; font-size: 14px; font-weight: 600;
      text-decoration: none;
    }
    .solid-pill { background: var(--accent); color: #fff; }
    .outline-pill { border: 1px solid var(--border-strong); color: var(--text-primary); }

    .sub-head {
      padding: 18px 20px 6px;
      font-size: 12px;
      font-weight: 600;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--text-muted);
    }
    .flat-list { display: flex; flex-direction: column; }
    .i-row {
      display: flex; align-items: center; gap: 14px; min-height: 50px; padding: 0 20px;
      border-bottom: 1px solid var(--divider); font-size: 14px;
    }
    .i-ic { color: var(--text-muted); flex-shrink: 0; }
    .i-label { flex: 1; color: var(--text-primary); }
    .i-val { font-size: 13px; color: var(--text-secondary); text-align: right; }
    .i-val.accent { color: #10b981; font-weight: 600; }
    .helper-note { margin: 8px 20px 4px; font-size: 12px; color: var(--text-muted); line-height: 1.45; }
    .err-text { color: var(--danger); }

    .h-row {
      display: flex; align-items: flex-start; gap: 13px; padding: 13px 20px;
      border-bottom: 1px solid var(--divider);
    }
    .h-ic { flex-shrink: 0; margin-top: 2px; }
    .h-copy { flex: 1; min-width: 0; }
    .h-title-line { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .h-title { font-size: 15px; font-weight: 500; color: var(--text-primary); }
    .h-badge { font-size: 11px; font-weight: 600; padding: 2px 8px; border-radius: 9999px; }
    .h-badge.ok { background: rgba(16, 185, 129, 0.14); color: #10b981; }
    .h-badge.fail { background: rgba(239, 68, 68, 0.14); color: var(--danger); }
    .h-sub { margin-top: 2px; font-size: 12px; color: var(--text-secondary); }
    .h-meta { margin-top: 3px; font-size: 12px; color: var(--text-muted); }

    .empty-box {
      margin: 12px 20px; padding: 18px; border-radius: 14px; border: 1px dashed var(--border-strong);
      text-align: center; font-size: 13px; color: var(--text-secondary);
    }
    .empty-box p { margin: 0 0 12px; line-height: 1.45; }
  `,
})
export class BackupHistoryPageComponent implements OnInit {
  private readonly db = inject(DatabaseService);
  private readonly settingsRepo = inject(SettingsRepository);
  private readonly backupOrchestrator = inject(BackupOrchestratorService);
  private readonly restoreOrchestrator = inject(RestoreOrchestratorService);

  readonly maxBackups = MAX_DRIVE_BACKUPS;
  readonly loading = signal(false);
  readonly loadingCloud = signal(false);
  readonly dbReady = signal(false);
  readonly driveConnected = signal(false);
  readonly hasCachedPass = signal(false);
  readonly frequency = signal<BackupFrequency>('daily');
  readonly wifiOnly = signal(true);
  readonly history = signal<BackupHistoryItem[]>([]);
  readonly cloudBackups = signal<DriveBackupPreview[]>([]);
  readonly cloudError = signal<string | null>(null);

  readonly lastSuccess = computed(() => this.history().find((h) => h.status === 'success') ?? null);

  readonly latestAttemptFailed = computed(() => {
    const first = this.history()[0];
    return first && first.status === 'failed' ? first : null;
  });

  readonly autoBackupReady = computed(
    () => this.frequency() !== 'manual' && this.driveConnected() && this.hasCachedPass()
  );

  readonly health = computed(() =>
    evaluateBackupHealth(
      this.lastSuccess()?.createdAtMs ?? null,
      this.frequency(),
      this.autoBackupReady()
    )
  );

  readonly healthTitle = computed(() => {
    const h = this.health();
    if (h === 'backed_up') return 'Your SMS are backed up';
    if (h === 'overdue') return 'Scheduled backup is due';
    return 'Not backed up yet';
  });

  readonly healthSubtitle = computed(() => {
    const ok = this.lastSuccess();
    if (!ok) {
      return 'No successful encrypted backup found on this device yet.';
    }
    return `Last backed up ${formatFullDateTime(ok.createdAtMs)} (${formatRelativeTime(ok.createdAtMs)}).`;
  });

  readonly freqLabel = computed(() => formatBackupFrequency(this.frequency()));

  readonly autoStatusLabel = computed(() => {
    if (this.frequency() === 'manual') return 'Off (Manual)';
    if (!this.driveConnected()) return 'Connect Drive';
    if (!this.hasCachedPass()) return 'Save password';
    return 'Active';
  });

  readonly nextDueLabel = computed(() => {
    if (this.frequency() === 'manual') return '—';
    const due = computeNextBackupDueMs(this.lastSuccess()?.createdAtMs ?? null, this.frequency());
    if (due === null) return '—';
    if (due === 0 || due <= Date.now()) {
      return this.autoBackupReady() ? 'Due on next app open' : 'Waiting for setup';
    }
    return `${formatFullDateTime(due)} (${formatRelativeTime(due)})`;
  });

  ngOnInit(): void {
    void this.loadAll();
  }

  async loadAll(): Promise<void> {
    this.loading.set(true);
    try {
      const ready = this.db.status() === 'ready';
      this.dbReady.set(ready);

      try {
        const connected = await this.backupOrchestrator.isConnected();
        this.driveConnected.set(connected);
        this.hasCachedPass.set(await this.backupOrchestrator.hasCachedPassphrase());
        if (connected) {
          void this.refreshCloudCopies();
        } else {
          this.cloudBackups.set([]);
          this.cloudError.set(null);
        }
      } catch {
        this.driveConnected.set(false);
        this.hasCachedPass.set(false);
      }

      if (ready) {
        const [freq, wifi, rows] = await Promise.all([
          this.settingsRepo.getPreference<BackupFrequency>(PREF_BACKUP_FREQ, 'daily'),
          this.settingsRepo.getPreference<boolean>(PREF_BACKUP_WIFI, true),
          this.settingsRepo.getBackupHistory(30),
        ]);
        this.frequency.set(freq);
        this.wifiOnly.set(wifi);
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
    } finally {
      this.loading.set(false);
    }
  }

  private async refreshCloudCopies(): Promise<void> {
    this.loadingCloud.set(true);
    this.cloudError.set(null);
    try {
      this.cloudBackups.set(await this.restoreOrchestrator.listAvailableBackups());
    } catch (err) {
      this.cloudError.set(
        err instanceof Error ? err.message : 'Unable to reach Google Drive right now.'
      );
    } finally {
      this.loadingCloud.set(false);
    }
  }

  typeTitle(type: BackupFrequency): string {
    return formatBackupTypeTitle(type);
  }

  bytes(size: number): string {
    return formatBytes(size);
  }

  fullTime(ts: number): string {
    return formatFullDateTime(ts);
  }

  rel(ts: number): string {
    return formatRelativeTime(ts);
  }

  formatCloudTime(iso: string): string {
    const ms = Date.parse(iso);
    return Number.isFinite(ms) ? formatFullDateTime(ms) : iso;
  }
}
