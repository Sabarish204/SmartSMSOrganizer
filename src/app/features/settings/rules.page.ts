import { Component, inject } from '@angular/core';
import { SyntheticDataService } from '../../core/services/synthetic-data.service';
import { AppCardComponent } from '../../shared/components/app-card/app-card.component';
import { CategoryBadgeComponent } from '../../shared/components/category-badge/category-badge.component';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';

@Component({
  selector: 'app-rules-page',
  standalone: true,
  imports: [PageHeaderComponent, AppCardComponent, CategoryBadgeComponent],
  template: `
    <div class="page-shell">
      <app-page-header title="Classification Rules" subtitle="Offline custom rules run first" backLink="/settings" />
      <div class="list-stack">
        @for (rule of store.rules(); track rule.id) {
          <app-card>
            <div class="rule-row">
              <div class="rule-main">
                <strong>{{ rule.name }}</strong>
                <div class="muted-note">{{ rule.matchField }} · {{ rule.matchType }}: <code>{{ rule.pattern }}</code></div>
                <div class="rule-meta">
                  <app-category-badge [category]="rule.targetCategoryId" />
                  <span class="muted-note">{{ rule.hitCount }} hits</span>
                </div>
              </div>
              <button
                type="button"
                class="toggle-btn"
                [class.on]="rule.isEnabled"
                [attr.aria-label]="'Toggle rule ' + rule.name"
                (click)="store.toggleRule(rule.id)"
              ></button>
            </div>
          </app-card>
        }
      </div>
    </div>
  `,
  styles: `
    .rule-row { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
    .rule-main { flex: 1; min-width: 0; font-size: var(--text-sm); }
    .rule-meta { display: flex; align-items: center; gap: 8px; margin-top: 8px; }
    code { font-family: var(--font-mono); font-size: 11px; }
  `,
})
export class RulesPageComponent {
  readonly store = inject(SyntheticDataService);
}
