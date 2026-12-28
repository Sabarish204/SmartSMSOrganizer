import { Component, inject } from '@angular/core';
import { ToastService } from '../../../core/services/toast.service';

@Component({
  selector: 'app-toast-host',
  standalone: true,
  template: `
    @if (toast.current(); as msg) {
      <div class="toast" [class]="'toast ' + msg.tone" role="status" aria-live="polite">
        {{ msg.text }}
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
      max-width: calc(100vw - 32px);
      padding: 10px 18px;
      border-radius: var(--radius-pill);
      background: var(--text-primary);
      color: var(--bg-app);
      font-size: var(--text-sm);
      font-weight: 600;
      box-shadow: var(--shadow-elevated);
      text-align: center;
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
}
