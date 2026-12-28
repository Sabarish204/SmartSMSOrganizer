import { Component, inject } from '@angular/core';
import { LucideLock } from '@lucide/angular';
import { AppLockService } from '../../../core/security/app-lock.service';

@Component({
  selector: 'app-lock-overlay',
  standalone: true,
  imports: [LucideLock],
  template: `
    @if (appLock.isLocked()) {
      <div class="lock-overlay" role="dialog" aria-modal="true" aria-label="App locked">
        <div class="lock-card">
          <div class="lock-icon" aria-hidden="true">
            <svg lucideLock [size]="28"></svg>
          </div>
          <h1>SmartSMS Locked</h1>
          <p>Use your biometric sensor to access your messages.</p>
          @if (appLock.authError(); as err) {
            <p class="err" role="alert">{{ err }}</p>
          }
          <button type="button" class="btn-primary" (click)="appLock.unlock()">
            Unlock with Biometrics
          </button>
        </div>
      </div>
    }
  `,
  styles: `
    .lock-overlay {
      position: fixed;
      inset: 0;
      z-index: 120;
      background: var(--bg-app);
      display: grid;
      place-items: center;
      padding: var(--space-6);
    }
    .lock-card {
      width: 100%;
      max-width: 340px;
      padding: var(--space-6);
      border-radius: var(--radius-xl);
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      box-shadow: var(--shadow-elevated);
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;
    }
    .lock-icon {
      width: 60px;
      height: 60px;
      border-radius: 18px;
      display: grid;
      place-items: center;
      background: var(--accent-soft);
      color: var(--accent);
    }
    h1 { margin: 4px 0 0; font-size: var(--text-xl); font-weight: 800; }
    p { margin: 0; font-size: var(--text-sm); color: var(--text-secondary); }
    .err { color: var(--danger); font-weight: 600; font-size: var(--text-xs); }
    .btn-primary { margin-top: 8px; width: 100%; }
  `,
})
export class AppLockOverlayComponent {
  readonly appLock = inject(AppLockService);
}
