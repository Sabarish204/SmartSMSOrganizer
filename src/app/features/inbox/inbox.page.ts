import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import {
  LucideArchive,
  LucideInbox,
  LucideMail,
  LucideMailOpen,
  LucidePin,
  LucideRefreshCw,
  LucideSearch,
  LucideTrash,
} from '@lucide/angular';
import { CategoryId, getCategoryMeta } from '../../core/models/category.model';
import { HapticsService } from '../../core/services/haptics.service';
import { Capacitor } from '@capacitor/core';
import { SmsSyncService } from '../../core/services/sms-sync.service';
import { SyntheticDataService } from '../../core/services/synthetic-data.service';
import { ToastService } from '../../core/services/toast.service';
import { CategoryBadgeComponent } from '../../shared/components/category-badge/category-badge.component';
import { EmptyStateComponent } from '../../shared/components/empty-state/empty-state.component';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { SkeletonListComponent } from '../../shared/components/skeleton-list/skeleton-list.component';
import { formatRelativeTime } from '../../shared/utils/formatters';

type InboxFilter = 'all' | 'unread' | 'pinned' | 'archived';

@Component({
  selector: 'app-inbox-page',
  standalone: true,
  imports: [
    FormsModule,
    RouterLink,
    LucideSearch,
    LucideRefreshCw,
    LucidePin,
    LucideArchive,
    LucideTrash,
    LucideMail,
    LucideMailOpen,
    LucideInbox,
    PageHeaderComponent,
    CategoryBadgeComponent,
    EmptyStateComponent,
    SkeletonListComponent,
  ],
  template: `
    <div class="page-shell">
      <app-page-header title="Inbox" [subtitle]="subtitle()">
        <button actions type="button" class="icon-btn" aria-label="Refresh inbox" (click)="refreshInbox()">
          <svg lucideRefreshCw [size]="18" [class.spin]="refreshing() || smsSync.isSyncing()"></svg>
        </button>
      </app-page-header>

      @if (store.dataSource() === 'device' && store.readSmsPermission() !== 'granted') {
        <div class="preview-banner sync-banner" role="status">
          <div class="sync-copy">
            <strong>Allow SMS access to load your inbox</strong>
            <span>Messages stay 100% offline on your phone.</span>
            <button type="button" class="btn-primary btn-sm" (click)="refreshInbox()">
              Grant &amp; Sync SMS
            </button>
          </div>
        </div>
      } @else if (smsSync.isSyncing()) {
        <div class="preview-banner" role="status">
          <strong>Syncing device SMS…</strong>
          <span>{{ smsSync.importedCount() }} processed offline.</span>
        </div>
      }

      <div class="search-input-wrap search-gap">
        <svg lucideSearch [size]="18"></svg>
        <input
          type="search"
          placeholder="Filter senders or message text..."
          [ngModel]="query()"
          (ngModelChange)="query.set($event)"
          aria-label="Filter inbox conversations"
        />
      </div>

      <div class="chip-row">
        @for (f of filters; track f.id) {
          <button type="button" class="chip" [class.active]="filter() === f.id" (click)="filter.set(f.id)">
            {{ f.label }}
          </button>
        }
        @if (activeCategory() !== 'all') {
          <button type="button" class="chip active" (click)="activeCategory.set('all')">
            {{ categoryLabel() }} ×
          </button>
        }
      </div>

      @if (refreshing() || (smsSync.isSyncing() && filtered().length === 0)) {
        <app-skeleton-list [count]="4" />
      } @else if (filtered().length === 0) {
        <app-empty-state
          title="No conversations match"
          description="Try clearing your search or switching inbox filters."
          actionLabel="Reset filters"
          (action)="resetFilters()"
        >
          <svg icon lucideInbox [size]="28"></svg>
        </app-empty-state>
      } @else {
        <div class="list-stack">
          @for (conv of filtered(); track conv.id) {
            <article class="conv-card">
              <a class="conv-link" [routerLink]="['/conversations', conv.id]">
                <div class="avatar-circle" [style.background]="conv.avatarColor">
                  {{ conv.initials }}
                </div>
                <div class="conv-body">
                  <div class="conv-top">
                    <span class="conv-name">
                      @if (conv.isPinned) {
                        <svg lucidePin [size]="13" class="pin-icon"></svg>
                      }
                      {{ conv.displayName }}
                    </span>
                    <span class="conv-time">{{ relative(conv.lastMessageAt) }}</span>
                  </div>
                  <p class="conv-preview" [class.unread]="conv.unreadCount > 0">
                    {{ conv.lastMessagePreview }}
                  </p>
                  <div class="conv-bottom">
                    <app-category-badge [category]="conv.primaryCategoryId" />
                    <div class="conv-right">
                      <span class="sim-chip">SIM {{ conv.defaultSimSlot + 1 }}</span>
                      @if (conv.unreadCount > 0) {
                        <span class="unread-pill">{{ conv.unreadCount }}</span>
                      }
                    </div>
                  </div>
                </div>
              </a>
              <div class="quick-bar" aria-label="Conversation actions">
                <button type="button" class="q-btn" [attr.aria-label]="conv.isPinned ? 'Unpin' : 'Pin'" (click)="togglePin(conv.id)">
                  <svg lucidePin [size]="15"></svg>
                </button>
                <button type="button" class="q-btn" [attr.aria-label]="conv.unreadCount > 0 ? 'Mark read' : 'Mark unread'" (click)="toggleRead(conv.id)">
                  @if (conv.unreadCount > 0) {
                    <svg lucideMailOpen [size]="15"></svg>
                  } @else {
                    <svg lucideMail [size]="15"></svg>
                  }
                </button>
                <button type="button" class="q-btn" [attr.aria-label]="conv.isArchived ? 'Unarchive' : 'Archive'" (click)="toggleArchive(conv.id)">
                  <svg lucideArchive [size]="15"></svg>
                </button>
                <button type="button" class="q-btn danger" aria-label="Delete conversation" (click)="deleteConv(conv.id)">
                  <svg lucideTrash [size]="15"></svg>
                </button>
              </div>
            </article>
          }
        </div>
      }
    </div>
  `,
  styles: `
    .search-gap { margin-bottom: 10px; }
    .spin { animation: rotate 0.8s linear infinite; }
    @keyframes rotate { to { transform: rotate(360deg); } }
    .conv-card { border-radius: var(--radius-lg); background: var(--bg-surface); border: 1px solid var(--border-subtle); box-shadow: var(--shadow-card); overflow: hidden; }
    .conv-link { display: flex; gap: 12px; padding: 13px 14px 10px; text-decoration: none; color: inherit; }
    .conv-body { flex: 1; min-width: 0; }
    .conv-top { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
    .conv-name { display: inline-flex; align-items: center; gap: 5px; font-size: var(--text-sm); font-weight: 700; color: var(--text-primary); }
    .pin-icon { color: var(--accent); }
    .conv-time { font-size: 11px; color: var(--text-muted); flex-shrink: 0; }
    .conv-preview { margin: 4px 0 8px; font-size: var(--text-xs); color: var(--text-secondary); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; line-height: 1.4; }
    .conv-preview.unread { color: var(--text-primary); font-weight: 600; }
    .conv-bottom { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
    .conv-right { display: flex; align-items: center; gap: 6px; }
    .sim-chip { padding: 2px 7px; border-radius: var(--radius-pill); background: var(--bg-surface-muted); color: var(--text-muted); font-size: 10px; font-weight: 700; }
    .quick-bar { display: grid; grid-template-columns: repeat(4, 1fr); border-top: 1px solid var(--border-subtle); background: var(--bg-surface-muted); }
    .q-btn { min-height: 36px; border: none; background: transparent; color: var(--text-secondary); display: grid; place-items: center; cursor: pointer; }
    .q-btn.danger { color: var(--danger); }
  `,
})
export class InboxPageComponent implements OnInit {
  readonly store = inject(SyntheticDataService);
  readonly smsSync = inject(SmsSyncService);
  private readonly route = inject(ActivatedRoute);
  private readonly toast = inject(ToastService);
  private readonly haptics = inject(HapticsService);

  readonly filter = signal<InboxFilter>('all');
  readonly activeCategory = signal<CategoryId>('all');
  readonly query = signal('');
  readonly refreshing = signal(false);

  readonly filters: readonly { id: InboxFilter; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'unread', label: 'Unread' },
    { id: 'pinned', label: 'Pinned' },
    { id: 'archived', label: 'Archived' },
  ];

  readonly categoryLabel = computed(() => getCategoryMeta(this.activeCategory()).label);
  readonly subtitle = computed(() =>
    this.store.dataSource() === 'device'
      ? `${this.filtered().length} threads · on device`
      : `${this.filtered().length} threads · synthetic preview`
  );

  readonly filtered = computed(() => {
    const f = this.filter();
    const cat = this.activeCategory();
    const q = this.query().trim().toLowerCase();

    return this.store
      .conversations()
      .filter((c) => {
        if (f === 'archived') {
          if (!c.isArchived) return false;
        } else {
          if (c.isArchived || c.isBlocked) return false;
        }
        if (f === 'unread' && c.unreadCount === 0) return false;
        if (f === 'pinned' && !c.isPinned) return false;
        if (cat !== 'all' && c.primaryCategoryId !== cat) return false;
        if (q) {
          const hay = `${c.displayName} ${c.senderAddress} ${c.lastMessagePreview}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => Number(b.isPinned) - Number(a.isPinned) || b.lastMessageAt - a.lastMessageAt);
  });

  ngOnInit(): void {
    const params = this.route.snapshot.queryParamMap;
    const cat = params.get('category') as CategoryId | null;
    const f = params.get('filter') as InboxFilter | null;
    if (cat) this.activeCategory.set(cat);
    if (f && ['all', 'unread', 'pinned', 'archived'].includes(f)) this.filter.set(f);
  }

  relative(ts: number): string {
    return formatRelativeTime(ts);
  }

  async refreshInbox(): Promise<void> {
    if (Capacitor.isNativePlatform()) {
      this.refreshing.set(true);
      try {
        const res = await this.smsSync.requestPermissionsAndSync();
        if (this.store.readSmsPermission() === 'granted') {
          this.toast.show(
            res.inserted > 0 ? `Imported ${res.inserted} new SMS` : 'Inbox is up to date',
            'success'
          );
        } else {
          this.toast.show('SMS permission needed to read device messages', 'warning');
        }
      } finally {
        this.refreshing.set(false);
      }
      return;
    }

    this.refreshing.set(true);
    setTimeout(() => {
      this.refreshing.set(false);
      this.toast.show('Inbox refreshed', 'success');
    }, 550);
  }

  resetFilters(): void {
    this.filter.set('all');
    this.activeCategory.set('all');
    this.query.set('');
  }

  async togglePin(id: number): Promise<void> {
    this.store.togglePin(id);
    await this.haptics.light();
    this.toast.show('Updated pin status');
  }

  async toggleRead(id: number): Promise<void> {
    this.store.toggleRead(id);
    await this.haptics.light();
  }

  async toggleArchive(id: number): Promise<void> {
    this.store.toggleArchive(id);
    await this.haptics.light();
    this.toast.show('Conversation archive toggled');
  }

  async deleteConv(id: number): Promise<void> {
    this.store.deleteConversation(id);
    await this.haptics.medium();
    this.toast.show('Conversation removed (synthetic preview)', 'warning');
  }
}
