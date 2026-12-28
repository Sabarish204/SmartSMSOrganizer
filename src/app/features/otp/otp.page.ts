import { Component, computed, inject, signal } from '@angular/core';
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
} from '@lucide/angular';
import { HapticsService } from '../../core/services/haptics.service';
import { SyntheticDataService } from '../../core/services/synthetic-data.service';
import { ToastService } from '../../core/services/toast.service';
import { AppCardComponent } from '../../shared/components/app-card/app-card.component';
import { EmptyStateComponent } from '../../shared/components/empty-state/empty-state.component';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { formatRelativeTime } from '../../shared/utils/formatters';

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
    PageHeaderComponent,
    AppCardComponent,
    EmptyStateComponent,
  ],
  template: `
    <div class="page-shell">
      <app-page-header title="OTP Manager" subtitle="Extracted offline · never uploaded or logged" backLink="/home" />

      <div class="preview-banner">
        <svg lucideShieldCheck [size]="18"></svg>
        <span>OTPs stay 100% on-device. Auto-cleanup is <strong>OFF</strong> by default and only runs when you explicitly enable it.</span>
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
            <div class="muted-note">Delete expired OTPs after {{ store.otpRetentionDays() }} days</div>
          </div>
          <button
            type="button"
            class="toggle-btn"
            [class.on]="store.otpAutoCleanupEnabled()"
            aria-label="Toggle OTP auto cleanup"
            (click)="store.otpAutoCleanupEnabled.set(!store.otpAutoCleanupEnabled())"
          ></button>
        </div>
      </app-card>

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
export class OtpPageComponent {
  readonly store = inject(SyntheticDataService);
  private readonly toast = inject(ToastService);
  private readonly haptics = inject(HapticsService);

  readonly query = signal('');
  readonly revealed = signal<Record<number, boolean>>({ 201: true });

  readonly filteredOtps = computed(() => {
    const q = this.query().trim().toLowerCase();
    return this.store.otpMessages().filter((m) => {
      if (!q) return true;
      return `${m.address} ${m.otpCode ?? ''} ${m.body}`.toLowerCase().includes(q);
    });
  });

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
    this.toast.show('OTP copied to clipboard', 'success');
  }
}
