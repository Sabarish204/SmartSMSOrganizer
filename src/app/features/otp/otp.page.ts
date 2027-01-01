import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Clipboard } from '@capacitor/clipboard';
import {
  LucideCopy,
  LucideEye,
  LucideEyeOff,
  LucideKeyRound,
  LucideSearch,
  LucideShieldCheck,
  LucideTrash,
} from '@lucide/angular';
import { HapticsService } from '../../core/services/haptics.service';
import { SmsSyncService } from '../../core/services/sms-sync.service';
import { SyntheticDataService } from '../../core/services/synthetic-data.service';
import { ToastService } from '../../core/services/toast.service';
import { DatabaseService } from '../../data-access/database/database.service';
import { SettingsRepository } from '../../data-access/repositories/settings.repository';
import { AppCardComponent } from '../../shared/components/app-card/app-card.component';
import { EmptyStateComponent } from '../../shared/components/empty-state/empty-state.component';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { formatRelativeTime } from '../../shared/utils/formatters';

const PREF_OTP_ENABLED = 'otp.auto_cleanup_enabled';
const PREF_OTP_DAYS = 'otp.retention_days';

@Component({
  selector: 'app-otp-page',
  standalone: true,
  imports: [
    FormsModule,
    RouterLink,
    LucideSearch,
    LucideCopy,
    LucideEye,
    LucideEyeOff,
    LucideKeyRound,
    LucideShieldCheck,
    LucideTrash,
    PageHeaderComponent,
    AppCardComponent,
    EmptyStateComponent,
  ],
  template: `
    <div class="page-shell">
      <app-page-header title="OTP Manager" subtitle="Extracted offline · never uploaded or logged" backLink="/messages" />

      <div class="preview-banner">
        <svg lucideShieldCheck [size]="18"></svg>
        <span>OTPs stay 100% on-device. Auto-cleanup is <strong>OFF</strong> by default and moves old OTPs to Trash only when enabled.</span>
      </div>

      <div class="search-input-wrap search-gap">
        <svg lucideSearch [size]="18"></svg>
        <input
          type="search"
          placeholder="Search OTP sender or code..."
          [ngModel]="query()"
          (ngModelChange)="query.set($event)"
        />
      </div>

      <app-card class="cleanup-card">
        <div class="cleanup-row">
          <div>
            <div class="title-sm">Optional Auto-Cleanup</div>
            <div class="muted-note">Move OTPs older than {{ store.otpRetentionDays() }} day(s) to Trash</div>
          </div>
          <button
            type="button"
            class="toggle-btn"
            [class.on]="store.otpAutoCleanupEnabled()"
            aria-label="Toggle OTP auto cleanup"
            (click)="onToggleCleanup()"
          ></button>
        </div>

        <div class="ret-row">
          @for (d of retentionOptions; track d) {
            <button
              type="button"
              class="ret-pill"
              [class.active]="store.otpRetentionDays() === d"
              (click)="setRetentionDays(d)"
            >
              {{ d === 1 ? '24h' : d + ' days' }}
            </button>
          }
          <button
            type="button"
            class="clean-now-btn"
            [disabled]="expiredCount() === 0"
            (click)="cleanNow()"
          >
            <svg lucideTrash [size]="13"></svg>
            Clean ({{ expiredCount() }})
          </button>
        </div>
      </app-card>

      @if (confirmEnableOpen()) {
        <div class="sheet-backdrop" (click)="confirmEnableOpen.set(false)" role="presentation">
          <div class="sheet-panel" (click)="$event.stopPropagation()" (keydown.escape)="confirmEnableOpen.set(false)" role="dialog" aria-label="Enable OTP auto-cleanup">
            <h2>Enable OTP auto-cleanup?</h2>
            <p class="muted-note">
              On app launch, OTP messages older than <strong>{{ store.otpRetentionDays() }} day(s)</strong> will be moved to <strong>Settings → Trash</strong> where you can still restore them.
            </p>
            <div class="sheet-actions">
              <button type="button" class="btn-secondary" (click)="confirmEnableOpen.set(false)">Cancel</button>
              <button type="button" class="btn-primary" (click)="confirmEnable()">Enable</button>
            </div>
          </div>
        </div>
      }

      @if (filteredOtps().length === 0) {
        <app-empty-state title="No OTPs found" description="No verification codes match your filter.">
          <svg icon lucideKeyRound [size]="28"></svg>
        </app-empty-state>
      } @else {
        <div class="list-stack otp-list">
          @for (msg of filteredOtps(); track msg.id) {
            <app-card>
              <div class="otp-head">
                <div>
                  <a class="sender-link" [routerLink]="['/conversations', msg.conversationId]">{{ msg.address }}</a>
                  <span class="time-txt"> · {{ relative(msg.timestampMs) }}</span>
                </div>
                <span class="status-pill" [class.expired]="(msg.otpExpiresInMin ?? 0) === 0">
                  {{ (msg.otpExpiresInMin ?? 0) > 0 ? 'Active' : 'Expired' }}
                </span>
              </div>
              <div class="code-row">
                <strong class="otp-digits">
                  {{ revealed()[msg.id] ? msg.otpCode : '••••••' }}
                </strong>
                <div class="code-btns">
                  <button type="button" class="icon-btn" [attr.aria-label]="revealed()[msg.id] ? 'Hide OTP' : 'Reveal OTP'" (click)="toggleReveal(msg.id)">
                    @if (revealed()[msg.id]) {
                      <svg lucideEyeOff [size]="17"></svg>
                    } @else {
                      <svg lucideEye [size]="17"></svg>
                    }
                  </button>
                  <button type="button" class="btn-primary copy-sm" (click)="copy(msg.otpCode!)">
                    <svg lucideCopy [size]="15"></svg>
                    Copy
                  </button>
                </div>
              </div>
              <p class="muted-note msg-snip">{{ msg.body }}</p>
            </app-card>
          }
        </div>
      }
    </div>
  `,
  styles: `
    .search-gap { margin-bottom: 12px; }
    .cleanup-card { display: block; margin-bottom: 14px; }
    .cleanup-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
    .ret-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 10px; }
    .ret-pill { padding: 5px 11px; border-radius: 9999px; border: 1px solid var(--border-strong); background: transparent; color: var(--text-secondary); font-size: 12px; font-weight: 600; cursor: pointer; }
    .ret-pill.active { background: var(--accent); border-color: var(--accent); color: #fff; }
    .clean-now-btn { margin-left: auto; display: inline-flex; align-items: center; gap: 5px; padding: 5px 11px; border-radius: 9999px; border: 1px solid var(--border-strong); background: transparent; color: var(--danger); font-size: 12px; font-weight: 600; cursor: pointer; }
    .clean-now-btn:disabled { opacity: 0.4; cursor: default; }
    .sheet-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 14px; }
    .title-sm { font-size: var(--text-sm); font-weight: 700; color: var(--text-primary); }
    .otp-list { gap: 10px; }
    .otp-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
    .sender-link { font-size: var(--text-sm); font-weight: 700; color: var(--text-primary); text-decoration: none; }
    .time-txt { font-size: var(--text-xs); color: var(--text-muted); }
    .status-pill { padding: 3px 9px; border-radius: var(--radius-pill); background: var(--success-soft); color: var(--success); font-size: 11px; font-weight: 700; }
    .status-pill.expired { background: var(--bg-surface-muted); color: var(--text-muted); }
    .code-row { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
    .otp-digits { font-family: var(--font-mono); font-size: var(--text-2xl); font-weight: 800; letter-spacing: 0.16em; color: var(--cat-otp); }
    .code-btns { display: flex; align-items: center; gap: 8px; }
    .copy-sm { min-height: 40px; padding: 0 14px; font-size: var(--text-xs); }
    .msg-snip { margin: 10px 0 0; }
  `,
})
export class OtpPageComponent implements OnInit {
  readonly store = inject(SyntheticDataService);
  private readonly db = inject(DatabaseService);
  private readonly settingsRepo = inject(SettingsRepository);
  private readonly smsSync = inject(SmsSyncService);
  private readonly haptics = inject(HapticsService);
  private readonly toast = inject(ToastService);

  readonly retentionOptions = [1, 7, 30] as const;
  readonly query = signal('');
  readonly revealed = signal<Record<number, boolean>>({});
  readonly expiredCount = signal(0);
  readonly confirmEnableOpen = signal(false);

  readonly filteredOtps = computed(() => {
    const q = this.query().trim().toLowerCase();
    return this.store.otpMessages().filter((m) => {
      if (!q) return true;
      return `${m.address} ${m.otpCode ?? ''} ${m.body}`.toLowerCase().includes(q);
    });
  });

  ngOnInit(): void {
    void this.loadPrefsAndCount();
  }

  private async loadPrefsAndCount(): Promise<void> {
    if (this.db.status() === 'ready') {
      try {
        const enabled = await this.settingsRepo.getPreference<boolean>(PREF_OTP_ENABLED, false);
        const days = await this.settingsRepo.getPreference<number>(PREF_OTP_DAYS, 7);
        this.store.otpAutoCleanupEnabled.set(enabled);
        this.store.otpRetentionDays.set(days);
        this.expiredCount.set(await this.smsSync.countExpiredOtps(days));
        return;
      } catch {
        // fallback below
      }
    }
    const cutoff = Date.now() - this.store.otpRetentionDays() * 86_400_000;
    this.expiredCount.set(this.store.otpMessages().filter((m) => m.timestampMs < cutoff).length);
  }

  async onToggleCleanup(): Promise<void> {
    if (this.store.otpAutoCleanupEnabled()) {
      this.store.otpAutoCleanupEnabled.set(false);
      if (this.db.status() === 'ready') {
        await this.settingsRepo.setPreference(PREF_OTP_ENABLED, false);
      }
      this.toast.show('OTP auto-cleanup turned off', 'info');
    } else {
      this.confirmEnableOpen.set(true);
    }
  }

  async confirmEnable(): Promise<void> {
    this.confirmEnableOpen.set(false);
    this.store.otpAutoCleanupEnabled.set(true);
    if (this.db.status() === 'ready') {
      await this.settingsRepo.setPreference(PREF_OTP_ENABLED, true);
      await this.settingsRepo.setPreference(PREF_OTP_DAYS, this.store.otpRetentionDays());
    }
    this.toast.show('OTP auto-cleanup enabled', 'success');
  }

  async setRetentionDays(days: number): Promise<void> {
    this.store.otpRetentionDays.set(days);
    if (this.db.status() === 'ready') {
      await this.settingsRepo.setPreference(PREF_OTP_DAYS, days);
      this.expiredCount.set(await this.smsSync.countExpiredOtps(days));
    } else {
      const cutoff = Date.now() - days * 86_400_000;
      this.expiredCount.set(this.store.otpMessages().filter((m) => m.timestampMs < cutoff).length);
    }
  }

  async cleanNow(): Promise<void> {
    const days = this.store.otpRetentionDays();
    if (this.db.status() === 'ready') {
      const moved = await this.smsSync.cleanupExpiredOtps(days);
      this.expiredCount.set(0);
      this.toast.show(
        moved > 0 ? `Moved ${moved} old OTP(s) to Trash` : 'No old OTPs to clean',
        'success'
      );
      return;
    }
    this.toast.show('OTP cleanup runs on the Android device', 'info');
  }

  relative(ts: number): string {
    return formatRelativeTime(ts);
  }

  toggleReveal(id: number): void {
    this.revealed.update((map) => ({ ...map, [id]: !map[id] }));
  }

  async copy(code: string): Promise<void> {
    try {
      await Clipboard.write({ string: code });
    } catch {
      navigator.clipboard?.writeText(code).catch(() => undefined);
    }
    await this.haptics.light();
    this.toast.show('OTP copied', 'success');
  }
}
