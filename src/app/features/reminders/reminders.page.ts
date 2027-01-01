import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  LucideBanknote,
  LucideCalendar,
  LucideCheck,
  LucideCreditCard,
  LucideEllipsisVertical,
  LucidePlus,
  LucideReceipt,
  LucideRefreshCw,
  LucideSettings,
  LucideSmartphone,
  LucideTrash,
  LucideX,
  LucideZap,
} from '@lucide/angular';
import { ReminderItem, ReminderType } from '../../core/models/sms.model';
import { HapticsService } from '../../core/services/haptics.service';
import { SmsSyncService } from '../../core/services/sms-sync.service';
import { SyntheticDataService } from '../../core/services/synthetic-data.service';
import { ToastService } from '../../core/services/toast.service';
import { formatInrMinor, formatShortDate } from '../../shared/utils/formatters';

@Component({
  selector: 'app-reminders-page',
  standalone: true,
  imports: [
    FormsModule,
    RouterLink,
    LucideEllipsisVertical,
    LucidePlus,
    LucideCreditCard,
    LucideZap,
    LucideSmartphone,
    LucideBanknote,
    LucideReceipt,
    LucideRefreshCw,
    LucideCalendar,
    LucideCheck,
    LucideTrash,
    LucideSettings,
    LucideX,
  ],
  template: `
    <div class="midnight-shell">
      <div class="top-aura" aria-hidden="true"></div>

      <header class="rem-header">
        <h1>Reminders</h1>
        <button type="button" class="hdr-btn" aria-label="More options" (click)="menuOpen.set(!menuOpen())">
          <svg lucideEllipsisVertical [size]="22" [strokeWidth]="1.9"></svg>
        </button>
      </header>

      @if (menuOpen()) {
        <div class="menu-backdrop" (click)="menuOpen.set(false)" role="presentation"></div>
        <div class="overflow-menu" role="menu">
          <button type="button" class="menu-item" (click)="scanSms()">
            <svg lucideRefreshCw [size]="18" class="menu-ic"></svg>
            <span>Scan SMS for reminders</span>
          </button>
          <a class="menu-item" routerLink="/settings" (click)="menuOpen.set(false)">
            <svg lucideSettings [size]="18" class="menu-ic"></svg>
            <span>Settings</span>
          </a>
        </div>
      }

      <div class="pill-bar">
        <button
          type="button"
          class="pill-tab"
          [class.active]="tab() === 'active'"
          (click)="tab.set('active')"
        >
          All Reminders
        </button>
        <button
          type="button"
          class="pill-tab"
          [class.active]="tab() === 'history'"
          (click)="tab.set('history')"
        >
          History
        </button>
      </div>

      @if (visible().length === 0) {
        <div class="empty-minimal">
          <svg width="88" height="88" viewBox="0 0 88 88" fill="none" aria-hidden="true">
            <circle cx="44" cy="44" r="36" fill="rgba(116,133,199,0.12)" />
            <path d="M44 26V44L56 50" stroke="#7485c7" stroke-width="2.4" stroke-linecap="round" />
            <circle cx="44" cy="44" r="19" stroke="#7485c7" stroke-width="2.2" />
          </svg>
          <p class="empty-msg">
            {{ tab() === 'active' ? 'No upcoming reminders right now.' : 'No completed reminders yet.' }}
          </p>
        </div>
      } @else {
        <div class="flat-list">
          @for (item of visible(); track item.id) {
            <article class="rem-row" (click)="toggleExpand(item.id)" (keydown.enter)="toggleExpand(item.id)" tabindex="0">
              <div class="rem-top">
                <div class="rem-left">
                  <span class="type-ic" aria-hidden="true">
                    @if (item.title.toLowerCase().includes('airtel') || item.title.toLowerCase().includes('jio')) {
                      <svg lucideSmartphone [size]="18"></svg>
                    } @else if (item.title.toLowerCase().includes('power') || item.title.toLowerCase().includes('electric')) {
                      <svg lucideZap [size]="18"></svg>
                    } @else if (item.type === 'bill') {
                      <svg lucideCreditCard [size]="18"></svg>
                    } @else if (item.type === 'appointment') {
                      <svg lucideCalendar [size]="18"></svg>
                    } @else if (item.amountMinor) {
                      <svg lucideBanknote [size]="18"></svg>
                    } @else {
                      <svg lucideReceipt [size]="18"></svg>
                    }
                  </span>
                  <div class="rem-meta">
                    <div class="rem-title">{{ item.title }}</div>
                    <div class="rem-sub">{{ item.linkedSender || item.description }}</div>
                  </div>
                </div>
                <span class="rem-date">{{ shortDate(item.dueAtMs) }}</span>
              </div>

              @if (tab() === 'active' && item.amountMinor) {
                <div class="rem-bill">
                  <div>
                    <div class="bill-lbl">Bill Amount</div>
                    <div class="bill-amt">{{ inr(item.amountMinor) }}</div>
                  </div>
                  <button
                    type="button"
                    class="outline-pill"
                    (click)="$event.stopPropagation(); markPaid(item)"
                  >
                    Pay now
                  </button>
                </div>
              }

              @if (expandedId() === item.id) {
                <div class="rem-actions" (click)="$event.stopPropagation()" role="presentation">
                  <button type="button" class="mini-pill" (click)="toggleComplete(item.id)">
                    <svg lucideCheck [size]="14"></svg>
                    {{ item.status === 'completed' ? 'Reopen' : 'Mark done' }}
                  </button>
                  @if (tab() === 'active') {
                    <button type="button" class="mini-pill" (click)="snooze(item.id)">+1 day</button>
                  }
                  <button type="button" class="mini-pill danger" (click)="remove(item.id)">
                    <svg lucideTrash [size]="14"></svg>
                    Delete
                  </button>
                </div>
              }
            </article>
          }
        </div>
      }

      <button type="button" class="fab-btn" aria-label="Add reminder" (click)="openCreate()">
        <svg lucidePlus [size]="26" [strokeWidth]="2"></svg>
      </button>

      @if (createOpen()) {
        <div class="sheet-backdrop" (click)="createOpen.set(false)" role="presentation">
          <div
            class="sheet-panel"
            (click)="$event.stopPropagation()"
            (keydown.escape)="createOpen.set(false)"
            role="dialog"
            aria-label="New reminder"
          >
            <div class="sheet-header">
              <h2>New Reminder</h2>
              <button type="button" class="icon-btn" aria-label="Close" (click)="createOpen.set(false)">
                <svg lucideX [size]="18"></svg>
              </button>
            </div>
            <div class="field">
              <label for="rTitle">Title</label>
              <input id="rTitle" type="text" [(ngModel)]="formTitle" placeholder="Electricity bill, card due..." />
            </div>
            <div class="field">
              <label for="rDesc">Account / note</label>
              <input id="rDesc" type="text" [(ngModel)]="formDesc" placeholder="Optional reference or ID" />
            </div>
            <div class="field">
              <label for="rAmt">Amount (₹, optional)</label>
              <input id="rAmt" type="number" min="0" [(ngModel)]="formAmount" placeholder="0" />
            </div>
            <div class="field">
              <label for="rType">Category</label>
              <select id="rType" [(ngModel)]="formType">
                <option value="bill">Bill payment</option>
                <option value="travel">Travel</option>
                <option value="appointment">Appointment</option>
                <option value="custom">Custom</option>
              </select>
            </div>
            <div class="field">
              <label for="rDue">Due date</label>
              <input id="rDue" type="date" [(ngModel)]="formDate" />
            </div>
            <button type="button" class="btn-primary full-btn" (click)="saveReminder()">
              Save Reminder
            </button>
          </div>
        </div>
      }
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
    .rem-header {
      position: relative;
      z-index: 2;
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 6px 16px 14px;
    }
    .rem-header h1 { margin: 0; font-size: 30px; font-weight: 400; letter-spacing: -0.02em; }
    .hdr-btn {
      width: 42px; height: 42px; border-radius: 50%; border: none;
      background: transparent; color: var(--text-primary); display: grid; place-items: center; cursor: pointer;
    }
    .menu-backdrop { position: fixed; inset: 0; z-index: 55; }
    .overflow-menu {
      position: fixed; top: calc(var(--safe-top) + 54px); right: 12px; z-index: 60;
      width: 196px; padding: 6px 0; border-radius: 6px;
      background: #2b2c30; box-shadow: 0 12px 32px rgba(0, 0, 0, 0.55);
    }
    :host-context([data-theme='light']) .overflow-menu {
      background: #ffffff; border: 1px solid var(--border-subtle);
    }
    .menu-item {
      display: flex; align-items: center; gap: 14px; min-height: 46px; padding: 0 18px;
      color: var(--text-primary); text-decoration: none; font-size: 15px;
    }
    .menu-ic { color: var(--text-secondary); }
    .pill-bar { position: relative; z-index: 1; display: flex; gap: 10px; padding: 0 14px 14px; }
    .pill-tab {
      min-height: 38px; padding: 0 18px; border-radius: 9999px;
      border: 1px solid var(--border-strong); background: transparent;
      color: var(--text-primary); font-size: 14px; font-weight: 500; cursor: pointer;
    }
    .pill-tab.active { background: var(--accent); border-color: var(--accent); color: #ffffff; font-weight: 600; }
    .flat-list { display: flex; flex-direction: column; }
    .rem-row {
      padding: 14px 16px;
      border-bottom: 1px solid var(--divider);
      cursor: pointer;
      outline: none;
    }
    .rem-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
    .rem-left { display: flex; align-items: flex-start; gap: 14px; min-width: 0; }
    .type-ic { color: var(--text-secondary); margin-top: 2px; flex-shrink: 0; }
    .rem-meta { min-width: 0; }
    .rem-title { font-size: 16px; font-weight: 600; color: var(--text-primary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .rem-sub { font-size: 14px; color: var(--text-secondary); margin-top: 4px; }
    .rem-date { font-size: 14px; color: var(--text-primary); white-space: nowrap; flex-shrink: 0; }
    .rem-bill { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; margin: 16px 0 2px 32px; }
    .bill-lbl { font-size: 13px; color: var(--text-primary); margin-bottom: 3px; }
    .bill-amt { font-size: 15px; color: var(--text-secondary); }
    .outline-pill {
      min-height: 36px; padding: 0 20px; border-radius: 9999px;
      background: transparent; border: 1px solid var(--accent); color: var(--accent);
      font-size: 14px; font-weight: 500; cursor: pointer;
    }
    .rem-actions { display: flex; flex-wrap: wrap; gap: 8px; margin: 12px 0 0 32px; }
    .mini-pill {
      display: inline-flex; align-items: center; gap: 5px; min-height: 32px; padding: 0 12px;
      border-radius: 9999px; border: 1px solid var(--border-subtle);
      background: var(--bg-surface-muted); color: var(--text-primary); font-size: 12px; font-weight: 600; cursor: pointer;
    }
    .mini-pill.danger { color: var(--danger); border-color: color-mix(in srgb, var(--danger) 40%, transparent); }
    .empty-minimal { display: flex; flex-direction: column; align-items: center; padding: 72px 32px; gap: 18px; text-align: center; }
    .empty-msg { margin: 0; font-size: 15px; color: var(--text-secondary); }
    .fab-btn {
      position: fixed; right: 18px; bottom: calc(var(--bottom-nav-height) + var(--safe-bottom) + 18px);
      z-index: 35; width: 56px; height: 56px; border-radius: 50%; border: none;
      background: var(--accent); color: #ffffff; display: grid; place-items: center;
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.45); cursor: pointer;
    }
    .full-btn { width: 100%; }
  `,
})
export class RemindersPageComponent {
  readonly store = inject(SyntheticDataService);
  private readonly smsSync = inject(SmsSyncService);
  private readonly toast = inject(ToastService);
  private readonly haptics = inject(HapticsService);

  async scanSms(): Promise<void> {
    this.menuOpen.set(false);
    const added = await this.smsSync.scanSmsForReminders(500);
    this.toast.show(
      added > 0 ? `Found ${added} new reminder(s) in SMS` : 'No new bill or travel reminders found',
      added > 0 ? 'success' : 'info'
    );
  }

  readonly tab = signal<'active' | 'history'>('active');
  readonly menuOpen = signal(false);
  readonly expandedId = signal<string | null>(null);
  readonly createOpen = signal(false);

  formTitle = '';
  formDesc = '';
  formAmount = '';
  formType: ReminderType = 'bill';
  formDate = new Date(Date.now() + 86_400_000 * 3).toISOString().slice(0, 10);

  readonly visible = computed(() => {
    const mode = this.tab();
    return this.store
      .reminders()
      .filter((r) => (mode === 'active' ? r.status !== 'completed' : r.status === 'completed'))
      .sort((a, b) => (mode === 'active' ? a.dueAtMs - b.dueAtMs : b.dueAtMs - a.dueAtMs));
  });

  toggleExpand(id: string): void {
    this.expandedId.set(this.expandedId() === id ? null : id);
  }

  shortDate(ts: number): string {
    return formatShortDate(ts);
  }

  inr(minor: number): string {
    return formatInrMinor(minor);
  }

  async markPaid(item: ReminderItem): Promise<void> {
    this.store.toggleReminderComplete(item.id);
    await this.haptics.light();
    this.toast.show(`Marked ${item.title} as paid`, 'success');
  }

  async toggleComplete(id: string): Promise<void> {
    this.store.toggleReminderComplete(id);
    await this.haptics.light();
  }

  snooze(id: string): void {
    this.store.snoozeReminder(id, 86_400_000);
    this.toast.show('Snoozed by 1 day', 'info');
  }

  remove(id: string): void {
    this.store.deleteReminder(id);
    this.expandedId.set(null);
    this.toast.show('Reminder deleted', 'info');
  }

  openCreate(): void {
    this.formTitle = '';
    this.formDesc = '';
    this.formAmount = '';
    this.formType = 'bill';
    this.createOpen.set(true);
  }

  saveReminder(): void {
    if (!this.formTitle.trim()) {
      this.toast.show('Enter a reminder title', 'warning');
      return;
    }
    const parsedAmt = Number.parseFloat(this.formAmount);
    this.store.addReminder({
      title: this.formTitle,
      description: this.formDesc || 'Manual reminder',
      type: this.formType,
      dueAtMs: new Date(this.formDate).getTime() || Date.now() + 86_400_000,
    });
    if (Number.isFinite(parsedAmt) && parsedAmt > 0) {
      const latest = this.store.reminders()[0];
      if (latest) {
        this.store.reminders.update((list) =>
          list.map((r) => (r.id === latest.id ? { ...r, amountMinor: Math.round(parsedAmt * 100) } : r))
        );
      }
    }
    this.createOpen.set(false);
    this.toast.show('Reminder saved', 'success');
  }
}
