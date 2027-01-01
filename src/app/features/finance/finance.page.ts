import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import {
  LucideChartColumn,
  LucideCircleCheck,
  LucideChevronRight,
  LucideDownload,
  LucideEllipsisVertical,
  LucideLandmark,
  LucideLock,
  LucideSettings,
  LucideShieldCheck,
} from '@lucide/angular';
import { SECURE_STORAGE_PLUGIN } from '../../core/native/native-plugins';
import { SyntheticDataService } from '../../core/services/synthetic-data.service';
import { ToastService } from '../../core/services/toast.service';
import { buildTransactionsCsv, triggerCsvDownload } from '../../core/utils/csv-export.util';
import {
  BankAccountSummary,
  aggregateFinanceAccounts,
} from '../../core/utils/finance-accounts.util';
import { formatInrMinor } from '../../shared/utils/formatters';

@Component({
  selector: 'app-finance-page',
  standalone: true,
  imports: [
    RouterLink,
    LucideEllipsisVertical,
    LucideCircleCheck,
    LucideLandmark,
    LucideChevronRight,
    LucideShieldCheck,
    LucideChartColumn,
    LucideDownload,
    LucideSettings,
    LucideLock,
  ],
  template: `
    <div class="midnight-shell">
      <div class="top-aura" aria-hidden="true"></div>

      <header class="fin-header">
        <h1>Finance</h1>
        <button type="button" class="hdr-btn" aria-label="More options" (click)="menuOpen.set(!menuOpen())">
          <svg lucideEllipsisVertical [size]="22" [strokeWidth]="1.9"></svg>
        </button>
      </header>

      @if (menuOpen()) {
        <div class="menu-backdrop" (click)="menuOpen.set(false)" role="presentation"></div>
        <div class="overflow-menu" role="menu">
          <a class="menu-item" routerLink="/insights" (click)="menuOpen.set(false)">
            <svg lucideChartColumn [size]="18" class="menu-ic"></svg>
            <span>Spending Charts</span>
          </a>
          <button type="button" class="menu-item" (click)="exportCsv()">
            <svg lucideDownload [size]="18" class="menu-ic"></svg>
            <span>Export CSV</span>
          </button>
          <a class="menu-item" routerLink="/settings" (click)="menuOpen.set(false)">
            <svg lucideSettings [size]="18" class="menu-ic"></svg>
            <span>Settings</span>
          </a>
        </div>
      }

      @if (locked()) {
        <div class="lock-box">
          <svg lucideLock [size]="40" class="lock-ic"></svg>
          <h2>Finance Locked</h2>
          <p>Authenticate to view balances and account details.</p>
          <button type="button" class="solid-pill" (click)="unlockFinance()">Unlock</button>
        </div>
      } @else {
        <section class="bal-toggle-row">
          <div>
            <div class="bal-title">Show balance</div>
            <div class="bal-sub">Balance powered from SMS, actual may vary</div>
          </div>
          <button
            type="button"
            class="toggle-btn"
            [class.on]="store.showFinanceBalances()"
            aria-label="Toggle show balance"
            (click)="store.showFinanceBalances.set(!store.showFinanceBalances())"
          ></button>
        </section>

        <div class="updated-row">
          <svg lucideCircleCheck [size]="16" class="ok-dot"></svg>
          <span>Recently updated</span>
        </div>

        <div class="section-bar">
          <svg lucideLandmark [size]="20" class="sec-ic"></svg>
          <span>Accounts</span>
        </div>

        @if (accounts().length === 0) {
          <div class="empty-accounts">
            <p>No account balance SMS detected yet.</p>
            <a class="outline-pill" routerLink="/insights">View All Transactions</a>
          </div>
        } @else {
          <div class="acct-list">
            @for (acct of accounts(); track acct.key) {
              <a
                class="acct-row"
                [routerLink]="acct.latestTransactionId ? ['/transactions', acct.latestTransactionId] : ['/conversations', acct.conversationId]"
              >
                <div class="acct-left">
                  <div class="acct-name">{{ acct.label }}</div>
                  <div class="acct-date">Avbl bal on {{ shortDate(acct.updatedAtMs) }}</div>
                </div>
                <div class="acct-right">
                  <span class="acct-bal">
                    {{ store.showFinanceBalances() ? inr(acct.balanceMinor) : '₹ ••••••' }}
                  </span>
                  <svg lucideChevronRight [size]="18" class="chev"></svg>
                </div>
              </a>
            }
          </div>
        }

        <footer class="privacy-foot">
          <svg lucideShieldCheck [size]="20" class="shield-ic"></svg>
          <p>
            We do not upload your SMS data anywhere. Your personal information stays on your device
            and is not shared anywhere.
          </p>
        </footer>
      }
    </div>
  `,
  styles: `
    .midnight-shell {
      position: relative;
      min-height: 100%;
      max-width: 720px;
      margin: 0 auto;
      padding: calc(var(--safe-top) + 12px) 0 calc(var(--bottom-nav-height) + var(--safe-bottom) + 28px);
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
    .fin-header {
      position: relative;
      z-index: 2;
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 6px 16px 14px;
    }
    .fin-header h1 { margin: 0; font-size: 30px; font-weight: 400; letter-spacing: -0.02em; }
    .hdr-btn {
      width: 42px; height: 42px; border-radius: 50%; border: none;
      background: transparent; color: var(--text-primary); display: grid; place-items: center; cursor: pointer;
    }
    .menu-backdrop { position: fixed; inset: 0; z-index: 55; }
    .overflow-menu {
      position: fixed; top: calc(var(--safe-top) + 54px); right: 12px; z-index: 60;
      width: 214px; padding: 6px 0; border-radius: 6px;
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
    .bal-toggle-row {
      position: relative; z-index: 1;
      display: flex; justify-content: space-between; align-items: center; gap: 16px;
      padding: 8px 16px 10px;
    }
    .bal-title { font-size: 17px; font-weight: 500; }
    .bal-sub { font-size: 14px; color: var(--text-secondary); margin-top: 2px; }
    .updated-row {
      display: flex; align-items: center; gap: 8px; padding: 0 16px 18px;
      font-size: 14px; color: var(--text-secondary);
    }
    .ok-dot { color: var(--success); }
    .section-bar {
      display: flex; align-items: center; gap: 10px;
      margin: 0 16px; padding: 10px 0 12px;
      border-bottom: 1px solid var(--divider);
      font-size: 16px; font-weight: 500; color: var(--text-primary);
    }
    .sec-ic { color: var(--text-primary); }
    .acct-list { display: flex; flex-direction: column; }
    .acct-row {
      display: flex; justify-content: space-between; align-items: center; gap: 12px;
      padding: 15px 16px;
      text-decoration: none;
      color: inherit;
    }
    .acct-row:active { background: rgba(255, 255, 255, 0.04); }
    .acct-left { min-width: 0; }
    .acct-name { font-size: 16px; font-weight: 500; color: var(--text-primary); }
    .acct-date { font-size: 14px; color: var(--text-secondary); margin-top: 3px; }
    .acct-right { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
    .acct-bal { font-size: 16px; font-weight: 500; color: var(--text-primary); }
    .chev { color: var(--text-secondary); }
    .empty-accounts {
      display: flex; flex-direction: column; align-items: center; gap: 14px;
      padding: 48px 24px; text-align: center; color: var(--text-secondary); font-size: 14px;
    }
    .solid-pill, .outline-pill {
      display: inline-flex; align-items: center; justify-content: center;
      min-height: 38px; padding: 0 22px; border-radius: 9999px;
      font-size: 14px; font-weight: 500; text-decoration: none; cursor: pointer;
    }
    .solid-pill { background: var(--accent); border: 1px solid var(--accent); color: #ffffff; }
    .outline-pill { background: transparent; border: 1px solid var(--accent); color: var(--accent); }
    .privacy-foot {
      display: flex; align-items: flex-start; gap: 12px;
      margin: 22px 16px 0;
      color: var(--text-secondary); font-size: 13px; line-height: 1.45;
    }
    .privacy-foot p { margin: 0; }
    .shield-ic { color: var(--accent); flex-shrink: 0; margin-top: 2px; }
    .lock-box {
      display: flex; flex-direction: column; align-items: center; justify-content: center;
      text-align: center; padding: 80px 32px; gap: 12px;
    }
    .lock-box h2 { margin: 0; font-size: 22px; font-weight: 500; }
    .lock-box p { margin: 0 0 8px; color: var(--text-secondary); font-size: 14px; }
    .lock-ic { color: var(--accent); }
  `,
})
export class FinancePageComponent implements OnInit {
  readonly store = inject(SyntheticDataService);
  private readonly secureStorage = inject(SECURE_STORAGE_PLUGIN);
  private readonly toast = inject(ToastService);

  readonly menuOpen = signal(false);
  readonly locked = signal(false);

  readonly accounts = computed<BankAccountSummary[]>(() =>
    aggregateFinanceAccounts(this.store.transactions(), this.store.messages())
  );

  ngOnInit(): void {
    if (this.store.financeSecurityEnabled() && Capacitor.isNativePlatform()) {
      this.locked.set(true);
      void this.unlockFinance();
    }
  }

  async unlockFinance(): Promise<void> {
    if (!Capacitor.isNativePlatform()) {
      this.locked.set(false);
      return;
    }
    try {
      const avail = await this.secureStorage.isBiometricAvailable();
      if (!avail.available) {
        this.locked.set(false);
        return;
      }
      const res = await this.secureStorage.authenticateBiometric({
        title: 'Unlock Finance',
        subtitle: 'Verify identity to view account balances',
      });
      if (res.authenticated) {
        this.locked.set(false);
      } else {
        this.toast.show('Biometric unlock cancelled', 'warning');
      }
    } catch {
      this.locked.set(false);
    }
  }

  inr(minor: number): string {
    return formatInrMinor(minor);
  }

  shortDate(ts: number): string {
    return new Date(ts).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
  }

  exportCsv(): void {
    this.menuOpen.set(false);
    const list = this.store.transactions();
    if (list.length === 0) {
      this.toast.show('No transactions to export', 'info');
      return;
    }
    const csv = buildTransactionsCsv(list);
    const stamp = new Date().toISOString().slice(0, 10);
    const ok = triggerCsvDownload(`smartsms-transactions-${stamp}.csv`, csv);
    this.toast.show(
      ok ? `Exported ${list.length} transactions (CSV)` : 'CSV export unavailable on this device',
      ok ? 'success' : 'warning'
    );
  }
}
