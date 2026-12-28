import { Component, computed, input } from '@angular/core';

@Component({
  selector: 'app-skeleton-list',
  standalone: true,
  template: `
    <div class="skeleton-stack" aria-busy="true" aria-label="Loading content">
      @for (item of items(); track item) {
        <div class="skeleton-row">
          <div class="skeleton-avatar shimmer"></div>
          <div class="skeleton-lines">
            <div class="skeleton-line short shimmer"></div>
            <div class="skeleton-line full shimmer"></div>
          </div>
        </div>
      }
    </div>
  `,
  styles: `
    .skeleton-stack {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
    }
    .skeleton-row {
      display: flex;
      align-items: center;
      gap: var(--space-3);
      padding: var(--space-3);
      border-radius: var(--radius-md);
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
    }
    .skeleton-avatar {
      width: 44px;
      height: 44px;
      border-radius: 50%;
      flex-shrink: 0;
    }
    .skeleton-lines {
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .skeleton-line {
      height: 12px;
      border-radius: var(--radius-pill);
    }
    .skeleton-line.short {
      width: 42%;
    }
    .skeleton-line.full {
      width: 88%;
    }
    .shimmer {
      background: linear-gradient(
        90deg,
        var(--skeleton-base) 25%,
        var(--skeleton-shine) 50%,
        var(--skeleton-base) 75%
      );
      background-size: 200% 100%;
      animation: skeleton-shimmer 1.4s ease-in-out infinite;
    }
  `,
})
export class SkeletonListComponent {
  readonly count = input(4);
  readonly items = computed(() => Array.from({ length: this.count() }, (_, i) => i));
}
