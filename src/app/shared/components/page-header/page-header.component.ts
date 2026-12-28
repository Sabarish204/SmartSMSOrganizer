import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LucideArrowLeft } from '@lucide/angular';

@Component({
  selector: 'app-page-header',
  standalone: true,
  imports: [RouterLink, LucideArrowLeft],
  template: `
    <header class="page-header">
      <div class="left">
        @if (backLink()) {
          <a class="back-btn" [routerLink]="backLink()" aria-label="Go back">
            <svg lucideArrowLeft [size]="20"></svg>
          </a>
        }
        <div class="titles">
          <h1 class="title">{{ title() }}</h1>
          @if (subtitle()) {
            <p class="subtitle">{{ subtitle() }}</p>
          }
        </div>
      </div>
      <div class="right">
        <ng-content select="[actions]" />
      </div>
    </header>
  `,
  styles: `
    .page-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-3);
      margin-bottom: var(--space-4);
    }
    .left {
      display: flex;
      align-items: center;
      gap: var(--space-3);
      min-width: 0;
    }
    .back-btn {
      display: grid;
      place-items: center;
      width: 40px;
      height: 40px;
      border-radius: var(--radius-pill);
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      color: var(--text-primary);
      text-decoration: none;
      flex-shrink: 0;
    }
    .titles {
      min-width: 0;
    }
    .title {
      margin: 0;
      font-size: var(--text-2xl);
      font-weight: 700;
      letter-spacing: -0.025em;
      color: var(--text-primary);
      line-height: 1.2;
    }
    .subtitle {
      margin: 2px 0 0;
      font-size: var(--text-sm);
      color: var(--text-secondary);
    }
    .right {
      display: flex;
      align-items: center;
      gap: var(--space-2);
    }
  `,
})
export class PageHeaderComponent {
  readonly title = input.required<string>();
  readonly subtitle = input<string>();
  readonly backLink = input<string>();
}
