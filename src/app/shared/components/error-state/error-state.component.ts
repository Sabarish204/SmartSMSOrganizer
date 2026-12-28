import { Component, input, output } from '@angular/core';

@Component({
  selector: 'app-error-state',
  standalone: true,
  template: `
    <div class="error-state" role="alert">
      <h3 class="title">{{ title() }}</h3>
      <p class="message">{{ message() }}</p>
      <button type="button" class="retry-btn" (click)="retry.emit()">
        {{ retryLabel() }}
      </button>
    </div>
  `,
  styles: `
    .error-state {
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      padding: var(--space-6) var(--space-4);
      border-radius: var(--radius-lg);
      background: var(--danger-soft);
      border: 1px solid color-mix(in srgb, var(--danger) 30%, transparent);
      gap: var(--space-2);
    }
    .title {
      margin: 0;
      font-size: var(--text-md);
      font-weight: 600;
      color: var(--danger);
    }
    .message {
      margin: 0;
      font-size: var(--text-sm);
      color: var(--text-secondary);
      max-width: 300px;
    }
    .retry-btn {
      margin-top: var(--space-2);
      min-height: 44px;
      padding: 0 var(--space-4);
      border: 1px solid var(--danger);
      border-radius: var(--radius-pill);
      background: transparent;
      color: var(--danger);
      font-size: var(--text-sm);
      font-weight: 600;
      cursor: pointer;
    }
  `,
})
export class ErrorStateComponent {
  readonly title = input('Something went wrong');
  readonly message = input('Please try again.');
  readonly retryLabel = input('Try again');
  readonly retry = output<void>();
}
