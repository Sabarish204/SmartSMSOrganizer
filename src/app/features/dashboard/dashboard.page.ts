import { Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Clipboard } from '@capacitor/clipboard';
import {
  LucideArrowDownLeft,
  LucideArrowUpRight,
  LucideChevronDown,
  LucideChevronUp,
  LucideCopy,
  LucideKeyRound,
  LucideSearch,
  LucideSlidersHorizontal,
  LucideX,
} from '@lucide/angular';
import { CategoryId, MESSAGE_CATEGORIES } from '../../core/models/category.model';
import { HapticsService } from '../../core/services/haptics.service';
import { SmsSyncService } from '../../core/services/sms-sync.service';
import { SyntheticDataService } from '../../core/services/synthetic-data.service';
import { ToastService } from '../../core/services/toast.service';
import { AppCardComponent } from '../../shared/components/app-card/app-card.component';
import { CategoryBadgeComponent } from '../../shared/components/category-badge/category-badge.component';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { SectionHeaderComponent } from '../../shared/components/section-header/section-header.component';
import { formatInrMinor, formatRelativeTime } from '../../shared/utils/formatters';

@Component({
  selector: 'app-dashboard-page',
  standalone: true,
  imports: [
    RouterLink,
    LucideSearch,
    LucideSlidersHorizontal,
    LucideCopy,
    LucideKeyRound,
    LucideArrowUpRight,
    LucideArrowDownLeft,
    LucideX,
    LucideChevronUp,
    LucideChevronDown,
    PageHeaderComponent,
    SectionHeaderComponent,
    AppCardComponent,
    CategoryBadgeComponent,
  ],
  template: `
    <div class="page-shell">
      <app-page-header [title]="greeting()" [subtitle]="todayLabel">
        <div actions class="header-actions">
          <a class="icon-btn" routerLink="/search" aria-label="Search messages">
            <svg lucideSearch [size]="19"></svg>
          </a>
          <button
            type="button"
            class="icon-btn"
            aria-label="Customize dashboard"
            (click)="customizeOpen.set(true)"
          >
            <svg lucideSlidersHorizontal [size]="19"></svg>
          </button>
        </div>
      </app-page-header>

      @if (store.dataSource() === 'device' && store.readSmsPermission() !== 'granted') {
        <div class="preview-banner sync-banner" role="status">
          <div class="sync-copy">
            <strong>SMS permission needed</strong>
            <span>Allow SMS &amp; Contacts access to automatically read and organize your existing messages.</span>
            <div class="sync-actions">
              <button type="button" class="btn-primary btn-sm" (click)="grantAndSync()">
                Grant &amp; Sync SMS
              </button>
              <button type="button" class="btn-secondary btn-sm" (click)="setDefaultSms()">
                Set Default App
              </button>
            </div>
          </div>
        </div>
      } @else if (smsSync.isSyncing()) {
        <div class="preview-banner" role="status">
          <strong>Organizing your messages…</strong>
          <span>Processed {{ smsSync.importedCount() }} SMS offline on this device.</span>
        </div>
      }

      @for (section of store.dashboardSections(); track section.id) {
        @if (section.visible) {
          @switch (section.id) {
            @case ('kpis') {
              <section class="kpi-grid" aria-label="Message summary">
                <a class="kpi-card" routerLink="/inbox">
                  <span class="kpi-label">Total</span>
                  <strong class="kpi-num">{{ store.totalMessages() }}</strong>
                </a>
                <a class="kpi-card accent" routerLink="/inbox" [queryParams]="{ filter: 'unread' }">
                  <span class="kpi-label">Unread</span>
                  <strong class="kpi-num">{{ store.unreadMessages() }}</strong>
                </a>
                <a class="kpi-card" routerLink="/categories">
                  <span class="kpi-label">Important</span>
                  <strong class="kpi-num">{{ store.importantCount() }}</strong>
                </a>
              </section>
            }

            @case ('quickCategories') {
              <div class="chip-row" aria-label="Quick category filters">
                @for (cat of quickCategories; track cat.id) {
                  <a class="chip" routerLink="/inbox" [queryParams]="{ category: cat.id }">
                    <span class="chip-dot" [style.background]="'var(' + cat.colorVar + ')'"></span>
                    {{ cat.label }}
                  </a>
                }
              </div>
            }

            @case ('recentOtp') {
              <app-section-header
                title="Recent OTPs"
                actionLabel="View all"
                (action)="router.navigate(['/otp'])"
              />
              @if (latestOtp(); as otp) {
                <app-card [elevated]="true">
                  <div class="otp-row">
                    <div class="otp-left">
                      <span class="otp-icon" aria-hidden="true">
                        <svg lucideKeyRound [size]="18"></svg>
                      </span>
                      <div>
                        <div class="otp-sender">{{ otp.address }} · {{ relative(otp.timestampMs) }}</div>
                        <div class="otp-code">{{ otp.otpCode }}</div>
                      </div>
                    </div>
                    <button type="button" class="btn-primary copy-btn" (click)="copyOtp(otp.otpCode!)">
                      <svg lucideCopy [size]="15"></svg>
                      Copy
                    </button>
                  </div>
                </app-card>
              }
            }

            @case ('reminders') {
              <app-section-header
                title="Upcoming Reminders"
                actionLabel="Manage"
                (action)="router.navigate(['/reminders'])"
              />
              <div class="list-stack">
                @for (rem of previewReminders(); track rem.id) {
                  <a class="row-card" routerLink="/reminders">
                    <div class="row-main">
                      <div class="row-title">{{ rem.title }}</div>
                      <div class="row-sub">{{ rem.description }}</div>
                    </div>
                    <span class="due-pill">{{ relative(rem.dueAtMs) }}</span>
                  </a>
                }
              </div>
            }

            @case ('finance') {
              <app-section-header
                title="Recent Financial Activity"
                actionLabel="Insights"
                (action)="router.navigate(['/insights'])"
              />
              <app-card>
                <div class="fin-summary">
                  <div>
                    <span class="fin-label">Spent</span>
                    <strong class="fin-val debit">{{ inr(store.totalDebitMinor()) }}</strong>
                  </div>
                  <div class="fin-right">
                    <span class="fin-label">Received</span>
                    <strong class="fin-val credit">{{ inr(store.totalCreditMinor()) }}</strong>
                  </div>
                </div>
                <div class="tx-mini-list">
                  @for (tx of previewTransactions(); track tx.id) {
                    <a class="tx-mini" [routerLink]="['/transactions', tx.id]">
                      <span class="tx-dir" [class.in]="tx.txType === 'credit' || tx.txType === 'refund'">
                        @if (tx.txType === 'credit' || tx.txType === 'refund') {
                          <svg lucideArrowDownLeft [size]="15"></svg>
                        } @else {
                          <svg lucideArrowUpRight [size]="15"></svg>
                        }
                      </span>
                      <div class="row-main">
                        <div class="row-title">{{ tx.merchant }}</div>
                        <div class="row-sub">{{ tx.bankName }} · {{ relative(tx.timestampMs) }}</div>
                      </div>
                      <strong class="tx-amt" [class.in]="tx.txType === 'credit' || tx.txType === 'refund'">
                        {{ tx.txType === 'credit' || tx.txType === 'refund' ? '+' : '-' }}{{ inr(tx.amountMinor) }}
                      </strong>
                    </a>
                  }
                </div>
              </app-card>
            }

            @case ('recentChats') {
              <app-section-header
                title="Recent Conversations"
                actionLabel="Inbox"
                (action)="router.navigate(['/inbox'])"
              />
              <div class="list-stack">
                @for (conv of previewChats(); track conv.id) {
                  <a class="row-card" [routerLink]="['/conversations', conv.id]">
                    <div class="avatar-circle" [style.background]="conv.avatarColor">
                      {{ conv.initials }}
                    </div>
                    <div class="row-main">
                      <div class="row-top">
                        <span class="row-title">{{ conv.displayName }}</span>
                        <span class="row-time">{{ relative(conv.lastMessageAt) }}</span>
                      </div>
                      <div class="row-sub clamp">{{ conv.lastMessagePreview }}</div>
                      <div class="row-meta">
                        <app-category-badge [category]="conv.primaryCategoryId" />
                        @if (conv.unreadCount > 0) {
                          <span class="unread-pill">{{ conv.unreadCount }}</span>
                        }
                      </div>
                    </div>
                  </a>
                }
              </div>
            }
          }
        }
      }

      @if (customizeOpen()) {
        <div class="sheet-backdrop" (click)="customizeOpen.set(false)" role="presentation">
          <div class="sheet-panel" (click)="$event.stopPropagation()" (keydown.escape)="customizeOpen.set(false)" role="dialog" aria-label="Customize Dashboard">
            <div class="sheet-header">
              <h2>Customize Dashboard</h2>
              <button type="button" class="icon-btn" aria-label="Close" (click)="customizeOpen.set(false)">
                <svg lucideX [size]="18"></svg>
              </button>
            </div>
            <div class="list-stack">
              @for (sec of store.dashboardSections(); track sec.id; let first = $first; let last = $last) {
                <div class="cust-row">
                  <span class="row-title">{{ sec.label }}</span>
                  <div class="cust-actions">
                    <button
                      type="button"
                      class="mini-icon"
                      [disabled]="first"
                      aria-label="Move up"
                      (click)="store.moveDashboardSection(sec.id, -1)"
                    >
                      <svg lucideChevronUp [size]="16"></svg>
                    </button>
                    <button
                      type="button"
                      class="mini-icon"
                      [disabled]="last"
                      aria-label="Move down"
                      (click)="store.moveDashboardSection(sec.id, 1)"
                    >
                      <svg lucideChevronDown [size]="16"></svg>
                    </button>
                    <button
                      type="button"
                      class="toggle-btn"
                      [class.on]="sec.visible"
                      [attr.aria-label]="'Toggle ' + sec.label"
                      (click)="store.toggleDashboardSection(sec.id)"
                    ></button>
                  </div>
                </div>
              }
            </div>
          </div>
        </div>
      }
    </div>
  `,
  styles: `
    .header-actions { display: flex; gap: 8px; }
    .kpi-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 14px; }
    .kpi-card {
      padding: 14px 12px;
      border-radius: var(--radius-lg);
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      box-shadow: var(--shadow-card);
      text-decoration: none;
      color: var(--text-primary);
    }
    .kpi-card.accent { background: var(--accent); border-color: var(--accent); color: var(--accent-contrast); }
    .kpi-card.accent .kpi-label { color: rgba(255, 255, 255, 0.85); }
    .kpi-label { display: block; font-size: var(--text-xs); color: var(--text-muted); font-weight: 600; }
    .kpi-num { display: block; margin-top: 4px; font-size: var(--text-xl); font-weight: 800; letter-spacing: -0.02em; }
    .chip-dot { width: 7px; height: 7px; border-radius: 50%; }
    .otp-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
    .otp-left { display: flex; align-items: center; gap: 12px; min-width: 0; }
    .otp-icon { width: 40px; height: 40px; border-radius: 12px; display: grid; place-items: center; background: color-mix(in srgb, var(--cat-otp) 16%, transparent); color: var(--cat-otp); flex-shrink: 0; }
    .otp-sender { font-size: var(--text-xs); color: var(--text-muted); }
    .otp-code { font-family: var(--font-mono); font-size: var(--text-xl); font-weight: 700; letter-spacing: 0.14em; color: var(--text-primary); margin-top: 2px; }
    .copy-btn { min-height: 38px; padding: 0 14px; font-size: var(--text-xs); }
    .row-card {
      display: flex; align-items: center; gap: 12px; padding: 12px 14px;
      border-radius: var(--radius-lg); background: var(--bg-surface);
      border: 1px solid var(--border-subtle); text-decoration: none; color: inherit;
    }
    .row-main { flex: 1; min-width: 0; }
    .row-top { display: flex; justify-content: space-between; gap: 8px; align-items: center; }
    .row-title { font-size: var(--text-sm); font-weight: 700; color: var(--text-primary); }
    .row-sub { font-size: var(--text-xs); color: var(--text-secondary); margin-top: 2px; }
    .row-sub.clamp { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .row-time { font-size: 11px; color: var(--text-muted); flex-shrink: 0; }
    .row-meta { display: flex; justify-content: space-between; align-items: center; margin-top: 6px; }
    .due-pill { padding: 4px 10px; border-radius: var(--radius-pill); background: var(--warning-soft); color: var(--warning); font-size: 11px; font-weight: 700; white-space: nowrap; }
    .fin-summary { display: flex; justify-content: space-between; padding-bottom: 12px; border-bottom: 1px solid var(--border-subtle); }
    .fin-right { text-align: right; }
    .fin-label { display: block; font-size: var(--text-xs); color: var(--text-muted); }
    .fin-val { font-size: var(--text-lg); font-weight: 800; }
    .fin-val.debit { color: var(--danger); }
    .fin-val.credit { color: var(--success); }
    .tx-mini-list { display: flex; flex-direction: column; gap: 10px; padding-top: 12px; }
    .tx-mini { display: flex; align-items: center; gap: 10px; text-decoration: none; color: inherit; }
    .tx-dir { width: 32px; height: 32px; border-radius: 10px; display: grid; place-items: center; background: var(--danger-soft); color: var(--danger); flex-shrink: 0; }
    .tx-dir.in { background: var(--success-soft); color: var(--success); }
    .tx-amt { font-size: var(--text-sm); font-weight: 700; color: var(--text-primary); }
    .tx-amt.in { color: var(--success); }
    .cust-row { display: flex; align-items: center; justify-content: space-between; padding: 10px 12px; border-radius: var(--radius-md); background: var(--bg-surface-muted); }
    .cust-actions { display: flex; align-items: center; gap: 6px; }
    .mini-icon { width: 32px; height: 32px; border-radius: 8px; border: 1px solid var(--border-subtle); background: var(--bg-surface); color: var(--text-primary); display: grid; place-items: center; cursor: pointer; }
    .mini-icon:disabled { opacity: 0.35; }
  `,
})
export class DashboardPageComponent {
  readonly store = inject(SyntheticDataService);
  readonly smsSync = inject(SmsSyncService);
  readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly haptics = inject(HapticsService);

  readonly customizeOpen = signal(false);
  readonly quickCategories = MESSAGE_CATEGORIES.filter((c) =>
    (['transactions', 'otp', 'bills', 'personal', 'offers', 'travel', 'spam'] as CategoryId[]).includes(c.id)
  );
  readonly todayLabel = new Date().toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });

  readonly greeting = computed(() => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
  });

  readonly latestOtp = computed(() => this.store.otpMessages()[0] ?? null);
  readonly previewReminders = computed(() => this.store.upcomingReminders().slice(0, 2));
  readonly previewTransactions = computed(() => this.store.transactions().slice(0, 3));
  readonly previewChats = computed(() =>
    this.store
      .conversations()
      .filter((c) => !c.isArchived && !c.isBlocked)
      .sort((a, b) => Number(b.isPinned) - Number(a.isPinned) || b.lastMessageAt - a.lastMessageAt)
      .slice(0, 4)
  );

  inr(minor: number): string {
    return formatInrMinor(minor);
  }

  relative(ts: number): string {
    return formatRelativeTime(ts);
  }

  async copyOtp(code: string): Promise<void> {
    try {
      await Clipboard.write({ string: code });
    } catch {
      navigator.clipboard?.writeText(code).catch(() => undefined);
    }
    await this.haptics.light();
    this.toast.show('OTP copied to clipboard', 'success');
  }

  async grantAndSync(): Promise<void> {
    const res = await this.smsSync.requestPermissionsAndSync();
    if (this.store.readSmsPermission() === 'granted') {
      this.toast.show(`Synced ${res.processed} SMS messages`, 'success');
    } else {
      this.toast.show('SMS permission required to organize messages', 'warning');
    }
  }

  async setDefaultSms(): Promise<void> {
    const granted = await this.smsSync.requestDefaultSmsRole();
    this.toast.show(
      granted ? 'SmartSMS Organizer is now default SMS app' : 'Default SMS role not granted',
      granted ? 'success' : 'warning'
    );
  }
}
