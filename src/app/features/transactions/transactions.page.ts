import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  LucideArrowDownLeft,
  LucideArrowUpRight,
  LucideInfo,
  LucideSearch,
  LucideTriangleExclamationPoint,
} from '@lucide/angular';
import type { EChartsCoreOption } from 'echarts/core';
import { SyntheticDataService } from '../../core/services/synthetic-data.service';
import { ThemeService } from '../../core/services/theme.service';
import { AppCardComponent } from '../../shared/components/app-card/app-card.component';
import { EchartsChartComponent } from '../../shared/components/echarts-chart/echarts-chart.component';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { SectionHeaderComponent } from '../../shared/components/section-header/section-header.component';
import { formatInrMinor, formatRelativeTime } from '../../shared/utils/formatters';

@Component({
  selector: 'app-transactions-page',
  standalone: true,
  imports: [
    FormsModule,
    RouterLink,
    LucideSearch,
    LucideArrowUpRight,
    LucideArrowDownLeft,
    LucideInfo,
    LucideTriangleExclamationPoint,
    PageHeaderComponent,
    SectionHeaderComponent,
    AppCardComponent,
    EchartsChartComponent,
  ],
  template: `
    <div class="page-shell">
      <app-page-header title="Insights" subtitle="Financial SMS analytics" />

      <div class="preview-banner">
        <svg lucideInfo [size]="18"></svg>
        <span>Extracted locally from SMS text — <strong>not verified by your bank</strong>. Tap any row to review or correct.</span>
      </div>

      <div class="period-bar">
        <button type="button" class="chip" [class.active]="period() === 'weekly'" (click)="period.set('weekly')">Weekly</button>
        <button type="button" class="chip" [class.active]="period() === 'monthly'" (click)="period.set('monthly')">Monthly</button>
        @for (bank of banks(); track bank) {
          <button type="button" class="chip" [class.active]="selectedBank() === bank" (click)="selectedBank.set(bank)">
            {{ bank }}
          </button>
        }
      </div>

      <div class="kpi-grid">
        <app-card>
          <span class="kpi-label">Total Debit</span>
          <strong class="kpi-amt debit">{{ inr(debitTotal()) }}</strong>
        </app-card>
        <app-card>
          <span class="kpi-label">Total Credit</span>
          <strong class="kpi-amt credit">{{ inr(creditTotal()) }}</strong>
        </app-card>
      </div>

      <app-section-header title="Cash Flow Trend" />
      <app-card>
        <app-echarts-chart [option]="barOption()" [height]="210" />
      </app-card>

      <app-section-header title="Spending Breakdown" />
      <app-card>
        <app-echarts-chart [option]="pieOption()" [height]="210" />
      </app-card>

      <app-section-header title="Transactions" />
      <div class="search-input-wrap search-gap">
        <svg lucideSearch [size]="18"></svg>
        <input
          type="search"
          placeholder="Search merchant, bank, or amount..."
          [ngModel]="query()"
          (ngModelChange)="query.set($event)"
        />
      </div>

      <div class="list-stack">
        @for (tx of filtered(); track tx.id) {
          <a class="tx-card" [routerLink]="['/transactions', tx.id]">
            <span class="tx-icon" [class.in]="tx.txType === 'credit' || tx.txType === 'refund'">
              @if (tx.txType === 'credit' || tx.txType === 'refund') {
                <svg lucideArrowDownLeft [size]="17"></svg>
              } @else {
                <svg lucideArrowUpRight [size]="17"></svg>
              }
            </span>
            <div class="tx-main">
              <div class="tx-top">
                <span class="tx-merchant">{{ tx.merchant }}</span>
                <strong class="tx-amount" [class.in]="tx.txType === 'credit' || tx.txType === 'refund'">
                  {{ tx.txType === 'credit' || tx.txType === 'refund' ? '+' : '-' }}{{ inr(tx.amountMinor) }}
                </strong>
              </div>
              <div class="tx-sub">
                <span>{{ tx.bankName }} · {{ tx.categoryTag }} · {{ relative(tx.timestampMs) }}</span>
                @if (tx.isAmbiguous) {
                  <span class="amb-badge">
                    <svg lucideTriangleExclamationPoint [size]="12"></svg>
                    Review
                  </span>
                }
              </div>
            </div>
          </a>
        }
      </div>
    </div>
  `,
  styles: `
    .period-bar { display: flex; gap: 8px; overflow-x: auto; padding-bottom: 10px; scrollbar-width: none; }
    .period-bar::-webkit-scrollbar { display: none; }
    .kpi-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; }
    .kpi-label { display: block; font-size: var(--text-xs); color: var(--text-muted); font-weight: 600; }
    .kpi-amt { display: block; margin-top: 4px; font-size: var(--text-lg); font-weight: 800; }
    .kpi-amt.debit { color: var(--danger); }
    .kpi-amt.credit { color: var(--success); }
    .search-gap { margin-bottom: 10px; }
    .tx-card {
      display: flex; align-items: center; gap: 12px; padding: 13px 14px;
      border-radius: var(--radius-lg); background: var(--bg-surface);
      border: 1px solid var(--border-subtle); text-decoration: none; color: inherit;
    }
    .tx-icon { width: 38px; height: 38px; border-radius: 12px; display: grid; place-items: center; background: var(--danger-soft); color: var(--danger); flex-shrink: 0; }
    .tx-icon.in { background: var(--success-soft); color: var(--success); }
    .tx-main { flex: 1; min-width: 0; }
    .tx-top { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
    .tx-merchant { font-size: var(--text-sm); font-weight: 700; color: var(--text-primary); }
    .tx-amount { font-size: var(--text-sm); font-weight: 800; color: var(--text-primary); }
    .tx-amount.in { color: var(--success); }
    .tx-sub { display: flex; justify-content: space-between; align-items: center; margin-top: 3px; font-size: 11px; color: var(--text-secondary); gap: 6px; }
    .amb-badge { display: inline-flex; align-items: center; gap: 3px; padding: 2px 7px; border-radius: var(--radius-pill); background: var(--warning-soft); color: var(--warning); font-weight: 700; }
  `,
})
export class TransactionsPageComponent {
  private readonly store = inject(SyntheticDataService);
  private readonly theme = inject(ThemeService);

  readonly period = signal<'weekly' | 'monthly'>('monthly');
  readonly selectedBank = signal('All Banks');
  readonly query = signal('');

  readonly banks = computed(() => {
    const unique = new Set(this.store.transactions().map((t) => t.bankName));
    return ['All Banks', ...unique];
  });

  readonly filtered = computed(() => {
    const bank = this.selectedBank();
    const q = this.query().trim().toLowerCase();
    return this.store.transactions().filter((t) => {
      if (bank !== 'All Banks' && t.bankName !== bank) return false;
      if (q) {
        const hay = `${t.merchant} ${t.bankName} ${t.categoryTag} ${(t.amountMinor / 100).toFixed(2)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  });

  readonly debitTotal = computed(() =>
    this.filtered().filter((t) => t.txType === 'debit').reduce((s, t) => s + t.amountMinor, 0)
  );
  readonly creditTotal = computed(() =>
    this.filtered()
      .filter((t) => t.txType === 'credit' || t.txType === 'refund')
      .reduce((s, t) => s + t.amountMinor, 0)
  );

  readonly barOption = computed<EChartsCoreOption>(() => {
    const isDark = this.theme.resolvedTheme() === 'dark';
    const textColor = isDark ? '#CBD5E1' : '#475569';
    const splitColor = isDark ? 'rgba(148,163,184,0.14)' : '#E2E8F0';
    const labels = this.period() === 'weekly' ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] : ['Sep', 'Oct', 'Nov', 'Dec'];
    const debits = this.period() === 'weekly' ? [420, 890, 0, 1450, 3299, 1120, 485] : [28400, 31900, 26500, Math.round(this.debitTotal() / 100)];
    const credits = this.period() === 'weekly' ? [0, 0, 649, 0, 78500, 0, 0] : [76000, 76000, 78200, Math.round(this.creditTotal() / 100)];

    return {
      tooltip: { trigger: 'axis' },
      legend: { bottom: 0, textStyle: { color: textColor, fontSize: 11 } },
      grid: { top: 16, right: 12, bottom: 38, left: 48 },
      xAxis: { type: 'category', data: labels, axisLabel: { color: textColor, fontSize: 11 }, axisLine: { show: false }, axisTick: { show: false } },
      yAxis: { type: 'value', axisLabel: { color: textColor, fontSize: 10 }, splitLine: { lineStyle: { color: splitColor } } },
      series: [
        { name: 'Debit', type: 'bar', data: debits, itemStyle: { color: '#EF4444', borderRadius: [6, 6, 0, 0] } },
        { name: 'Credit', type: 'bar', data: credits, itemStyle: { color: '#10B981', borderRadius: [6, 6, 0, 0] } },
      ],
    };
  });

  readonly pieOption = computed<EChartsCoreOption>(() => {
    const isDark = this.theme.resolvedTheme() === 'dark';
    const grouped = new Map<string, number>();
    for (const tx of this.filtered().filter((t) => t.txType === 'debit' || t.txType === 'bill_due')) {
      grouped.set(tx.categoryTag, (grouped.get(tx.categoryTag) ?? 0) + tx.amountMinor / 100);
    }
    const data = Array.from(grouped.entries()).map(([name, value]) => ({ name, value: Math.round(value) }));
    return {
      tooltip: { trigger: 'item', valueFormatter: (v: unknown) => `₹${v}` },
      legend: { bottom: 0, textStyle: { color: isDark ? '#CBD5E1' : '#475569', fontSize: 11 } },
      series: [
        {
          type: 'pie',
          radius: ['46%', '72%'],
          center: ['50%', '42%'],
          label: { show: false },
          data,
          color: ['#2563EB', '#10B981', '#F97316', '#8B5CF6', '#14B8A6'],
        },
      ],
    };
  });

  inr(minor: number): string {
    return formatInrMinor(minor);
  }

  relative(ts: number): string {
    return formatRelativeTime(ts);
  }
}
