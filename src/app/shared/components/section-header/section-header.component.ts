import { Component, input, output } from '@angular/core';

@Component({
  selector: 'app-section-header',
  standalone: true,
  template: `
    <div class="section-header">
      <h2 class="title">{{ title() }}</h2>
      @if (actionLabel()) {
        <button type="button" class="action-link" (click)="action.emit()">
          {{ actionLabel() }}
        </button>
      }
    </div>
  `,
  styles: `
    .section-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin: var(--space-5) 0 var(--space-3);
    }
    .title {
      margin: 0;
      font-size: var(--text-md);
      font-weight: 700;
      letter-spacing: -0.01em;
      color: var(--text-primary);
    }
    .action-link {
      border: none;
      background: transparent;
      color: var(--accent);
      font-size: var(--text-sm);
      font-weight: 600;
      padding: var(--space-1) var(--space-2);
      cursor: pointer;
    }
  `,
})
export class SectionHeaderComponent {
  readonly title = input.required<string>();
  readonly actionLabel = input<string>();
  readonly action = output<void>();
}
