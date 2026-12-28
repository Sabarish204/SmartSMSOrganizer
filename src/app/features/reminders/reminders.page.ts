import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  LucideBell,
  LucideCalendar,
  LucideCheck,
  LucideClock,
  LucidePlus,
  LucideTrash,
  LucideX,
} from '@lucide/angular';
import { ReminderType } from '../../core/models/sms.model';
import { SyntheticDataService } from '../../core/services/synthetic-data.service';
import { ToastService } from '../../core/services/toast.service';
import { AppCardComponent } from '../../shared/components/app-card/app-card.component';
import { EmptyStateComponent } from '../../shared/components/empty-state/empty-state.component';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { formatRelativeTime } from '../../shared/utils/formatters';

type ReminderFilter = 'upcoming' | 'completed' | 'all';

@Component({
  selector: 'app-reminders-page',
  standalone: true,
  imports: [
    FormsModule,
    LucidePlus,
    LucideBell,
    LucideCheck,
    LucideClock,
    LucideTrash,
    LucideCalendar,
    LucideX,
    PageHeaderComponent,
    AppCardComponent,
    EmptyStateComponent,
  ],
  template: `
    <div class="page-shell">
      <app-page-header title="Reminders" subtitle="Bills, travel & follow-ups" backLink="/home">
        <button actions type="button" class="icon-btn" aria-label="Add reminder" (click)="creating.set(true)">
          <svg lucidePlus [size]="20"></svg>
        </button>
      </app-page-header>

      <div class="chip-row">
        <button type="button" class="chip" [class.active]="filter() === 'upcoming'" (click)="filter.set('upcoming')">Upcoming</button>
        <button type="button" class="chip" [class.active]="filter() === 'completed'" (click)="filter.set('completed')">Completed</button>
        <button type="button" class="chip" [class.active]="filter() === 'all'" (click)="filter.set('all')">All</button>
      </div>

      @if (visible().length === 0) {
        <app-empty-state
          title="All caught up"
          description="Create a reminder manually or from any SMS message."
          actionLabel="New reminder"
          (action)="creating.set(true)"
        >
          <svg icon lucideBell [size]="28"></svg>
        </app-empty-state>
      } @else {
        <div class="list-stack">
          @for (rem of visible(); track rem.id) {
            <app-card>
              <div class="rem-top">
                <span class="type-tag">{{ rem.type }}</span>
                <span class="due-txt">
                  <svg lucideCalendar [size]="12"></svg>
                  {{ relative(rem.dueAtMs) }}
                  @if (rem.recurrence) { · {{ rem.recurrence }} }
                </span>
              </div>
              <h3 class="rem-title" [class.done]="rem.status === 'completed'">{{ rem.title }}</h3>
              <p class="muted-note rem-desc">{{ rem.description }}</p>
              <div class="rem-actions">
                <button type="button" class="act-btn" (click)="store.toggleReminderComplete(rem.id)">
                  <svg lucideCheck [size]="14"></svg>
                  {{ rem.status === 'completed' ? 'Reopen' : 'Done' }}
                </button>
                @if (rem.status !== 'completed') {
                  <button type="button" class="act-btn" (click)="snooze(rem.id)">
                    <svg lucideClock [size]="14"></svg>
                    Snooze +1h
                  </button>
                }
                <button type="button" class="act-btn danger" (click)="store.deleteReminder(rem.id)">
                  <svg lucideTrash [size]="14"></svg>
                  Delete
                </button>
              </div>
            </app-card>
          }
        </div>
      }

      @if (creating()) {
        <div class="sheet-backdrop" (click)="creating.set(false)" role="presentation">
          <div class="sheet-panel" (click)="$event.stopPropagation()" (keydown.escape)="creating.set(false)" role="dialog" aria-label="New reminder">
            <div class="sheet-header">
              <h2>New Reminder</h2>
              <button type="button" class="icon-btn" aria-label="Close" (click)="creating.set(false)">
                <svg lucideX [size]="18"></svg>
              </button>
            </div>
            <div class="field">
              <label for="rem-title">Title</label>
              <input id="rem-title" type="text" [(ngModel)]="newTitle" placeholder="e.g. Credit card bill due" />
            </div>
            <div class="field">
              <label for="rem-desc">Notes</label>
              <input id="rem-desc" type="text" [(ngModel)]="newDesc" placeholder="Optional details" />
            </div>
            <div class="field">
              <label for="rem-type">Type</label>
              <select id="rem-type" [(ngModel)]="newType">
                <option value="bill">Bill</option>
                <option value="travel">Travel</option>
                <option value="appointment">Appointment</option>
                <option value="custom">Custom</option>
              </select>
            </div>
            <div class="field">
              <label for="rem-rec">Recurrence</label>
              <select id="rem-rec" [(ngModel)]="newRecurrence">
                <option value="">One-time</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </select>
            </div>
            <button type="button" class="btn-primary full" [disabled]="!newTitle.trim()" (click)="create()">
              Save reminder
            </button>
          </div>
        </div>
      }
    </div>
  `,
  styles: `
    .rem-top { display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; }
    .type-tag { padding: 3px 9px; border-radius: var(--radius-pill); background: var(--warning-soft); color: var(--warning); font-size: 10px; font-weight: 800; text-transform: uppercase; }
    .due-txt { display: inline-flex; align-items: center; gap: 4px; font-size: 11px; color: var(--text-muted); }
    .rem-title { margin: 0; font-size: var(--text-md); font-weight: 700; color: var(--text-primary); }
    .rem-title.done { text-decoration: line-through; opacity: 0.6; }
    .rem-desc { margin: 4px 0 10px; }
    .rem-actions { display: flex; gap: 8px; flex-wrap: wrap; }
    .act-btn { display: inline-flex; align-items: center; gap: 5px; min-height: 34px; padding: 0 12px; border-radius: var(--radius-pill); border: 1px solid var(--border-subtle); background: var(--bg-surface-muted); color: var(--text-primary); font-size: var(--text-xs); font-weight: 600; cursor: pointer; }
    .act-btn.danger { color: var(--danger); }
    .full { width: 100%; }
  `,
})
export class RemindersPageComponent {
  readonly store = inject(SyntheticDataService);
  private readonly toast = inject(ToastService);

  readonly filter = signal<ReminderFilter>('upcoming');
  readonly creating = signal(false);

  newTitle = '';
  newDesc = '';
  newType: ReminderType = 'bill';
  newRecurrence: '' | 'daily' | 'weekly' | 'monthly' | 'yearly' = '';

  readonly visible = computed(() => {
    const f = this.filter();
    return this.store
      .reminders()
      .filter((r) => (f === 'upcoming' ? r.status !== 'completed' : f === 'completed' ? r.status === 'completed' : true))
      .sort((a, b) => a.dueAtMs - b.dueAtMs);
  });

  relative(ts: number): string {
    return formatRelativeTime(ts);
  }

  snooze(id: string): void {
    this.store.snoozeReminder(id, 3_600_000);
    this.toast.show('Reminder snoozed by 1 hour');
  }

  create(): void {
    if (!this.newTitle.trim()) return;
    this.store.addReminder({
      title: this.newTitle,
      description: this.newDesc || 'Scheduled locally',
      type: this.newType,
      dueAtMs: Date.now() + 24 * 3_600_000,
      recurrence: this.newRecurrence || undefined,
    });
    this.newTitle = '';
    this.newDesc = '';
    this.newRecurrence = '';
    this.creating.set(false);
    this.toast.show('Reminder added (preview)', 'success');
  }
}
