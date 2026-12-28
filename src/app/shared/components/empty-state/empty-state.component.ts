import { Component, input, output } from '@angular/core';

@Component({
  selector: 'app-empty-state',
  standalone: true,
  template: `
    <div class="empty-state" role="status">
      <div class="icon-wrap" aria-hidden="true">
        <ng-content select="[icon]" />
      </div>
      <h3 class="title">{{ title() }}</h3>
      <p class="description">{{ description() }}</p>
      @if (actionLabel()) {
        <button type="button" class="action-btn" (click)="action.emit()">
          {{ actionLabel() }}
        </button>
      }
    </div>
  `,
  styles: `
    .empty-state {
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      padding: var(--space-8) var(--space-4);
      gap: var(--space-2);
    }
    .icon-wrap {
      width: 56px;
      height: 56px;
      border-radius: var(--radius-lg);
      display: grid;
      place-items: center;
      background: var(--accent-soft);
      color: var(--accent);
      margin-bottom: var(--space-2);
    }
    .title {
      margin: 0;
      font-size: var(--text-lg);
      font-weight: 600;
      color: var(--text-primary);
    }
    .description {
      margin: 0;
      max-width: 280px;
      font-size: var(--text-sm);
      color: var(--text-secondary);
      line-height: 1.5;
    }
    .action-btn {
      margin-top: var(--space-3);
      min-height: var(--touch-target-min);
      padding: 0 var(--space-5);
      border: none;
      border-radius: var(--radius-pill);
      background: var(--accent);
      color: var(--accent-contrast);
      font-size: var(--text-sm);
      font-weight: 600;
      cursor: pointer;
    }
  `,
})
export class EmptyStateComponent {
  readonly title = input.required<string>();
  readonly description = input.required<string>();
  readonly actionLabel = input<string>();
  readonly action = output<void>();
}
