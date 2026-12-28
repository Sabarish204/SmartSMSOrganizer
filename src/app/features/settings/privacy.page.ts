import { Component, inject } from '@angular/core';
import { LucideEyeOff, LucideLock, LucideShieldCheck } from '@lucide/angular';
import { AppLockService, AutoLockDelaySec } from '../../core/security/app-lock.service';
import { SyntheticDataService } from '../../core/services/synthetic-data.service';
import { ToastService } from '../../core/services/toast.service';
import { AppCardComponent } from '../../shared/components/app-card/app-card.component';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { SectionHeaderComponent } from '../../shared/components/section-header/section-header.component';

@Component({
  selector: 'app-privacy-page',
  standalone: true,
  imports: [LucideShieldCheck, LucideLock, LucideEyeOff, PageHeaderComponent, SectionHeaderComponent, AppCardComponent],
  template: `
    <div class="page-shell">
      <app-page-header title="Privacy & Security" subtitle="Zero cloud AI · zero SMS analytics" backLink="/settings" />

      <app-card>
        <div class="opt-row">
          <div class="opt-left">
            <svg lucideLock [size]="18"></svg>
            <div>
              <strong>Biometric App Lock</strong>
              <div class="muted-note">In-display fingerprint unlock via BiometricPrompt</div>
            </div>
          </div>
          <button
            type="button"
            class="toggle-btn"
            [class.on]="appLock.isEnabled()"
            aria-label="Toggle biometric lock"
            (click)="toggleLock()"
          ></button>
        </div>

        <div class="opt-row">
          <div class="opt-left">
            <svg lucideEyeOff [size]="18"></svg>
            <div>
              <strong>Mask Lock-Screen Previews</strong>
              <div class="muted-note">Hide OTP &amp; message text in notifications</div>
            </div>
          </div>
          <button
            type="button"
            class="toggle-btn"
            [class.on]="store.hideSensitivePreviews()"
            aria-label="Toggle mask previews"
            (click)="store.hideSensitivePreviews.set(!store.hideSensitivePreviews())"
          ></button>
        </div>

        <div class="opt-row">
          <div class="opt-left">
            <svg lucideShieldCheck [size]="18"></svg>
            <div>
              <strong>Block Screenshots (FLAG_SECURE)</strong>
              <div class="muted-note">Hide app preview in Recents &amp; block capture</div>
            </div>
          </div>
          <button
            type="button"
            class="toggle-btn"
            [class.on]="appLock.flagSecureEnabled()"
            aria-label="Toggle screenshot blocking"
            (click)="toggleFlagSecure()"
          ></button>
        </div>
      </app-card>

      @if (appLock.isEnabled()) {
        <app-section-header title="Auto-Lock Delay" />
        <app-card>
          <div class="chip-row">
            @for (d of delays; track d.sec) {
              <button
                type="button"
                class="chip"
                [class.active]="appLock.autoLockDelaySec() === d.sec"
                (click)="appLock.setAutoLockDelay(d.sec)"
              >
                {{ d.label }}
              </button>
            }
          </div>
        </app-card>
      }

      <app-section-header title="Local Data Controls" />
      <app-card>
        <button type="button" class="btn-danger-outline full" (click)="clearHistory()">
          Clear Search History
        </button>
      </app-card>
    </div>
  `,
  styles: `
    .opt-row { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 12px 0; border-bottom: 1px solid var(--border-subtle); }
    .opt-row:first-child { padding-top: 0; }
    .opt-row:last-child { border-bottom: none; padding-bottom: 0; }
    .opt-left { display: flex; align-items: center; gap: 12px; color: var(--text-secondary); font-size: var(--text-sm); }
    .opt-left strong { color: var(--text-primary); }
    .full { width: 100%; }
  `,
})
export class PrivacyPageComponent {
  readonly appLock = inject(AppLockService);
  readonly store = inject(SyntheticDataService);
  private readonly toast = inject(ToastService);

  readonly delays: readonly { sec: AutoLockDelaySec; label: string }[] = [
    { sec: 0, label: 'Immediate' },
    { sec: 60, label: '1 min' },
    { sec: 300, label: '5 min' },
    { sec: 900, label: '15 min' },
  ];

  async toggleLock(): Promise<void> {
    const next = !this.appLock.isEnabled();
    const ok = await this.appLock.setEnabled(next);
    if (!ok && this.appLock.authError()) {
      this.toast.show(this.appLock.authError()!, 'warning');
    } else {
      this.toast.show(next ? 'Biometric lock enabled' : 'Biometric lock disabled', 'success');
    }
  }

  async toggleFlagSecure(): Promise<void> {
    const next = !this.appLock.flagSecureEnabled();
    await this.appLock.setFlagSecure(next);
    this.toast.show(next ? 'Screenshot protection enabled' : 'Screenshot protection disabled', 'success');
  }

  clearHistory(): void {
    this.store.clearSearchHistory();
    this.toast.show('Search history cleared', 'success');
  }
}
