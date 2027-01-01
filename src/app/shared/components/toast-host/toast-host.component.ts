import { Component, inject } from '@angular/core';
import { ToastService } from '../../../core/services/toast.service';

@Component({
  selector: 'app-toast-host',
  standalone: true,
  template: `
    @if (toast.current(); as msg) {
      <div class="toast" [class]="'toast ' + msg.tone" role="status" aria-live="polite">
        <span class="toast-text">{{ msg.text }}</span>
        @if (msg.actionLabel && msg.onAction) {
          <button
            type="button"
            class="toast-action"
            (click)="runAction(msg.onAction)"
          >
            {{ msg.actionLabel }}
          </button>
        }
      </div>
    }
  `,
  styles: `
    .toast {
      position: fixed;
      left: 50%;
      bottom: calc(var(--bottom-nav-height) + var(--safe-bottom) + 16px);
      transform: translateX(-50%);
      z-index: 90;
      display: inline-flex;
      align-items: center;
      gap: 12px;
      max-width: calc(100vw - 32px);
      padding: 10px 16px;
      border-radius: var(--radius-pill);
      background: var(--text-primary);
      color: var(--bg-app);
      font-size: var(--text-sm);
      font-weight: 600;
      box-shadow: var(--shadow-elevated);
      text-align: center;
    }
    .toast-text { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .toast-action {
      border: none;
      background: rgba(116, 133, 199, 0.25);
      color: inherit;
      padding: 4px 10px;
      border-radius: 9999px;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      flex-shrink: 0;
    }
    .toast.success {
      background: var(--success);
      color: #ffffff;
    }
    .toast.warning {
      background: var(--warning);
      color: #ffffff;
    }
  `,
})
export class ToastHostComponent {
  readonly toast = inject(ToastService);

  runAction(cb: () => void): void {
    this.toast.dismiss();
    cb();
  }
}
