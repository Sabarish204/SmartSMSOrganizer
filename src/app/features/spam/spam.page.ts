import { Component, computed, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { LucideBan, LucidePlus, LucideShieldExclamationPoint } from '@lucide/angular';
import { SyntheticDataService } from '../../core/services/synthetic-data.service';
import { ToastService } from '../../core/services/toast.service';
import { AppCardComponent } from '../../shared/components/app-card/app-card.component';
import { EmptyStateComponent } from '../../shared/components/empty-state/empty-state.component';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { SectionHeaderComponent } from '../../shared/components/section-header/section-header.component';
import { formatRelativeTime } from '../../shared/utils/formatters';

@Component({
  selector: 'app-spam-page',
  standalone: true,
  imports: [
    FormsModule,
    LucideBan,
    LucidePlus,
    LucideShieldExclamationPoint,
    PageHeaderComponent,
    SectionHeaderComponent,
    AppCardComponent,
    EmptyStateComponent,
  ],
  template: `
    <div class="page-shell">
      <app-page-header title="Spam & Blocked" subtitle="Blocked senders & flagged messages" backLink="/settings" />

      <div class="add-row">
        <input
          type="text"
          placeholder="Add sender ID or number to block..."
          [(ngModel)]="newSender"
          aria-label="Sender to block"
        />
        <button type="button" class="btn-primary" [disabled]="!newSender.trim()" (click)="addBlock()">
          <svg lucidePlus [size]="16"></svg>
          Block
        </button>
      </div>

      <app-section-header title="Blocked Senders" />
      <div class="list-stack">
        @for (item of store.blockedSenders(); track item.id) {
          <app-card>
            <div class="row">
              <div class="left">
                <svg lucideBan [size]="18" class="ban-ic"></svg>
                <div>
                  <div class="addr">{{ item.address }}</div>
                  <div class="muted-note">{{ item.reason }} · {{ relative(item.blockedAtMs) }}</div>
                </div>
              </div>
              <button type="button" class="chip" (click)="unblock(item.id, item.address)">Unblock</button>
            </div>
          </app-card>
        } @empty {
          <app-empty-state title="No blocked senders" description="Add any promotional or scam sender above.">
            <svg icon lucideShieldExclamationPoint [size]="28"></svg>
          </app-empty-state>
        }
      </div>

      <app-section-header title="Flagged Spam Messages" />
      <div class="list-stack">
        @for (msg of spamMessages(); track msg.id) {
          <app-card>
            <div class="addr">{{ msg.address }}</div>
            <p class="muted-note msg">{{ msg.body }}</p>
          </app-card>
        }
      </div>
    </div>
  `,
  styles: `
    .add-row { display: flex; gap: 8px; margin-bottom: 10px; }
    .add-row input { flex: 1; min-width: 0; min-height: 44px; padding: 0 12px; border-radius: var(--radius-pill); border: 1px solid var(--border-subtle); background: var(--bg-surface); color: var(--text-primary); font-size: var(--text-sm); outline: none; }
    .row { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
    .left { display: flex; align-items: center; gap: 10px; }
    .ban-ic { color: var(--danger); flex-shrink: 0; }
    .addr { font-size: var(--text-sm); font-weight: 700; color: var(--text-primary); }
    .msg { margin: 4px 0 0; }
  `,
})
export class SpamPageComponent {
  readonly store = inject(SyntheticDataService);
  private readonly toast = inject(ToastService);

  newSender = '';
  readonly spamMessages = computed(() =>
    this.store.messages().filter((m) => m.categoryId === 'spam')
  );

  relative(ts: number): string {
    return formatRelativeTime(ts);
  }

  addBlock(): void {
    this.store.blockSender(this.newSender, 'Blocked manually');
    this.toast.show(`Blocked ${this.newSender.trim()}`, 'warning');
    this.newSender = '';
  }

  unblock(id: number, address: string): void {
    this.store.unblockSender(id);
    this.toast.show(`Unblocked ${address}`, 'success');
  }
}
