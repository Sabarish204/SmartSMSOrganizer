import { Component, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { LucideInfo, LucidePencil, LucideTriangleExclamationPoint } from '@lucide/angular';
import { TransactionType } from '../../core/models/sms.model';
import { SyntheticDataService } from '../../core/services/synthetic-data.service';
import { ToastService } from '../../core/services/toast.service';
import { AppCardComponent } from '../../shared/components/app-card/app-card.component';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { formatDateHeader, formatInrMinor, formatShortTime } from '../../shared/utils/formatters';

@Component({
  selector: 'app-transaction-detail-page',
  standalone: true,
  imports: [
    FormsModule,
    RouterLink,
    LucideInfo,
    LucidePencil,
    LucideTriangleExclamationPoint,
    PageHeaderComponent,
    AppCardComponent,
  ],
  template: `
    <div class="page-shell">
      <app-page-header title="Transaction Details" backLink="/insights" />

      @if (tx(); as item) {
        <app-card [elevated]="true">
          <div class="hero">
            <span class="type-pill" [class.in]="item.txType === 'credit' || item.txType === 'refund'">
              {{ item.txType.replace('_', ' ') }}
            </span>
            <strong class="hero-amt">{{ inr(item.amountMinor) }}</strong>
            <span class="hero-merchant">{{ item.merchant }}</span>
          </div>
        </app-card>

        @if (item.isAmbiguous) {
          <div class="preview-banner warn-top">
            <svg lucideTriangleExclamationPoint [size]="18"></svg>
            <span>Heuristic confidence is {{ (item.confidence * 100).toFixed(0) }}%. Please verify this parsed entry.</span>
          </div>
        } @else {
          <div class="preview-banner warn-top">
            <svg lucideInfo [size]="18"></svg>
            <span>Parsed offline from SMS — not bank verified.</span>
          </div>
        }

        <app-card>
          <dl class="detail-grid">
            <dt>Bank</dt><dd>{{ item.bankName }}</dd>
            <dt>Account</dt><dd>••{{ item.accountLast4 }}</dd>
            <dt>Category</dt><dd>{{ item.categoryTag }}</dd>
            <dt>Reference</dt><dd>{{ item.referenceNo ?? '—' }}</dd>
            <dt>Balance</dt><dd>{{ item.balanceMinor ? inr(item.balanceMinor) : '—' }}</dd>
            <dt>Timestamp</dt><dd>{{ date(item.timestampMs) }} · {{ time(item.timestampMs) }}</dd>
            <dt>Edited</dt><dd>{{ item.isManualOverride ? 'Manual override' : 'Auto-parsed' }}</dd>
          </dl>
          <div class="btn-row">
            <button type="button" class="btn-primary" (click)="startEdit()">
              <svg lucidePencil [size]="15"></svg>
              Edit Details
            </button>
            <a class="btn-secondary" [routerLink]="['/conversations', item.conversationId]">
              Source SMS
            </a>
          </div>
        </app-card>

        @if (editing()) {
          <div class="sheet-backdrop" (click)="editing.set(false)" role="presentation">
            <div class="sheet-panel" (click)="$event.stopPropagation()" (keydown.escape)="editing.set(false)" role="dialog" aria-label="Edit transaction">
              <div class="sheet-header">
                <h2>Correct Transaction</h2>
              </div>
              <div class="field">
                <label for="tx-merch">Merchant</label>
                <input id="tx-merch" type="text" [(ngModel)]="editMerchant" />
              </div>
              <div class="field">
                <label for="tx-amt">Amount (INR)</label>
                <input id="tx-amt" type="number" step="0.01" [(ngModel)]="editAmount" />
              </div>
              <div class="field">
                <label for="tx-type">Type</label>
                <select id="tx-type" [(ngModel)]="editType">
                  <option value="debit">Debit</option>
                  <option value="credit">Credit</option>
                  <option value="refund">Refund</option>
                  <option value="bill_due">Bill Due</option>
                </select>
              </div>
              <div class="field">
                <label for="tx-cat">Category Tag</label>
                <input id="tx-cat" type="text" [(ngModel)]="editCategory" />
              </div>
              <div class="btn-row">
                <button type="button" class="btn-secondary" (click)="editing.set(false)">Cancel</button>
                <button type="button" class="btn-primary" (click)="save(item.id)">Save changes</button>
              </div>
            </div>
          </div>
        }
      } @else {
        <app-card>
          <p class="muted-note">Transaction not found.</p>
        </app-card>
      }
    </div>
  `,
  styles: `
    .hero { display: flex; flex-direction: column; align-items: center; padding: 12px 0; gap: 6px; }
    .type-pill { text-transform: uppercase; font-size: 10px; font-weight: 800; letter-spacing: 0.06em; padding: 4px 10px; border-radius: var(--radius-pill); background: var(--danger-soft); color: var(--danger); }
    .type-pill.in { background: var(--success-soft); color: var(--success); }
    .hero-amt { font-size: 2rem; font-weight: 800; letter-spacing: -0.02em; }
    .hero-merchant { font-size: var(--text-md); color: var(--text-secondary); font-weight: 600; }
    .warn-top { margin-top: 14px; }
    .detail-grid { display: grid; grid-template-columns: 100px 1fr; gap: 10px; margin: 0 0 18px; font-size: var(--text-sm); }
    .detail-grid dt { color: var(--text-muted); font-weight: 600; }
    .detail-grid dd { margin: 0; color: var(--text-primary); font-weight: 600; }
    .btn-row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  `,
})
export class TransactionDetailPageComponent {
  readonly id = input.required<string>();
  private readonly store = inject(SyntheticDataService);
  private readonly toast = inject(ToastService);

  readonly editing = signal(false);
  editMerchant = '';
  editAmount = 0;
  editType: TransactionType = 'debit';
  editCategory = '';

  readonly tx = computed(() => this.store.getTransaction(Number(this.id())));

  inr(minor: number): string {
    return formatInrMinor(minor);
  }
  date(ts: number): string {
    return formatDateHeader(ts);
  }
  time(ts: number): string {
    return formatShortTime(ts);
  }

  startEdit(): void {
    const item = this.tx();
    if (!item) return;
    this.editMerchant = item.merchant;
    this.editAmount = item.amountMinor / 100;
    this.editType = item.txType;
    this.editCategory = item.categoryTag;
    this.editing.set(true);
  }

  save(id: number): void {
    this.store.updateTransaction(id, {
      merchant: this.editMerchant.trim() || 'Unknown',
      amountMinor: Math.max(0, Math.round(Number(this.editAmount || 0) * 100)),
      txType: this.editType,
      categoryTag: this.editCategory.trim() || 'Other',
    });
    this.editing.set(false);
    this.toast.show('Transaction updated locally', 'success');
  }
}
