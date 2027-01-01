import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  LucideArrowLeft,
  LucideRefreshCw,
  LucideTrash,
} from '@lucide/angular';
import { Capacitor } from '@capacitor/core';
import { SmsSyncService } from '../../core/services/sms-sync.service';
import { ToastService } from '../../core/services/toast.service';
import { ConversationDao } from '../../data-access/dao/conversation.dao';
import { DatabaseService } from '../../data-access/database/database.service';
import { formatFullDateTime } from '../../shared/utils/formatters';

interface TrashRow {
  id: number;
  conversation_id: number;
  address: string;
  body: string;
  timestamp_ms: number;
  updated_at: number;
}

@Component({
  selector: 'app-trash-page',
  standalone: true,
  imports: [RouterLink, LucideArrowLeft, LucideRefreshCw, LucideTrash],
  template: `
    <div class="trash-shell">
      <header class="slate-header">
        <a class="back-btn" routerLink="/settings" aria-label="Back to settings">
          <svg lucideArrowLeft [size]="22"></svg>
        </a>
        <h1>Trash</h1>
        @if (items().length > 0) {
          <button type="button" class="hdr-txt-btn" (click)="emptyConfirmOpen.set(true)">
            Empty
          </button>
        }
      </header>

      <p class="hint">
        Messages deleted from conversations or via OTP auto-cleanup appear here so you can restore them safely.
      </p>

      @if (items().length === 0) {
        <div class="empty-box">
          <svg lucideTrash [size]="30" class="empty-ic"></svg>
          <p>{{ dbReady() ? 'Trash is empty.' : 'Trash is available on the Android device.' }}</p>
        </div>
      } @else {
        <div class="action-bar">
          <span class="count-txt">{{ items().length }} deleted message(s)</span>
          <button type="button" class="pill-btn" (click)="restoreAll()">Restore all</button>
        </div>

        <div class="flat-list">
          @for (item of items(); track item.id) {
            <div class="t-row">
              <div class="t-copy">
                <div class="t-sender">{{ item.address }}</div>
                <div class="t-body">{{ item.body }}</div>
                <div class="t-meta">Received {{ fullTime(item.timestamp_ms) }}</div>
              </div>
              <div class="t-actions">
                <button type="button" class="ic-btn ok" aria-label="Restore message" (click)="restoreOne(item)">
                  <svg lucideRefreshCw [size]="16"></svg>
                </button>
                <button type="button" class="ic-btn del" aria-label="Delete permanently" (click)="deleteForever(item)">
                  <svg lucideTrash [size]="16"></svg>
                </button>
              </div>
            </div>
          }
        </div>
      }

      @if (emptyConfirmOpen()) {
        <div class="sheet-backdrop" (click)="emptyConfirmOpen.set(false)" role="presentation">
          <div class="sheet-panel" (click)="$event.stopPropagation()" (keydown.escape)="emptyConfirmOpen.set(false)" role="dialog" aria-label="Empty trash">
            <h2>Empty Trash?</h2>
            <p class="muted-note">
              This permanently removes {{ items().length }} message(s) from SmartSMS Organizer's local database.
            </p>
            <div class="sheet-btns">
              <button type="button" class="btn-secondary" (click)="emptyConfirmOpen.set(false)">Cancel</button>
              <button type="button" class="btn-danger" (click)="emptyTrash()">Delete forever</button>
            </div>
          </div>
        </div>
      }
    </div>
  `,
  styles: `
    .trash-shell {
      min-height: 100%; max-width: 720px; margin: 0 auto;
      padding-bottom: calc(var(--bottom-nav-height) + var(--safe-bottom) + 24px);
      background: var(--bg-app); color: var(--text-primary);
    }
    .slate-header {
      position: sticky; top: 0; z-index: 10; display: flex; align-items: center; gap: 10px;
      padding: calc(var(--safe-top) + 12px) 12px 14px;
      background: var(--bg-header-slate); border-bottom: 1px solid var(--divider);
    }
    .slate-header h1 { flex: 1; margin: 0; font-size: 20px; font-weight: 400; }
    .back-btn { width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; color: var(--text-primary); text-decoration: none; }
    .hdr-txt-btn { border: none; background: transparent; color: var(--danger); font-size: 14px; font-weight: 600; padding: 6px 10px; cursor: pointer; }
    .hint { margin: 12px 20px 6px; font-size: 12px; color: var(--text-muted); line-height: 1.4; }
    .action-bar { display: flex; align-items: center; justify-content: space-between; padding: 8px 20px; border-bottom: 1px solid var(--divider); }
    .count-txt { font-size: 13px; color: var(--text-secondary); }
    .pill-btn { border: 1px solid var(--border-strong); background: transparent; color: var(--accent); border-radius: 9999px; padding: 5px 12px; font-size: 12px; font-weight: 600; cursor: pointer; }
    .flat-list { display: flex; flex-direction: column; }
    .t-row { display: flex; align-items: flex-start; gap: 12px; padding: 13px 20px; border-bottom: 1px solid var(--divider); }
    .t-copy { flex: 1; min-width: 0; }
    .t-sender { font-size: 14px; font-weight: 600; color: var(--text-primary); }
    .t-body { margin-top: 2px; font-size: 13px; color: var(--text-secondary); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    .t-meta { margin-top: 4px; font-size: 11px; color: var(--text-muted); }
    .t-actions { display: flex; gap: 6px; flex-shrink: 0; }
    .ic-btn { width: 34px; height: 34px; border-radius: 50%; border: 1px solid var(--divider); background: transparent; display: grid; place-items: center; cursor: pointer; }
    .ic-btn.ok { color: #10b981; }
    .ic-btn.del { color: var(--danger); }
    .empty-box { margin: 40px 20px; text-align: center; color: var(--text-muted); }
    .empty-ic { opacity: 0.5; margin-bottom: 8px; }
    .sheet-btns { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 14px; }
    .btn-danger { min-height: 42px; border-radius: 12px; border: none; background: var(--danger); color: #fff; font-weight: 600; cursor: pointer; }
  `,
})
export class TrashPageComponent implements OnInit {
  private readonly db = inject(DatabaseService);
  private readonly convDao = inject(ConversationDao);
  private readonly smsSync = inject(SmsSyncService);
  private readonly toast = inject(ToastService);

  readonly dbReady = signal(false);
  readonly items = signal<TrashRow[]>([]);
  readonly emptyConfirmOpen = signal(false);

  ngOnInit(): void {
    void this.loadTrash();
  }

  async loadTrash(): Promise<void> {
    const ready = this.db.status() === 'ready';
    this.dbReady.set(ready);
    if (!ready) return;
    const rows = await this.db.query<TrashRow>(
      `SELECT id, conversation_id, address, body, timestamp_ms, updated_at
       FROM sms_messages
       WHERE is_deleted_local = 1
       ORDER BY updated_at DESC
       LIMIT 200`
    );
    this.items.set(rows);
  }

  async restoreOne(item: TrashRow): Promise<void> {
    await this.smsSync.restoreDeletedMessage(item.id, item.conversation_id);
    this.items.update((list) => list.filter((x) => x.id !== item.id));
    this.toast.show('Message restored', 'success');
  }

  async restoreAll(): Promise<void> {
    if (this.db.status() !== 'ready') return;
    const convIds = new Set(this.items().map((i) => i.conversation_id));
    await this.db.run(
      'UPDATE sms_messages SET is_deleted_local = 0, updated_at = ? WHERE is_deleted_local = 1',
      [Date.now()]
    );
    for (const cid of convIds) {
      await this.convDao.recalculateStats(cid);
    }
    if (Capacitor.isNativePlatform()) {
      await this.smsSync.hydrateStoreFromDatabase();
    }
    this.items.set([]);
    this.toast.show('All messages restored', 'success');
  }

  async deleteForever(item: TrashRow): Promise<void> {
    if (this.db.status() !== 'ready') return;
    await this.db.run('DELETE FROM sms_messages WHERE id = ?', [item.id]);
    await this.convDao.recalculateStats(item.conversation_id);
    this.items.update((list) => list.filter((x) => x.id !== item.id));
    this.toast.show('Deleted permanently', 'info');
  }

  async emptyTrash(): Promise<void> {
    this.emptyConfirmOpen.set(false);
    if (this.db.status() !== 'ready') return;
    await this.db.run('DELETE FROM sms_messages WHERE is_deleted_local = 1');
    this.items.set([]);
    this.toast.show('Trash emptied', 'info');
  }

  fullTime(ts: number): string {
    return formatFullDateTime(ts);
  }
}
