import {
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import {
  LucideArchive,
  LucideArrowDown,
  LucideBan,
  LucideCheckCheck,
  LucideCreditCard,
  LucideEllipsisVertical,
  LucideKeyRound,
  LucideRefreshCw,
  LucideSearch,
  LucideSettings,
  LucideSquarePen,
  LucideStar,
  LucideX,
} from '@lucide/angular';
import { CategoryId } from '../../core/models/category.model';
import { ConversationItem, ReminderItem } from '../../core/models/sms.model';
import { HapticsService } from '../../core/services/haptics.service';
import { SmsSyncService } from '../../core/services/sms-sync.service';
import { SyntheticDataService } from '../../core/services/synthetic-data.service';
import { ToastService } from '../../core/services/toast.service';
import { formatFullDateTime, formatInrMinor, formatShortDate } from '../../shared/utils/formatters';

type MessageTab = 'personal' | 'transactions' | 'promotions' | 'starred' | 'otp';

const TX_CATS = new Set<CategoryId>(['transactions', 'banking', 'bills', 'otp', 'travel', 'business']);
const PROMO_CATS = new Set<CategoryId>(['promotions', 'offers', 'spam']);

function isNumericPhoneSender(address: string): boolean {
  const trimmed = address.trim();
  const digits = trimmed.replace(/\D/g, '');
  return digits.length >= 10 && /^[+\d\s\-()]+$/.test(trimmed);
}

@Component({
  selector: 'app-messages-page',
  standalone: true,
  imports: [
    RouterLink,
    LucideArrowDown,
    LucideSearch,
    LucideEllipsisVertical,
    LucideCreditCard,
    LucideSquarePen,
    LucideCheckCheck,
    LucideRefreshCw,
    LucideArchive,
    LucideBan,
    LucideKeyRound,
    LucideSettings,
    LucideStar,
    LucideX,
  ],
  template: `
    <div class="midnight-shell">
      <div class="top-aura" aria-hidden="true"></div>

      <header class="msg-header">
        <h1>{{ showArchived() ? 'Archived' : 'Messages' }}</h1>
        <div class="header-icons">
          @if (showArchived()) {
            <button type="button" class="hdr-btn" aria-label="Back to messages" (click)="showArchived.set(false)">
              <svg lucideX [size]="22"></svg>
            </button>
          } @else {
            <button type="button" class="hdr-btn" aria-label="Scroll to bottom" (click)="scrollToBottom()">
              <svg lucideArrowDown [size]="20" [strokeWidth]="1.9"></svg>
            </button>
            <a class="hdr-btn" routerLink="/search" aria-label="Search messages">
              <svg lucideSearch [size]="22" [strokeWidth]="1.9"></svg>
            </a>
          }
          <button
            type="button"
            class="hdr-btn"
            aria-label="More options"
            (click)="menuOpen.set(!menuOpen())"
          >
            <svg lucideEllipsisVertical [size]="22" [strokeWidth]="1.9"></svg>
          </button>
        </div>
      </header>

      @if (menuOpen()) {
        <div class="menu-backdrop" (click)="menuOpen.set(false)" role="presentation"></div>
        <div class="overflow-menu" role="menu">
          <button type="button" class="menu-item" (click)="toggleUnreadOnly()">
            <svg lucideStar [size]="18" class="menu-ic"></svg>
            <span class="menu-label">Unread only</span>
            <span class="check-box" [class.checked]="unreadOnly()">{{ unreadOnly() ? '✓' : '' }}</span>
          </button>
          <button type="button" class="menu-item" (click)="markAllRead()">
            <svg lucideCheckCheck [size]="18" class="menu-ic"></svg>
            <span class="menu-label">Mark All As Read</span>
          </button>
          <button type="button" class="menu-item" (click)="refreshMessages()">
            <svg lucideRefreshCw [size]="18" class="menu-ic" [class.spin]="smsSync.isSyncing()"></svg>
            <span class="menu-label">Refresh Messages</span>
          </button>
          <button type="button" class="menu-item" (click)="toggleArchiveView()">
            <svg lucideArchive [size]="18" class="menu-ic"></svg>
            <span class="menu-label">{{ showArchived() ? 'All Messages' : 'Archive' }}</span>
          </button>
          <a class="menu-item" routerLink="/spam" (click)="menuOpen.set(false)">
            <svg lucideBan [size]="18" class="menu-ic"></svg>
            <span class="menu-label">Blocked</span>
          </a>
          <a class="menu-item" routerLink="/otp" (click)="menuOpen.set(false)">
            <svg lucideKeyRound [size]="18" class="menu-ic"></svg>
            <span class="menu-label">OTP Manager</span>
          </a>
          <a class="menu-item" routerLink="/settings" (click)="menuOpen.set(false)">
            <svg lucideSettings [size]="18" class="menu-ic"></svg>
            <span class="menu-label">Settings</span>
          </a>
        </div>
      }

      @if (!showArchived()) {
        <nav class="pill-bar" aria-label="Message categories">
          @for (tab of tabs; track tab.id) {
            <button
              type="button"
              class="pill-tab"
              [class.active]="activeTab() === tab.id"
              (click)="selectTab(tab.id)"
            >
              <span>{{ tab.label }}</span>
              @if (hasUnreadDot(tab.id)) {
                <span class="unread-dot" aria-hidden="true"></span>
              }
            </button>
          }
        </nav>
      }

      @if (store.dataSource() === 'device' && store.readSmsPermission() !== 'granted') {
        <div class="perm-strip">
          <div class="perm-text">
            <strong>Allow SMS access</strong>
            <span>Tap to read &amp; organize your messages offline.</span>
          </div>
          <div class="perm-btns">
            <button type="button" class="solid-pill" (click)="grantAndSync()">Grant &amp; Sync</button>
            <button type="button" class="outline-pill" (click)="setDefaultSms()">Default App</button>
          </div>
        </div>
      } @else if (smsSync.isSyncing() && visibleConversations().length === 0) {
        <div class="perm-strip">
          <div class="perm-text">
            <strong>Organizing messages…</strong>
            <span>{{ smsSync.importedCount() }} SMS processed offline on device.</span>
          </div>
        </div>
      }

      @if (!showArchived() && upcomingBill(); as bill) {
        @if (activeTab() === 'personal' || activeTab() === 'transactions') {
          <section class="bill-banner" aria-label="Upcoming bill reminder">
            <div class="bill-top">
              <div class="bill-id">
                <svg lucideCreditCard [size]="18" class="bill-icon"></svg>
                <div>
                  <div class="bill-title">{{ bill.title }}</div>
                  <div class="bill-sub">{{ bill.linkedSender || bill.description }}</div>
                </div>
              </div>
              <span class="bill-date">{{ shortDate(bill.dueAtMs) }}</span>
            </div>
            <div class="bill-bottom">
              <div>
                <div class="bill-lbl">Bill Amount</div>
                <div class="bill-amt">{{ inr(bill.amountMinor ?? 0) }}</div>
              </div>
              <button type="button" class="outline-pill pay-btn" (click)="payBill(bill)">
                Pay now
              </button>
            </div>
          </section>
        }
      }

      @if (activeTab() === 'starred' && !showArchived()) {
        @if (starredMessages().length === 0) {
          <div class="empty-minimal">
            <svg width="110" height="110" viewBox="0 0 110 110" fill="none" aria-hidden="true">
              <circle cx="55" cy="55" r="46" stroke="rgba(116,133,199,0.18)" stroke-width="1.5" />
              <circle cx="55" cy="55" r="34" stroke="rgba(116,133,199,0.28)" stroke-width="1.5" />
              <path
                d="M55 31L61.7 46.2L78 47.9L65.7 59.1L69.2 75L55 66.8L40.8 75L44.3 59.1L32 47.9L48.3 46.2L55 31Z"
                fill="rgba(116,133,199,0.22)"
                stroke="#7485c7"
                stroke-width="2.2"
                stroke-linejoin="round"
              />
            </svg>
            <p class="empty-msg">
              You have not starred any SMS yet. Open a conversation and tap the star icon on any message.
            </p>
          </div>
        } @else {
          <div class="flat-list">
            @for (msg of starredMessages(); track msg.id) {
              <a class="flat-row" [routerLink]="['/conversations', msg.conversationId]" (click)="saveScrollPosition()">
                <div class="avatar">{{ msg.address.slice(0, 1).toUpperCase() }}</div>
                <div class="row-content">
                  <div class="row-top">
                    <span class="row-title">{{ msg.address }}</span>
                    <span class="row-time">{{ formatMsgTime(msg.timestampMs) }}</span>
                  </div>
                  <div class="row-bottom">
                    <span class="row-preview">{{ msg.body }}</span>
                    <svg lucideStar [size]="14" class="starred-ic"></svg>
                  </div>
                </div>
              </a>
            }
          </div>
        }
      } @else if (visibleConversations().length === 0) {
        <div class="empty-minimal">
          <svg width="88" height="88" viewBox="0 0 88 88" fill="none" aria-hidden="true">
            <circle cx="44" cy="44" r="36" fill="rgba(116,133,199,0.12)" />
            <rect x="26" y="31" width="36" height="26" rx="6" stroke="#7485c7" stroke-width="2.2" />
            <path d="M29 36L44 46L59 36" stroke="#7485c7" stroke-width="2.2" stroke-linecap="round" />
          </svg>
          <p class="empty-msg">No messages in this section yet.</p>
        </div>
      } @else {
        <div class="flat-list">
          @for (conv of pagedConversations(); track conv.id) {
            <a class="flat-row" [routerLink]="['/conversations', conv.id]" (click)="saveScrollPosition()">
              <div class="avatar" [style.background]="conv.avatarColor">
                {{ conv.initials.slice(0, 1) }}
              </div>
              <div class="row-content">
                <div class="row-top">
                  <span class="row-title" [class.unread]="conv.unreadCount > 0">
                    {{ conv.displayName }}
                  </span>
                  <span class="row-time" [class.unread]="conv.unreadCount > 0">
                    {{ formatMsgTime(conv.lastMessageAt) }}
                  </span>
                </div>
                <div class="row-bottom">
                  <span class="row-preview" [class.unread]="conv.unreadCount > 0">
                    @if (conv.draftText) {
                      <em class="draft-tag">Draft:</em> {{ conv.draftText }}
                    } @else {
                      {{ conv.lastMessagePreview }}
                    }
                  </span>
                  @if (conv.unreadCount > 0) {
                    <span class="unread-badge">{{ conv.unreadCount > 99 ? '99+' : conv.unreadCount }}</span>
                  }
                </div>
              </div>
            </a>
          }
        </div>
        @if (visibleConversations().length > pageLimit()) {
          <div #scrollSentinel class="scroll-sentinel" aria-hidden="true">
            <span>Loading more…</span>
          </div>
        }
      }

      <a class="fab-btn" routerLink="/compose" aria-label="New message">
        <svg lucideSquarePen [size]="23" [strokeWidth]="2"></svg>
      </a>
    </div>
  `,
  styles: `
    .midnight-shell {
      position: relative;
      min-height: 100%;
      max-width: 720px;
      margin: 0 auto;
      padding: calc(var(--safe-top) + 12px) 0 calc(var(--bottom-nav-height) + var(--safe-bottom) + 84px);
      background: var(--bg-app);
      color: var(--text-primary);
    }
    .top-aura {
      position: absolute;
      inset-inline: 0;
      top: 0;
      height: 170px;
      background: var(--bg-aura);
      pointer-events: none;
    }
    .msg-header {
      position: relative;
      z-index: 2;
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 6px 16px 14px;
    }
    .msg-header h1 {
      margin: 0;
      font-size: 30px;
      font-weight: 400;
      letter-spacing: -0.02em;
      color: var(--text-primary);
    }
    .header-icons {
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .hdr-btn {
      width: 42px;
      height: 42px;
      border-radius: 50%;
      border: none;
      background: transparent;
      color: var(--text-primary);
      display: grid;
      place-items: center;
      cursor: pointer;
      text-decoration: none;
    }
    .menu-backdrop {
      position: fixed;
      inset: 0;
      z-index: 55;
    }
    .overflow-menu {
      position: fixed;
      top: calc(var(--safe-top) + 54px);
      right: 12px;
      z-index: 60;
      width: 242px;
      padding: 6px 0;
      border-radius: 6px;
      background: #2b2c30;
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.55);
      display: flex;
      flex-direction: column;
    }
    :host-context([data-theme='light']) .overflow-menu {
      background: #ffffff;
      border: 1px solid var(--border-subtle);
      box-shadow: 0 12px 32px rgba(15, 23, 42, 0.16);
    }
    .menu-item {
      display: flex;
      align-items: center;
      gap: 14px;
      width: 100%;
      min-height: 48px;
      padding: 0 18px;
      border: none;
      background: transparent;
      color: var(--text-primary);
      font-size: 15px;
      text-align: left;
      text-decoration: none;
      cursor: pointer;
    }
    .menu-item:active { background: rgba(255, 255, 255, 0.08); }
    .menu-ic { color: var(--text-secondary); flex-shrink: 0; }
    .menu-label { flex: 1; }
    .check-box {
      width: 20px;
      height: 20px;
      border-radius: 3px;
      border: 1.8px solid var(--text-secondary);
      display: grid;
      place-items: center;
      font-size: 13px;
      font-weight: 700;
    }
    .check-box.checked {
      background: var(--accent);
      border-color: var(--accent);
      color: #ffffff;
    }
    .pill-bar {
      position: relative;
      z-index: 1;
      display: flex;
      gap: 8px;
      padding: 0 14px 12px;
      overflow-x: auto;
      scrollbar-width: none;
    }
    .pill-bar::-webkit-scrollbar { display: none; }
    .pill-tab {
      position: relative;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 36px;
      padding: 0 16px;
      border-radius: 9999px;
      border: 1px solid var(--border-strong);
      background: transparent;
      color: var(--text-primary);
      font-size: 14px;
      font-weight: 500;
      white-space: nowrap;
      flex-shrink: 0;
      cursor: pointer;
    }
    .pill-tab.active {
      background: var(--accent);
      border-color: var(--accent);
      color: #ffffff;
      font-weight: 600;
    }
    .unread-dot {
      position: absolute;
      top: 5px;
      right: 7px;
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: #f06d6d;
    }
    .perm-strip {
      margin: 4px 14px 12px;
      padding: 12px 14px;
      border-radius: 12px;
      background: var(--bg-banner);
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .perm-text { display: flex; flex-direction: column; gap: 2px; font-size: 13px; }
    .perm-text span { color: var(--text-secondary); }
    .perm-btns { display: flex; gap: 8px; flex-wrap: wrap; }
    .bill-banner {
      margin: 2px 14px 10px;
      padding: 14px 16px;
      border-radius: 8px;
      background: var(--bg-banner);
    }
    .bill-top {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
      margin-bottom: 18px;
    }
    .bill-id { display: flex; align-items: flex-start; gap: 10px; }
    .bill-icon { color: var(--text-secondary); margin-top: 2px; }
    .bill-title { font-size: 16px; font-weight: 600; color: var(--text-primary); }
    .bill-sub { font-size: 13px; color: var(--text-secondary); margin-top: 2px; }
    .bill-date { font-size: 14px; color: var(--text-primary); white-space: nowrap; }
    .bill-bottom { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; }
    .bill-lbl { font-size: 13px; color: var(--text-primary); margin-bottom: 3px; }
    .bill-amt { font-size: 15px; color: var(--text-secondary); font-weight: 500; }
    .solid-pill, .outline-pill {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 36px;
      padding: 0 18px;
      border-radius: 9999px;
      font-size: 14px;
      font-weight: 500;
      cursor: pointer;
    }
    .solid-pill {
      background: var(--accent);
      border: 1px solid var(--accent);
      color: #ffffff;
    }
    .outline-pill {
      background: transparent;
      border: 1px solid var(--accent);
      color: var(--accent);
    }
    .flat-list { display: flex; flex-direction: column; }
    .flat-row {
      display: flex;
      align-items: center;
      gap: 14px;
      padding: 12px 16px 0;
      text-decoration: none;
      color: inherit;
      content-visibility: auto;
      contain-intrinsic-size: 72px;
    }
    .flat-row:active { background: rgba(255, 255, 255, 0.04); }
    .avatar {
      width: 44px;
      height: 44px;
      border-radius: 50%;
      display: grid;
      place-items: center;
      color: #ffffff;
      font-size: 17px;
      font-weight: 500;
      flex-shrink: 0;
      background: #2b2f5a;
      margin-bottom: 12px;
    }
    .row-content {
      flex: 1;
      min-width: 0;
      padding-bottom: 13px;
      border-bottom: 1px solid var(--divider);
    }
    .row-top {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 10px;
      margin-bottom: 3px;
    }
    .row-title {
      font-size: 16px;
      font-weight: 400;
      color: var(--text-primary);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .row-title.unread { font-weight: 600; }
    .row-time {
      font-size: 11px;
      color: var(--text-secondary);
      flex-shrink: 0;
      white-space: nowrap;
    }
    .row-time.unread { color: var(--accent); font-weight: 500; }
    .row-bottom {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
    }
    .row-preview {
      font-size: 14px;
      color: var(--text-secondary);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .row-preview.unread { color: var(--text-primary); opacity: 0.9; }
    .unread-badge {
      min-width: 21px;
      height: 21px;
      padding: 0 6px;
      border-radius: 9999px;
      background: var(--accent);
      color: #0b0e18;
      font-size: 12px;
      font-weight: 700;
      display: grid;
      place-items: center;
      flex-shrink: 0;
    }
    .starred-ic { color: var(--accent); flex-shrink: 0; }
    .empty-minimal {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      padding: 72px 32px;
      gap: 20px;
    }
    .empty-msg {
      margin: 0;
      font-size: 15px;
      line-height: 1.5;
      color: var(--text-secondary);
      max-width: 300px;
    }
    .scroll-sentinel {
      display: flex;
      justify-content: center;
      padding: 18px 0 8px;
      font-size: 13px;
      color: var(--text-secondary);
    }
    .fab-btn {
      position: fixed;
      right: 18px;
      bottom: calc(var(--bottom-nav-height) + var(--safe-bottom) + 18px);
      z-index: 35;
      width: 56px;
      height: 56px;
      border-radius: 50%;
      border: none;
      background: var(--accent);
      color: #ffffff;
      display: grid;
      place-items: center;
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.45);
      cursor: pointer;
      text-decoration: none;
    }
    .fab-btn:active { transform: scale(0.95); }
    .draft-tag { font-style: normal; font-weight: 700; color: #f59e0b; margin-right: 3px; }
    .spin { animation: rotate 0.8s linear infinite; }
    @keyframes rotate { to { transform: rotate(360deg); } }
  `,
})
export class MessagesPageComponent implements AfterViewInit, OnDestroy {
  readonly store = inject(SyntheticDataService);
  readonly smsSync = inject(SmsSyncService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly haptics = inject(HapticsService);

  private sentinelObserver: IntersectionObserver | null = null;
  private viewportEl: HTMLElement | null = null;
  private leaving = false;
  private restoring = false;
  private restoreTimers: ReturnType<typeof setTimeout>[] = [];

  private readonly onViewportScroll = (): void => {
    if (this.restoring || this.leaving || !this.router.url.startsWith('/messages')) return;
    if (!this.viewportEl) return;
    const tab = this.activeTab();
    this.store.messagesScrollByTab[tab] = this.viewportEl.scrollTop;
    this.store.messagesPageLimitByTab[tab] = this.pageLimit();
  };

  @ViewChild('scrollSentinel')
  set scrollSentinel(ref: ElementRef<HTMLElement> | undefined) {
    this.sentinelObserver?.disconnect();
    this.sentinelObserver = null;
    if (!ref || typeof IntersectionObserver === 'undefined') return;
    this.sentinelObserver = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          this.loadMore();
        }
      },
      { root: null, rootMargin: '240px 0px' }
    );
    this.sentinelObserver.observe(ref.nativeElement);
  }

  readonly activeTab = this.store.activeMessagesTab;
  readonly menuOpen = signal(false);
  readonly unreadOnly = signal(false);
  readonly showArchived = signal(false);
  readonly pageLimit = signal(this.store.messagesPageLimitByTab[this.activeTab()] ?? 60);

  ngAfterViewInit(): void {
    this.leaving = false;
    this.viewportEl = this.getViewport();
    this.viewportEl?.addEventListener('scroll', this.onViewportScroll, { passive: true });
    this.restoreScrollPosition(this.activeTab());
  }

  ngOnDestroy(): void {
    // Do NOT read vp.scrollTop here: NavigationEnd has already scrolled the viewport to 0.
    this.leaving = true;
    this.clearRestoreTimers();
    this.viewportEl?.removeEventListener('scroll', this.onViewportScroll);
    this.viewportEl = null;
    this.sentinelObserver?.disconnect();
    this.sentinelObserver = null;
  }

  saveScrollPosition(): void {
    this.recordScrollSnapshot();
    this.leaving = true;
  }

  private recordScrollSnapshot(): void {
    const tab = this.activeTab();
    const vp = this.viewportEl ?? this.getViewport();
    if (vp) {
      this.store.messagesScrollByTab[tab] = vp.scrollTop;
    }
    this.store.messagesPageLimitByTab[tab] = this.pageLimit();
  }

  private restoreScrollPosition(tab: MessageTab): void {
    this.clearRestoreTimers();
    const savedTop = this.store.messagesScrollByTab[tab] ?? 0;
    this.restoring = true;
    const apply = () => {
      if (this.leaving) return;
      const vp = this.viewportEl ?? this.getViewport();
      if (vp) vp.scrollTop = savedTop;
    };
    apply();
    if (savedTop <= 0) {
      requestAnimationFrame(() => {
        apply();
        this.restoring = false;
      });
      return;
    }
    requestAnimationFrame(() => requestAnimationFrame(apply));
    this.restoreTimers.push(setTimeout(apply, 100));
    this.restoreTimers.push(
      setTimeout(() => {
        apply();
        this.restoring = false;
      }, 220)
    );
  }

  private clearRestoreTimers(): void {
    for (const id of this.restoreTimers) {
      clearTimeout(id);
    }
    this.restoreTimers = [];
  }

  private getViewport(): HTMLElement | null {
    return typeof document !== 'undefined' ? document.querySelector('.app-viewport') : null;
  }

  scrollToBottom(): void {
    const total = this.visibleConversations().length;
    if (this.pageLimit() < total) {
      this.pageLimit.set(total);
      this.store.messagesPageLimitByTab[this.activeTab()] = total;
    }
    requestAnimationFrame(() => {
      const vp = this.getViewport();
      if (vp) {
        vp.scrollTo({ top: vp.scrollHeight, behavior: 'smooth' });
      }
    });
  }

  readonly tabs: readonly { id: MessageTab; label: string }[] = [
    { id: 'personal', label: 'Personal' },
    { id: 'transactions', label: 'Transactions' },
    { id: 'promotions', label: 'Promotions' },
    { id: 'starred', label: 'Starred' },
    { id: 'otp', label: 'OTP' },
  ];

  readonly upcomingBill = computed<ReminderItem | null>(() => {
    const bills = this.store
      .upcomingReminders()
      .filter((r) => r.type === 'bill' && (r.amountMinor ?? 0) > 0);
    return bills[0] ?? null;
  });

  readonly starredMessages = computed(() =>
    this.store
      .messages()
      .filter((m) => m.isStarred)
      .sort((a, b) => b.timestampMs - a.timestampMs)
  );

  readonly visibleConversations = computed<ConversationItem[]>(() => {
    const archived = this.showArchived();
    const unread = this.unreadOnly();
    const tab = this.activeTab();

    return this.store
      .conversations()
      .filter((c) => {
        if (c.isBlocked) return false;
        if (archived) return c.isArchived;
        if (c.isArchived) return false;
        if (unread && c.unreadCount === 0) return false;

        if (tab === 'personal') {
          return (
            c.primaryCategoryId === 'personal' ||
            (c.primaryCategoryId === 'unknown' && isNumericPhoneSender(c.senderAddress))
          );
        }
        if (tab === 'transactions') return TX_CATS.has(c.primaryCategoryId);
        if (tab === 'promotions') return PROMO_CATS.has(c.primaryCategoryId);
        if (tab === 'otp') return c.primaryCategoryId === 'otp';
        return true;
      })
      .sort((a, b) => Number(b.isPinned) - Number(a.isPinned) || b.lastMessageAt - a.lastMessageAt);
  });

  readonly pagedConversations = computed(() =>
    this.visibleConversations().slice(0, this.pageLimit())
  );

  selectTab(tab: MessageTab): void {
    this.recordScrollSnapshot();
    this.leaving = false;
    this.activeTab.set(tab);
    this.pageLimit.set(this.store.messagesPageLimitByTab[tab] ?? 60);
    this.restoreScrollPosition(tab);
  }

  loadMore(): void {
    const total = this.visibleConversations().length;
    if (this.pageLimit() < total) {
      this.pageLimit.update((n) => Math.min(total, n + 60));
      this.store.messagesPageLimitByTab[this.activeTab()] = this.pageLimit();
    }
  }

  hasUnreadDot(tab: MessageTab): boolean {
    if (tab !== 'transactions' && tab !== 'promotions') return false;
    const set = tab === 'transactions' ? TX_CATS : PROMO_CATS;
    return this.store
      .conversations()
      .some((c) => !c.isArchived && !c.isBlocked && c.unreadCount > 0 && set.has(c.primaryCategoryId));
  }

  toggleUnreadOnly(): void {
    this.unreadOnly.update((v) => !v);
    this.menuOpen.set(false);
  }

  toggleArchiveView(): void {
    this.showArchived.update((v) => !v);
    this.menuOpen.set(false);
  }

  async markAllRead(): Promise<void> {
    this.menuOpen.set(false);
    await this.smsSync.markAllConversationsRead();
    this.toast.show('All messages marked read', 'success');
  }

  async refreshMessages(): Promise<void> {
    this.menuOpen.set(false);
    if (!Capacitor.isNativePlatform()) {
      this.toast.show('Messages refreshed', 'success');
      return;
    }
    const res = await this.smsSync.requestPermissionsAndSync(null, 500, true);
    this.toast.show(
      res.inserted > 0 ? `Imported ${res.inserted} new SMS` : 'Messages are up to date',
      'success'
    );
  }

  async grantAndSync(): Promise<void> {
    const res = await this.smsSync.requestPermissionsAndSync();
    if (this.store.readSmsPermission() === 'granted') {
      this.toast.show(`Synced ${res.processed} SMS messages`, 'success');
    } else {
      this.toast.show('Open Settings → SMS Permissions if blocked', 'warning');
    }
  }

  async setDefaultSms(): Promise<void> {
    const granted = await this.smsSync.requestDefaultSmsRole();
    this.toast.show(
      granted ? 'SmartSMS Organizer is now default SMS app' : 'Default SMS role not granted',
      granted ? 'success' : 'warning'
    );
  }

  async payBill(bill: ReminderItem): Promise<void> {
    await this.haptics.light();
    this.toast.show(`Bill reminder: ${bill.title} (${this.inr(bill.amountMinor ?? 0)})`, 'info');
    void this.router.navigate(['/reminders']);
  }

  formatMsgTime(ts: number): string {
    return formatFullDateTime(ts);
  }

  shortDate(ts: number): string {
    return formatShortDate(ts);
  }

  inr(minor: number): string {
    return formatInrMinor(minor);
  }
}
