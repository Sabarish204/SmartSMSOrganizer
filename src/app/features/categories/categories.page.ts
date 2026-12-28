import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  LucideBriefcase,
  LucideCircleQuestionMark,
  LucideDynamicIcon,
  LucideIcon,
  LucideInbox,
  LucideKeyRound,
  LucideLandmark,
  LucideMegaphone,
  LucidePlane,
  LucideReceipt,
  LucideShieldExclamationPoint,
  LucideTag,
  LucideUser,
  LucideWallet,
} from '@lucide/angular';
import { CategoryId, MESSAGE_CATEGORIES } from '../../core/models/category.model';
import { SyntheticDataService } from '../../core/services/synthetic-data.service';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';

const ICON_MAP: Record<CategoryId, LucideIcon> = {
  all: LucideInbox,
  personal: LucideUser,
  banking: LucideLandmark,
  transactions: LucideWallet,
  otp: LucideKeyRound,
  bills: LucideReceipt,
  promotions: LucideMegaphone,
  offers: LucideTag,
  travel: LucidePlane,
  business: LucideBriefcase,
  spam: LucideShieldExclamationPoint,
  unknown: LucideCircleQuestionMark,
};

@Component({
  selector: 'app-categories-page',
  standalone: true,
  imports: [RouterLink, LucideDynamicIcon, PageHeaderComponent],
  template: `
    <div class="page-shell">
      <app-page-header title="Categories" subtitle="Offline rule-based organization" />
      <div class="cat-grid">
        @for (cat of items(); track cat.id) {
          <a
            class="cat-card"
            [routerLink]="cat.route"
            [queryParams]="cat.queryParams"
            [style.--c]="'var(' + cat.colorVar + ')'"
          >
            <div class="cat-top">
              <span class="cat-icon" aria-hidden="true">
                <svg [lucideIcon]="cat.iconRef" [size]="20"></svg>
              </span>
              <strong class="cat-count">{{ cat.count }}</strong>
            </div>
            <div class="cat-name">{{ cat.label }}</div>
            <div class="cat-desc">{{ cat.description }}</div>
          </a>
        }
      </div>
    </div>
  `,
  styles: `
    .cat-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; }
    .cat-card {
      padding: 14px;
      border-radius: var(--radius-lg);
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      box-shadow: var(--shadow-card);
      text-decoration: none;
      color: inherit;
    }
    .cat-top { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
    .cat-icon {
      width: 40px; height: 40px; border-radius: 12px;
      display: grid; place-items: center;
      background: color-mix(in srgb, var(--c) 15%, transparent);
      color: var(--c);
    }
    .cat-count { font-size: var(--text-xl); font-weight: 800; color: var(--text-primary); }
    .cat-name { font-size: var(--text-sm); font-weight: 700; color: var(--text-primary); }
    .cat-desc { margin-top: 3px; font-size: 11px; color: var(--text-secondary); line-height: 1.35; }
  `,
})
export class CategoriesPageComponent {
  private readonly store = inject(SyntheticDataService);

  readonly items = computed(() => {
    const counts = this.store.categoryCounts();
    return MESSAGE_CATEGORIES.map((cat) => ({
      ...cat,
      iconRef: ICON_MAP[cat.id],
      count: counts[cat.id],
      route: cat.id === 'otp' ? '/otp' : cat.id === 'spam' ? '/spam' : '/inbox',
      queryParams: cat.id === 'otp' || cat.id === 'spam' || cat.id === 'all' ? null : { category: cat.id },
    }));
  });
}
