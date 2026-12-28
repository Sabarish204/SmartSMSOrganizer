import { Component, input } from '@angular/core';

@Component({
  selector: 'app-card',
  standalone: true,
  template: `
    <div class="card" [class.elevated]="elevated()" [class.padded]="padded()">
      <ng-content />
    </div>
  `,
  styles: `
    .card {
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      border-radius: var(--radius-lg);
      box-shadow: var(--shadow-card);
      transition: transform var(--duration-fast) var(--ease-standard),
        border-color var(--duration-fast) var(--ease-standard);
    }
    .card.elevated {
      background: var(--bg-surface-elevated);
      box-shadow: var(--shadow-elevated);
    }
    .card.padded {
      padding: var(--space-4);
    }
  `,
})
export class AppCardComponent {
  readonly elevated = input(false);
  readonly padded = input(true);
}
