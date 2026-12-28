import { Component, computed, input } from '@angular/core';
import { CategoryId, getCategoryMeta } from '../../../core/models/category.model';

@Component({
  selector: 'app-category-badge',
  standalone: true,
  template: `
    <span
      class="badge"
      [style.--badge-color]="'var(' + meta().colorVar + ')'"
      [attr.aria-label]="'Category: ' + meta().label"
    >
      <span class="dot" aria-hidden="true"></span>
      <span>{{ meta().label }}</span>
    </span>
  `,
  styles: `
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 10px;
      border-radius: var(--radius-pill);
      font-size: var(--text-xs);
      font-weight: 600;
      letter-spacing: 0.01em;
      color: var(--badge-color);
      background: color-mix(in srgb, var(--badge-color) 14%, transparent);
      white-space: nowrap;
    }
    .dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--badge-color);
    }
  `,
})
export class CategoryBadgeComponent {
  readonly category = input.required<CategoryId>();
  readonly meta = computed(() => getCategoryMeta(this.category()));
}
