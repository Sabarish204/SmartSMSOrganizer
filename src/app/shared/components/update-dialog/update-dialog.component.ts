import { Component, inject } from '@angular/core';
import { LucideDownload, LucideX } from '@lucide/angular';
import { AppUpdateService } from '../../../core/services/app-update.service';
import { formatBytes } from '../../utils/formatters';

@Component({
  selector: 'app-update-dialog',
  standalone: true,
  imports: [LucideDownload, LucideX],
  template: `
    @if (updater.showPrompt() && updater.availableUpdate(); as update) {
      <div class="sheet-backdrop" (click)="updater.dismissPrompt()" role="presentation">
        <div
          class="sheet-panel upd-panel"
          (click)="$event.stopPropagation()"
          (keydown.escape)="updater.dismissPrompt()"
          role="dialog"
          aria-label="App update available"
        >
          <div class="sheet-header">
            <h2 class="upd-title">
              <svg lucideDownload [size]="18"></svg>
              Update available
            </h2>
            <button
              type="button"
              class="icon-btn"
              aria-label="Close"
              [disabled]="updater.downloading()"
              (click)="updater.dismissPrompt()"
            >
              <svg lucideX [size]="18"></svg>
            </button>
          </div>

          <p class="upd-meta">
            v{{ updater.installedVersion() }} → <strong>v{{ update.versionName }}</strong>
            @if (update.apkSizeBytes > 0) {
              <span> · {{ bytes(update.apkSizeBytes) }}</span>
            }
          </p>

          <p class="upd-notes">{{ update.releaseNotes }}</p>
          <p class="upd-safe">Installs over your existing app and preserves all messages, rules, and backups.</p>

          @if (updater.downloading()) {
            <div class="upd-progress" role="status">
              <div class="upd-prog-row">
                <span>{{ phaseLabel() }}</span>
                <span>{{ updater.progress() }}%</span>
              </div>
              <div class="upd-track">
                <div class="upd-fill" [style.width.%]="updater.progress()"></div>
              </div>
            </div>
          }

          @if (updater.error(); as err) {
            <p class="upd-err" role="alert">{{ err }}</p>
          }

          <div class="upd-actions">
            @if (updater.needsInstallPermission()) {
              <button type="button" class="btn-secondary full" (click)="updater.openInstallSettings()">
                Allow Unknown Apps
              </button>
            } @else {
              <button
                type="button"
                class="btn-secondary full"
                [disabled]="updater.downloading()"
                (click)="updater.dismissPrompt()"
              >
                Later
              </button>
            }
            <button
              type="button"
              class="btn-primary full"
              [disabled]="updater.downloading()"
              (click)="updater.startDownloadAndInstall()"
            >
              {{ updater.downloading() ? 'Updating…' : 'Update now' }}
            </button>
          </div>
        </div>
      </div>
    }
  `,
  styles: `
    .upd-title { display: inline-flex; align-items: center; gap: 8px; }
    .upd-meta { margin: 0 0 10px; font-size: 14px; color: var(--text-primary); }
    .upd-notes {
      margin: 0 0 10px; padding: 10px 12px; border-radius: 10px;
      background: var(--bg-surface-muted); color: var(--text-secondary);
      font-size: 13px; line-height: 1.45; white-space: pre-line;
      max-height: 140px; overflow-y: auto;
    }
    .upd-safe { margin: 0 0 14px; font-size: 12px; color: var(--text-muted); }
    .upd-progress { margin-bottom: 14px; }
    .upd-prog-row { display: flex; justify-content: space-between; font-size: 12px; color: var(--text-secondary); margin-bottom: 5px; }
    .upd-track { height: 6px; border-radius: 9999px; background: var(--bg-surface-muted); overflow: hidden; }
    .upd-fill { height: 100%; background: var(--accent); transition: width 160ms ease; }
    .upd-err { margin: 0 0 12px; font-size: 13px; color: var(--danger); }
    .upd-actions { display: flex; gap: 10px; }
    .full { width: 100%; }
  `,
})
export class UpdateDialogComponent {
  readonly updater = inject(AppUpdateService);

  bytes(size: number): string {
    return formatBytes(size);
  }

  phaseLabel(): string {
    const p = this.updater.phase();
    if (p === 'verifying') return 'Verifying SHA-256 checksum…';
    if (p === 'installing') return 'Opening Android installer…';
    return 'Downloading update…';
  }
}
