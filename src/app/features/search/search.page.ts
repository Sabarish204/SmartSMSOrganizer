import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { LucideClock, LucideSearch, LucideStar } from '@lucide/angular';
import { SyntheticDataService } from '../../core/services/synthetic-data.service';
import { CategoryBadgeComponent } from '../../shared/components/category-badge/category-badge.component';
import { EmptyStateComponent } from '../../shared/components/empty-state/empty-state.component';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { SectionHeaderComponent } from '../../shared/components/section-header/section-header.component';
import { formatInrMinor, formatRelativeTime } from '../../shared/utils/formatters';

@Component({
  selector: 'app-search-page',
  standalone: true,
  imports: [
    FormsModule,
    RouterLink,
    LucideSearch,
    LucideClock,
    LucideStar,
    PageHeaderComponent,
    SectionHeaderComponent,
    CategoryBadgeComponent,
    EmptyStateComponent,
  ],
  template: `
    <div class="page-shell">
      <app-page-header title="Search" subtitle="Messages, OTPs, amounts & merchants" backLink="/home" />

      <div class="search-input-wrap search-gap">
        <svg lucideSearch [size]="18"></svg>
        <input
          type="search"
          placeholder="Search content, sender, bank, amount, OTP..."
          [ngModel]="query()"
          (ngModelChange)="query.set($event)"
          (keydown.enter)="commitSearch()"
        />
      </div>

      <div class="chip-row">
        <button type="button" class="chip" [class.active]="starredOnly()" (click)="starredOnly.set(!starredOnly())">
          <svg lucideStar [size]="13"></svg>
          Starred only
        </button>
        <button type="button" class="chip" [class.active]="scope() === 'all'" (click)="scope.set('all')">All</button>
        <button type="button" class="chip" [class.active]="scope() === 'messages'" (click)="scope.set('messages')">Messages</button>
        <button type="button" class="chip" [class.active]="scope() === 'transactions'" (click)="scope.set('transactions')">Transactions</button>
      </div>

      @if (!query().trim() && !starredOnly()) {
        <app-section-header
          title="Recent Searches"
          [actionLabel]="store.searchHistory().length ? 'Clear' : undefined"
          (action)="store.clearSearchHistory()"
        />
        <div class="chip-row wrap">
          @for (item of store.searchHistory(); track item) {
            <button type="button" class="chip" (click)="query.set(item)">
              <svg lucideClock [size]="13"></svg>
              {{ item }}
            </button>
          } @empty {
            <p class="muted-note">No recent searches yet.</p>
          }
        </div>
      } @else {
        @if (scope() !== 'transactions' && matchedMessages().length > 0) {
          <app-section-header [title]="'Messages (' + matchedMessages().length + ')'" />
          <div class="list-stack">
            @for (msg of matchedMessages(); track msg.id) {
              <a class="hit-card" [routerLink]="['/conversations', msg.conversationId]">
                <div class="hit-top">
                  <strong>{{ msg.address }}</strong>
                  <span class="hit-time">{{ relative(msg.timestampMs) }}</span>
                </div>
                <p class="hit-body">{{ msg.body }}</p>
                <app-category-badge [category]="msg.categoryId" />
              </a>
            }
          </div>
        }

        @if (scope() !== 'messages' && matchedTransactions().length > 0) {
          <app-section-header [title]="'Transactions (' + matchedTransactions().length + ')'" />
          <div class="list-stack">
            @for (tx of matchedTransactions(); track tx.id) {
              <a class="hit-card" [routerLink]="['/transactions', tx.id]">
                <div class="hit-top">
                  <strong>{{ tx.merchant }}</strong>
                  <strong>{{ inr(tx.amountMinor) }}</strong>
                </div>
                <span class="muted-note">{{ tx.bankName }} · {{ tx.categoryTag }}</span>
              </a>
            }
          </div>
        }

        @if (matchedMessages().length === 0 && matchedTransactions().length === 0) {
          <app-empty-state title="No results found" description="Try another keyword, sender ID, or amount.">
            <svg icon lucideSearch [size]="28"></svg>
          </app-empty-state>
        }
      }
    </div>
  `,
  styles: `
    .search-gap { margin-bottom: 10px; }
    .chip-row.wrap { flex-wrap: wrap; }
    .hit-card {
      display: block; padding: 13px 14px; border-radius: var(--radius-lg);
      background: var(--bg-surface); border: 1px solid var(--border-subtle);
      text-decoration: none; color: inherit;
    }
    .hit-top { display: flex; justify-content: space-between; align-items: center; font-size: var(--text-sm); color: var(--text-primary); }
    .hit-time { font-size: 11px; color: var(--text-muted); }
    .hit-body { margin: 5px 0 8px; font-size: var(--text-xs); color: var(--text-secondary); line-height: 1.4; }
  `,
})
export class SearchPageComponent {
  readonly store = inject(SyntheticDataService);
  readonly query = signal('');
  readonly starredOnly = signal(false);
  readonly scope = signal<'all' | 'messages' | 'transactions'>('all');

  readonly matchedMessages = computed(() => {
    const q = this.query().trim().toLowerCase();
    const starred = this.starredOnly();
    return this.store.messages().filter((m) => {
      if (starred && !m.isStarred) return false;
      if (!q) return starred;
      return `${m.address} ${m.body} ${m.otpCode ?? ''} ${m.categoryId}`.toLowerCase().includes(q);
    });
  });

  readonly matchedTransactions = computed(() => {
    const q = this.query().trim().toLowerCase();
    if (!q || this.starredOnly()) return [];
    return this.store.transactions().filter((t) =>
      `${t.merchant} ${t.bankName} ${t.categoryTag} ${t.referenceNo ?? ''} ${(t.amountMinor / 100).toFixed(2)}`
        .toLowerCase()
        .includes(q)
    );
  });

  commitSearch(): void {
    this.store.addSearchHistory(this.query());
  }

  relative(ts: number): string {
    return formatRelativeTime(ts);
  }
  inr(minor: number): string {
    return formatInrMinor(minor);
  }
}
