import { Component, inject, signal } from '@angular/core';
import {
  LucideCircleCheck,
  LucideCircleX,
  LucideCloudDownload,
  LucideCloudUpload,
  LucideLock,
  LucideShieldCheck,
  LucideTriangleExclamationPoint,
  LucideWifi,
  LucideX,
} from '@lucide/angular';
import { BackupHistoryItem } from '../../core/models/sms.model';
import { SyntheticDataService } from '../../core/services/synthetic-data.service';
import { ToastService } from '../../core/services/toast.service';
import { AppCardComponent } from '../../shared/components/app-card/app-card.component';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { SectionHeaderComponent } from '../../shared/components/section-header/section-header.component';
import { formatBytes, formatRelativeTime } from '../../shared/utils/formatters';

@Component({
  selector: 'app-backup-page',
  standalone: true,
  imports: [
    LucideCloudUpload,
    LucideCloudDownload,
    LucideLock,
    LucideShieldCheck,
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
        subtitle="Encrypted Google Drive appDataFolder"
        backLink="/settings"
      />

      <div class="preview-banner">
        <svg lucideShieldCheck [size]="18"></svg>
        <span>UI preview mode — real Google OAuth 2.0, AES-256-GCM encryption, and Drive upload/restore ship in <strong>Phases 7 &amp; 8</strong>.</span>
      </div>

      <app-card [elevated]="true">
        <div class="status-top">
          <div>
            <div class="label-sm">Google Drive Status</div>
            <strong class="status-title">
              {{ store.isDriveConnectedPreview() ? 'Connected (Preview)' : 'Disconnected' }}
            </strong>
            <div class="muted-note">Scope: drive.appdata (private hidden app folder)</div>
          </div>
          <button
            type="button"
            class="btn-secondary"
            (click)="store.isDriveConnectedPreview.set(!store.isDriveConnectedPreview())"
          >
            {{ store.isDriveConnectedPreview() ? 'Disconnect' : 'Connect' }}
          </button>
        </div>
        <div class="action-grid">
          <button type="button" class="btn-primary" (click)="toast.show('Real backup executes in Phase 7', 'info')">
            <svg lucideCloudUpload [size]="16"></svg>
            Back Up Now
          </button>
          <button type="button" class="btn-secondary" (click)="previewRestore(store.backupHistory()[0])">
            <svg lucideCloudDownload [size]="16"></svg>
            Restore
          </button>
        </div>
      </app-card>

      <div class="preview-banner key-warn">
        <svg lucideTriangleExclamationPoint [size]="18"></svg>
        <span><strong>AES-256-GCM Encryption:</strong> Keys are never stored inside backups. If your passphrase is lost and your device is reset, backups cannot be decrypted.</span>
      </div>

      <app-section-header title="Schedule & Preferences" />
      <app-card>
        <div class="chip-row">
          <button type="button" class="chip" [class.active]="store.backupFrequency() === 'manual'" (click)="store.backupFrequency.set('manual')">Manual</button>
          <button type="button" class="chip" [class.active]="store.backupFrequency() === 'daily'" (click)="store.backupFrequency.set('daily')">Daily</button>
          <button type="button" class="chip" [class.active]="store.backupFrequency() === 'weekly'" (click)="store.backupFrequency.set('weekly')">Weekly</button>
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
            [class.on]="store.backupWifiOnly()"
            aria-label="Toggle Wi-Fi only backups"
            (click)="store.backupWifiOnly.set(!store.backupWifiOnly())"
          ></button>
        </div>
        <div class="pref-row">
          <div class="pref-left">
            <svg lucideLock [size]="18"></svg>
            <div>
              <div class="label-bold">Encryption</div>
              <div class="muted-note">PBKDF2-HMAC-SHA256 + AES-256-GCM</div>
            </div>
          </div>
          <span class="enc-pill">Active</span>
        </div>
      </app-card>

      <app-section-header title="Backup History" />
      <div class="list-stack">
        @for (item of store.backupHistory(); track item.id) {
          <app-card>
            <div class="hist-row">
              <div class="hist-left">
                @if (item.status === 'success') {
                  <svg lucideCircleCheck [size]="20" class="ok-ic"></svg>
                } @else {
                  <svg lucideCircleX [size]="20" class="fail-ic"></svg>
                }
                <div>
                  <div class="label-bold">{{ item.backupType }} backup · {{ relative(item.createdAtMs) }}</div>
                  <div class="muted-note">
                    @if (item.status === 'success') {
                      {{ item.messageCount }} msgs · {{ bytes(item.sizeBytes) }} · key {{ item.keyId.slice(0, 8) }}
                    } @else {
                      {{ item.errorMessage }}
                    }
                  </div>
                </div>
              </div>
              @if (item.status === 'success') {
                <button type="button" class="chip" (click)="previewRestore(item)">Preview</button>
              }
            </div>
          </app-card>
        }
      </div>

      @if (restoreTarget(); as target) {
        <div class="sheet-backdrop" (click)="restoreTarget.set(null)" role="presentation">
          <div class="sheet-panel" (click)="$event.stopPropagation()" (keydown.escape)="restoreTarget.set(null)" role="dialog" aria-label="Restore preview">
            <div class="sheet-header">
              <h2>Restore Preview</h2>
              <button type="button" class="icon-btn" aria-label="Close" (click)="restoreTarget.set(null)">
                <svg lucideX [size]="18"></svg>
              </button>
            </div>
            <p class="muted-note">
              Non-destructive merge using <code>dedup_hash</code>. Existing messages are never silently overwritten.
            </p>
            <dl class="r-grid">
              <dt>Archive</dt><dd>{{ target.id }}</dd>
              <dt>Messages</dt><dd>{{ target.messageCount }}</dd>
              <dt>Size</dt><dd>{{ bytes(target.sizeBytes) }}</dd>
              <dt>Schema</dt><dd>v{{ target.schemaVersion }}</dd>
              <dt>Key ID</dt><dd>{{ target.keyId }}</dd>
            </dl>
            <button type="button" class="btn-primary full" (click)="confirmPreview()">
              Confirm (Preview Only)
            </button>
          </div>
        </div>
      }
    </div>
  `,
  styles: `
    .status-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 14px; }
    .label-sm { font-size: var(--text-xs); color: var(--text-muted); font-weight: 600; }
    .status-title { display: block; font-size: var(--text-lg); margin: 2px 0; }
    .action-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .key-warn { margin-top: 12px; background: var(--warning-soft); border-color: color-mix(in srgb, var(--warning) 30%, transparent); }
    .pref-row { display: flex; justify-content: space-between; align-items: center; padding: 12px 0; border-top: 1px solid var(--border-subtle); gap: 10px; }
    .pref-left { display: flex; align-items: center; gap: 12px; color: var(--text-secondary); }
    .label-bold { font-size: var(--text-sm); font-weight: 700; color: var(--text-primary); text-transform: capitalize; }
    .enc-pill { padding: 3px 10px; border-radius: var(--radius-pill); background: var(--success-soft); color: var(--success); font-size: 11px; font-weight: 700; }
    .hist-row { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
    .hist-left { display: flex; align-items: center; gap: 10px; }
    .ok-ic { color: var(--success); flex-shrink: 0; }
    .fail-ic { color: var(--danger); flex-shrink: 0; }
    .r-grid { display: grid; grid-template-columns: 90px 1fr; gap: 8px; margin: 14px 0 18px; font-size: var(--text-sm); }
    .r-grid dt { color: var(--text-muted); font-weight: 600; }
    .r-grid dd { margin: 0; font-weight: 600; }
    .full { width: 100%; }
  `,
})
export class BackupPageComponent {
  readonly store = inject(SyntheticDataService);
  readonly toast = inject(ToastService);
  readonly restoreTarget = signal<BackupHistoryItem | null>(null);

  relative(ts: number): string {
    return formatRelativeTime(ts);
  }
  bytes(size: number): string {
    return formatBytes(size);
  }
  previewRestore(item?: BackupHistoryItem): void {
    if (item && item.status === 'success') this.restoreTarget.set(item);
  }
  confirmPreview(): void {
    this.restoreTarget.set(null);
    this.toast.show('Real encrypted restore ships in Phase 8');
  }
}
