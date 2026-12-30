import { Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LucideArrowLeft, LucideClock, LucideSearch, LucideStar, LucideX } from '@lucide/angular';
import { SyntheticDataService } from '../../core/services/synthetic-data.service';
import { SearchHitRow, SmsMessageDao } from '../../data-access/dao/sms-message.dao';
import { DatabaseService } from '../../data-access/database/database.service';
import { formatInrMinor, formatRelativeTime } from '../../shared/utils/formatters';

interface SearchHit {
  id: number;
  conversationId: number;
  title: string;
  body: string;
  relativeTime: string;
}

interface TransactionHit {
  id: number;
  merchant: string;
  bankName: string;
  categoryTag: string;
  amountLabel: string;
}

const DEBOUNCE_MS = 180;
const MSG_PAGE_SIZE = 40;
const TX_PAGE_SIZE = 20;

function isTooShortQuery(q: string): boolean {
  return q.length === 1 && /^[a-z0-9]$/i.test(q);
}

@Component({
  selector: 'app-search-page',
  standalone: true,
  imports: [RouterLink, LucideArrowLeft, LucideSearch, LucideClock, LucideStar, LucideX],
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
            inputmode="search"
            enterkeyhint="search"
            autocomplete="off"
            spellcheck="false"
            placeholder="Search messages, contacts, OTPs..."
            [value]="inputQuery()"
            (input)="onInput($event)"
            (keydown.enter)="commitSearch()"
          />
          @if (inputQuery()) {
            <button type="button" class="clear-btn" aria-label="Clear search" (click)="clearQuery()">
              <svg lucideX [size]="16"></svg>
            </button>
          }
        </div>
      </header>

      <div class="pill-row">
        <button type="button" class="pill-tab" [class.active]="starredOnly()" (click)="toggleStarred()">
          <svg lucideStar [size]="13"></svg>
          Starred
        </button>
        <button type="button" class="pill-tab" [class.active]="scope() === 'all'" (click)="scope.set('all')">All</button>
        <button type="button" class="pill-tab" [class.active]="scope() === 'messages'" (click)="scope.set('messages')">Messages</button>
        <button type="button" class="pill-tab" [class.active]="scope() === 'transactions'" (click)="scope.set('transactions')">Transactions</button>
      </div>

      @if (!inputQuery().trim() && !starredOnly()) {
        <div class="recent-wrap">
          <div class="sec-row">
            <span>Recent searches</span>
            @if (store.searchHistory().length > 0) {
              <button type="button" class="link-btn" (click)="store.clearSearchHistory()">Clear</button>
            }
          </div>
          <div class="chip-wrap">
            @for (item of store.searchHistory(); track item) {
              <button type="button" class="pill-tab" (click)="applyQuickQuery(item)">
                <svg lucideClock [size]="13"></svg>
                {{ item }}
              </button>
            }
          </div>
        </div>
      } @else if (showShortHint()) {
        <p class="empty-note">Type at least 2 characters to search.</p>
      } @else {
        @if (isSearching() && displayedMessages().length === 0) {
          <p class="empty-note" role="status">Searching…</p>
        }

        @if (scope() !== 'transactions' && displayedMessages().length > 0) {
          <div class="sec-row">
            <span>Messages ({{ displayedMessages().length }}{{ hasMoreMessages() ? '+' : '' }})</span>
            @if (isSearching()) {
              <span class="searching-tag" role="status">Updating…</span>
            }
          </div>
          <div class="flat-list">
            @for (hit of displayedMessages(); track hit.id) {
              <a class="hit-row" [routerLink]="['/conversations', hit.conversationId]">
                <div class="hit-top">
                  <span class="hit-title">{{ hit.title }}</span>
                  <span class="hit-time">{{ hit.relativeTime }}</span>
                </div>
                <p class="hit-body">{{ hit.body }}</p>
              </a>
            }
          </div>
          @if (hasMoreMessages()) {
            <button
              type="button"
              class="more-btn"
              [disabled]="loadingMore()"
              (click)="loadMoreMessages()"
            >
              {{ loadingMore() ? 'Loading…' : 'Load more messages' }}
            </button>
          }
        }

        @if (scope() !== 'messages' && matchedTx().items.length > 0) {
          <div class="sec-row">
            Transactions ({{ matchedTx().items.length }}{{ matchedTx().hasMore ? '+' : '' }})
          </div>
          <div class="flat-list">
            @for (tx of matchedTx().items; track tx.id) {
              <a class="hit-row" [routerLink]="['/transactions', tx.id]">
                <div class="hit-top">
                  <span class="hit-title">{{ tx.merchant }}</span>
                  <span class="hit-amt">{{ tx.amountLabel }}</span>
                </div>
                <p class="hit-body">{{ tx.bankName }} · {{ tx.categoryTag }}</p>
              </a>
            }
          </div>
          @if (matchedTx().hasMore) {
            <button type="button" class="more-btn" (click)="loadMoreTx()">
              Load more transactions
            </button>
          }
        }

        @if (
          !isSearching() &&
          ((scope() === 'messages' && displayedMessages().length === 0) ||
            (scope() === 'transactions' && matchedTx().items.length === 0) ||
            (scope() === 'all' && displayedMessages().length === 0 && matchedTx().items.length === 0))
        ) {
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
      min-height: 42px; padding: 0 10px 0 14px; border-radius: 9999px;
      background: var(--bg-surface-muted);
    }
    .search-field input {
      flex: 1; min-width: 0; border: none; background: transparent;
      color: var(--text-primary); font-size: 15px; outline: none;
    }
    .clear-btn {
      width: 28px; height: 28px; border-radius: 50%; border: none;
      background: transparent; color: var(--text-muted); display: grid;
      place-items: center; cursor: pointer; flex-shrink: 0;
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
    .searching-tag { font-weight: 400; color: var(--accent); font-size: 12px; }
    .chip-wrap { display: flex; flex-wrap: wrap; gap: 8px; }
    .link-btn { border: none; background: transparent; color: var(--accent); font-size: 13px; cursor: pointer; }
    .flat-list { display: flex; flex-direction: column; }
    .hit-row {
      display: block; padding: 13px 16px; border-bottom: 1px solid var(--divider);
      text-decoration: none; color: inherit;
      content-visibility: auto; contain-intrinsic-size: 72px;
    }
    .hit-top { display: flex; justify-content: space-between; gap: 10px; font-size: 15px; }
    .hit-title { font-weight: 600; color: var(--text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .hit-time { font-size: 12px; color: var(--text-muted); flex-shrink: 0; }
    .hit-amt { font-weight: 600; color: var(--text-primary); flex-shrink: 0; }
    .hit-body {
      margin: 4px 0 0; font-size: 13px; color: var(--text-secondary); line-height: 1.4;
      display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
    }
    .more-btn {
      display: block; width: calc(100% - 32px); margin: 12px 16px 4px; padding: 10px;
      border-radius: 9999px; border: 1px solid var(--border-strong);
      background: transparent; color: var(--accent); font-size: 13px; font-weight: 600; cursor: pointer;
    }
    .more-btn:disabled { opacity: 0.6; }
    .empty-note { padding: 48px 24px; text-align: center; color: var(--text-secondary); font-size: 14px; }
  `,
})
export class SearchPageComponent {
  readonly store = inject(SyntheticDataService);
  private readonly db = inject(DatabaseService);
  private readonly smsDao = inject(SmsMessageDao);
  private readonly destroyRef = inject(DestroyRef);

  readonly inputQuery = signal('');
  readonly activeQuery = signal('');
  readonly starredOnly = signal(false);
  readonly scope = signal<'all' | 'messages' | 'transactions'>('all');

  readonly isSearching = signal(false);
  readonly loadingMore = signal(false);
  private readonly sqlHits = signal<SearchHit[]>([]);
  private readonly sqlHasMore = signal(false);
  private readonly fallbackLimit = signal(MSG_PAGE_SIZE);
  private readonly txLimit = signal(TX_PAGE_SIZE);

  private debounceHandle: ReturnType<typeof setTimeout> | null = null;
  private searchSeq = 0;

  private readonly convEntries = computed(() =>
    this.store.conversations().map((c) => ({
      id: c.id,
      displayName: c.displayName,
      lowerName: c.displayName.toLowerCase(),
    }))
  );

  private readonly convNameById = computed(() => {
    const map = new Map<number, string>();
    for (const c of this.convEntries()) {
      map.set(c.id, c.displayName);
    }
    return map;
  });

  readonly showShortHint = computed(() => {
    const q = this.inputQuery().trim();
    return q.length > 0 && isTooShortQuery(q) && !this.starredOnly();
  });

  private readonly webFallbackResult = computed<{ items: SearchHit[]; hasMore: boolean }>(() => {
    if (this.db.status() === 'ready') return { items: [], hasMore: false };
    const q = this.activeQuery().trim().toLowerCase();
    const starred = this.starredOnly();
    if (!starred && (!q || isTooShortQuery(q))) return { items: [], hasMore: false };

    const limit = this.fallbackLimit();
    const names = this.convNameById();
    const msgs = this.store.messages();
    const items: SearchHit[] = [];
    let hasMore = false;

    for (const m of msgs) {
      if (starred && !m.isStarred) continue;
      if (q) {
        const name = names.get(m.conversationId) ?? '';
        const match =
          m.body.toLowerCase().includes(q) ||
          m.address.toLowerCase().includes(q) ||
          name.toLowerCase().includes(q) ||
          (m.otpCode !== undefined && m.otpCode.toLowerCase().includes(q)) ||
          m.categoryId.toLowerCase().includes(q);
        if (!match) continue;
      }
      if (items.length >= limit) {
        hasMore = true;
        break;
      }
      items.push({
        id: m.id,
        conversationId: m.conversationId,
        title: names.get(m.conversationId) || m.address,
        body: m.body.length > 220 ? m.body.slice(0, 220) : m.body,
        relativeTime: formatRelativeTime(m.timestampMs),
      });
    }
    return { items, hasMore };
  });

  readonly displayedMessages = computed<SearchHit[]>(() =>
    this.db.status() === 'ready' ? this.sqlHits() : this.webFallbackResult().items
  );

  readonly hasMoreMessages = computed<boolean>(() =>
    this.db.status() === 'ready' ? this.sqlHasMore() : this.webFallbackResult().hasMore
  );

  readonly matchedTx = computed<{ items: TransactionHit[]; hasMore: boolean }>(() => {
    if (this.scope() === 'messages' || this.starredOnly()) return { items: [], hasMore: false };
    const q = this.activeQuery().trim().toLowerCase();
    if (!q || isTooShortQuery(q)) return { items: [], hasMore: false };

    const limit = this.txLimit();
    const txs = this.store.transactions();
    const items: TransactionHit[] = [];
    let hasMore = false;

    for (const t of txs) {
      const match =
        t.merchant.toLowerCase().includes(q) ||
        t.bankName.toLowerCase().includes(q) ||
        t.categoryTag.toLowerCase().includes(q) ||
        (t.referenceNo !== undefined && t.referenceNo.toLowerCase().includes(q)) ||
        (t.amountMinor / 100).toFixed(2).includes(q);
      if (!match) continue;
      if (items.length >= limit) {
        hasMore = true;
        break;
      }
      items.push({
        id: t.id,
        merchant: t.merchant,
        bankName: t.bankName,
        categoryTag: t.categoryTag,
        amountLabel: formatInrMinor(t.amountMinor),
      });
    }
    return { items, hasMore };
  });

  constructor() {
    this.destroyRef.onDestroy(() => {
      if (this.debounceHandle !== null) {
        clearTimeout(this.debounceHandle);
        this.debounceHandle = null;
      }
    });

    effect(() => {
      const q = this.activeQuery().trim();
      const starred = this.starredOnly();
      const scope = this.scope();
      const dbReady = this.db.status() === 'ready';

      if (!dbReady || scope === 'transactions' || (!starred && (!q || isTooShortQuery(q)))) {
        this.searchSeq++;
        this.sqlHits.set([]);
        this.sqlHasMore.set(false);
        this.isSearching.set(false);
        return;
      }

      const seq = ++this.searchSeq;
      this.isSearching.set(true);
      void this.runSqlSearch(q, starred, 0, seq, false);
    });
  }

  onInput(event: Event): void {
    const val = (event.target as HTMLInputElement).value;
    this.inputQuery.set(val);
    this.txLimit.set(TX_PAGE_SIZE);
    this.fallbackLimit.set(MSG_PAGE_SIZE);

    if (this.debounceHandle !== null) {
      clearTimeout(this.debounceHandle);
      this.debounceHandle = null;
    }

    const trimmed = val.trim();
    if (!trimmed) {
      this.activeQuery.set('');
      this.isSearching.set(false);
      return;
    }
    if (isTooShortQuery(trimmed) && !this.starredOnly()) {
      this.activeQuery.set(trimmed);
      this.isSearching.set(false);
      return;
    }

    if (this.db.status() === 'ready' && this.scope() !== 'transactions') {
      this.isSearching.set(true);
    }
    this.debounceHandle = setTimeout(() => {
      this.debounceHandle = null;
      this.activeQuery.set(trimmed);
    }, DEBOUNCE_MS);
  }

  clearQuery(): void {
    if (this.debounceHandle !== null) {
      clearTimeout(this.debounceHandle);
      this.debounceHandle = null;
    }
    this.inputQuery.set('');
    this.activeQuery.set('');
    this.sqlHits.set([]);
    this.sqlHasMore.set(false);
    this.isSearching.set(false);
    this.fallbackLimit.set(MSG_PAGE_SIZE);
    this.txLimit.set(TX_PAGE_SIZE);
  }

  applyQuickQuery(term: string): void {
    if (this.debounceHandle !== null) {
      clearTimeout(this.debounceHandle);
      this.debounceHandle = null;
    }
    this.inputQuery.set(term);
    this.activeQuery.set(term.trim());
    this.fallbackLimit.set(MSG_PAGE_SIZE);
    this.txLimit.set(TX_PAGE_SIZE);
  }

  toggleStarred(): void {
    this.starredOnly.update((v) => !v);
    this.fallbackLimit.set(MSG_PAGE_SIZE);
  }

  commitSearch(): void {
    if (this.debounceHandle !== null) {
      clearTimeout(this.debounceHandle);
      this.debounceHandle = null;
    }
    const q = this.inputQuery().trim();
    this.activeQuery.set(q);
    if (q) this.store.addSearchHistory(q);
  }

  loadMoreMessages(): void {
    if (this.db.status() !== 'ready') {
      this.fallbackLimit.update((n) => n + MSG_PAGE_SIZE);
      return;
    }
    if (this.loadingMore()) return;
    const offset = this.sqlHits().length;
    const seq = ++this.searchSeq;
    this.loadingMore.set(true);
    void this.runSqlSearch(this.activeQuery().trim(), this.starredOnly(), offset, seq, true);
  }

  loadMoreTx(): void {
    this.txLimit.update((n) => n + TX_PAGE_SIZE);
  }

  private findMatchingConversationIds(q: string): number[] {
    if (!q) return [];
    const lower = q.toLowerCase();
    const ids: number[] = [];
    const entries = this.convEntries();
    for (const entry of entries) {
      if (entry.lowerName.includes(lower)) {
        ids.push(entry.id);
        if (ids.length >= 50) break;
      }
    }
    return ids;
  }

  private async runSqlSearch(
    q: string,
    starred: boolean,
    offset: number,
    seq: number,
    append: boolean
  ): Promise<void> {
    try {
      const convIds = this.findMatchingConversationIds(q);
      const rows = starred
        ? await this.smsDao.searchStarredCompact(q, MSG_PAGE_SIZE + 1, offset, convIds)
        : await this.smsDao.searchCompact(q, MSG_PAGE_SIZE + 1, offset, convIds);

      if (seq !== this.searchSeq) return;

      const hasMore = rows.length > MSG_PAGE_SIZE;
      const pageRows = hasMore ? rows.slice(0, MSG_PAGE_SIZE) : rows;
      const mapped = this.mapRows(pageRows);
      this.sqlHits.set(append ? [...this.sqlHits(), ...mapped] : mapped);
      this.sqlHasMore.set(hasMore);
    } catch {
      if (seq !== this.searchSeq) return;
      if (!append) {
        this.sqlHits.set([]);
        this.sqlHasMore.set(false);
      }
    } finally {
      if (seq === this.searchSeq) {
        this.isSearching.set(false);
        this.loadingMore.set(false);
      }
    }
  }

  private mapRows(rows: readonly SearchHitRow[]): SearchHit[] {
    const names = this.convNameById();
    const out: SearchHit[] = new Array(rows.length);
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      out[i] = {
        id: r.id,
        conversationId: r.conversation_id,
        title: names.get(r.conversation_id) || r.address,
        body: r.body,
        relativeTime: formatRelativeTime(r.timestamp_ms),
      };
    }
    return out;
  }
}
