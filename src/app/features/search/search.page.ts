import { Component, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { LucideArrowLeft, LucideClock, LucideSearch, LucideStar } from '@lucide/angular';
import { SyntheticDataService } from '../../core/services/synthetic-data.service';
import { SmsMessageDao } from '../../data-access/dao/sms-message.dao';
import { DatabaseService } from '../../data-access/database/database.service';
import { SmsMessageRow } from '../../data-access/models/db-entities';
import { formatInrMinor, formatRelativeTime } from '../../shared/utils/formatters';

interface SearchHit {
  id: number;
  conversationId: number;
  title: string;
  body: string;
  timestampMs: number;
  isStarred?: boolean;
}

@Component({
  selector: 'app-search-page',
  standalone: true,
  imports: [FormsModule, RouterLink, LucideArrowLeft, LucideSearch, LucideClock, LucideStar],
  template: `
    <div class="search-shell">
      <header class="search-bar">
        <a class="back-btn" routerLink="/messages" aria-label="Back to messages">
          <svg lucideArrowLeft [size]="22"></svg>
        </a>
        <div class="search-field">
          <svg lucideSearch [size]="18" class="s-ic"></svg>
          <input
            type="search"
            placeholder="Search messages, OTPs, amounts..."
            [ngModel]="query()"
            (ngModelChange)="query.set($event)"
            (keydown.enter)="commitSearch()"
          />
        </div>
      </header>

      <div class="pill-row">
        <button type="button" class="pill-tab" [class.active]="starredOnly()" (click)="starredOnly.set(!starredOnly())">
          <svg lucideStar [size]="13"></svg>
          Starred
        </button>
        <button type="button" class="pill-tab" [class.active]="scope() === 'all'" (click)="scope.set('all')">All</button>
        <button type="button" class="pill-tab" [class.active]="scope() === 'messages'" (click)="scope.set('messages')">Messages</button>
        <button type="button" class="pill-tab" [class.active]="scope() === 'transactions'" (click)="scope.set('transactions')">Transactions</button>
      </div>

      @if (!query().trim() && !starredOnly()) {
        <div class="recent-wrap">
          <div class="sec-row">
            <span>Recent searches</span>
            @if (store.searchHistory().length > 0) {
              <button type="button" class="link-btn" (click)="store.clearSearchHistory()">Clear</button>
            }
          </div>
          <div class="chip-wrap">
            @for (item of store.searchHistory(); track item) {
              <button type="button" class="pill-tab" (click)="query.set(item)">
                <svg lucideClock [size]="13"></svg>
                {{ item }}
              </button>
            }
          </div>
        </div>
      } @else {
        @if (scope() !== 'transactions' && matchedMessages().length > 0) {
          <div class="sec-row">Messages ({{ matchedMessages().length }})</div>
          <div class="flat-list">
            @for (hit of matchedMessages(); track hit.id) {
              <a class="hit-row" [routerLink]="['/conversations', hit.conversationId]">
                <div class="hit-top">
                  <span class="hit-title">{{ hit.title }}</span>
                  <span class="hit-time">{{ relative(hit.timestampMs) }}</span>
                </div>
                <p class="hit-body">{{ hit.body }}</p>
              </a>
            }
          </div>
        }

        @if (scope() !== 'messages' && matchedTransactions().length > 0) {
          <div class="sec-row">Transactions ({{ matchedTransactions().length }})</div>
          <div class="flat-list">
            @for (tx of matchedTransactions(); track tx.id) {
              <a class="hit-row" [routerLink]="['/transactions', tx.id]">
                <div class="hit-top">
                  <span class="hit-title">{{ tx.merchant }}</span>
                  <span class="hit-amt">{{ inr(tx.amountMinor) }}</span>
                </div>
                <p class="hit-body">{{ tx.bankName }} · {{ tx.categoryTag }}</p>
              </a>
            }
          </div>
        }

        @if (matchedMessages().length === 0 && matchedTransactions().length === 0) {
          <p class="empty-note">No matches found (case-insensitive search across all synced messages).</p>
        }
      }
    </div>
  `,
  styles: `
    .search-shell {
      min-height: 100%; max-width: 720px; margin: 0 auto;
      padding-bottom: calc(var(--bottom-nav-height) + var(--safe-bottom) + 20px);
      background: var(--bg-app); color: var(--text-primary);
    }
    .search-bar {
      position: sticky; top: 0; z-index: 10;
      display: flex; align-items: center; gap: 8px;
      padding: calc(var(--safe-top) + 10px) 14px 12px;
      background: var(--bg-header-slate); border-bottom: 1px solid var(--divider);
    }
    .back-btn { width: 38px; height: 38px; border-radius: 50%; display: grid; place-items: center; color: var(--text-primary); text-decoration: none; flex-shrink: 0; }
    .search-field {
      flex: 1; display: flex; align-items: center; gap: 8px;
      min-height: 42px; padding: 0 14px; border-radius: 9999px;
      background: var(--bg-surface-muted);
    }
    .search-field input {
      flex: 1; min-width: 0; border: none; background: transparent;
      color: var(--text-primary); font-size: 15px; outline: none;
    }
    .s-ic { color: var(--text-muted); flex-shrink: 0; }
    .pill-row { display: flex; gap: 8px; padding: 12px 14px 6px; overflow-x: auto; scrollbar-width: none; }
    .pill-tab {
      display: inline-flex; align-items: center; gap: 6px;
      min-height: 34px; padding: 0 14px; border-radius: 9999px;
      border: 1px solid var(--border-strong); background: transparent;
      color: var(--text-primary); font-size: 13px; cursor: pointer; white-space: nowrap;
    }
    .pill-tab.active { background: var(--accent); border-color: var(--accent); color: #ffffff; font-weight: 600; }
    .recent-wrap { padding: 8px 16px; }
    .sec-row { display: flex; justify-content: space-between; align-items: center; padding: 12px 16px 6px; font-size: 13px; font-weight: 600; color: var(--text-muted); }
    .chip-wrap { display: flex; flex-wrap: wrap; gap: 8px; }
    .link-btn { border: none; background: transparent; color: var(--accent); font-size: 13px; cursor: pointer; }
    .flat-list { display: flex; flex-direction: column; }
    .hit-row {
      display: block; padding: 13px 16px; border-bottom: 1px solid var(--divider);
      text-decoration: none; color: inherit;
    }
    .hit-top { display: flex; justify-content: space-between; gap: 10px; font-size: 15px; }
    .hit-title { font-weight: 600; color: var(--text-primary); }
    .hit-time { font-size: 12px; color: var(--text-muted); flex-shrink: 0; }
    .hit-amt { font-weight: 600; color: var(--text-primary); }
    .hit-body { margin: 4px 0 0; font-size: 13px; color: var(--text-secondary); line-height: 1.4; }
    .empty-note { padding: 48px 24px; text-align: center; color: var(--text-secondary); font-size: 14px; }
  `,
})
export class SearchPageComponent {
  readonly store = inject(SyntheticDataService);
  private readonly db = inject(DatabaseService);
  private readonly smsDao = inject(SmsMessageDao);

  readonly query = signal('');
  readonly starredOnly = signal(false);
  readonly scope = signal<'all' | 'messages' | 'transactions'>('all');
  private readonly ftsRows = signal<SmsMessageRow[] | null>(null);

  constructor() {
    // Query SQLite FTS5 directly when ready so search spans the entire message archive.
    effect(() => {
      const q = this.query().trim();
      const starred = this.starredOnly();
      if (!q || starred || this.db.status() !== 'ready') {
        this.ftsRows.set(null);
        return;
      }
      let cancelled = false;
      void this.smsDao
        .search(q, 100, 0)
        .then((rows) => {
          if (!cancelled) this.ftsRows.set(rows);
        })
        .catch(() => {
          if (!cancelled) this.ftsRows.set(null);
        });
      return () => {
        cancelled = true;
      };
    });
  }

  private readonly convNameById = computed(() => {
    const map = new Map<number, string>();
    for (const c of this.store.conversations()) {
      map.set(c.id, c.displayName);
    }
    return map;
  });

  readonly matchedMessages = computed<SearchHit[]>(() => {
    const q = this.query().trim().toLowerCase();
    const starred = this.starredOnly();
    const names = this.convNameById();
    const fts = this.ftsRows();

    if (fts !== null && !starred && q) {
      return fts.map((r) => ({
        id: r.id,
        conversationId: r.conversation_id,
        title: names.get(r.conversation_id) || r.address,
        body: r.body,
        timestampMs: r.timestamp_ms,
      }));
    }

    return this.store
      .messages()
      .filter((m) => {
        if (starred && !m.isStarred) return false;
        if (!q) return starred;
        const name = names.get(m.conversationId) ?? '';
        return `${name} ${m.address} ${m.body} ${m.otpCode ?? ''} ${m.categoryId}`
          .toLowerCase()
          .includes(q);
      })
      .map((m) => ({
        id: m.id,
        conversationId: m.conversationId,
        title: names.get(m.conversationId) || m.address,
        body: m.body,
        timestampMs: m.timestampMs,
        isStarred: m.isStarred,
      }));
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
