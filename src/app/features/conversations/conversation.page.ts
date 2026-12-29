import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Clipboard } from '@capacitor/clipboard';
import { Capacitor } from '@capacitor/core';
import {
  LucideArrowLeft,
  LucideBan,
  LucideBell,
  LucideCopy,
  LucideInfo,
  LucidePin,
  LucideSend,
  LucideStar,
  LucideTrash,
  LucideX,
} from '@lucide/angular';
import { CategoryId, MESSAGE_CATEGORIES } from '../../core/models/category.model';
import { SmsMessageItem } from '../../core/models/sms.model';
import { SMS_READER_PLUGIN } from '../../core/native/native-plugins';
import { HapticsService } from '../../core/services/haptics.service';
import { SyntheticDataService } from '../../core/services/synthetic-data.service';
import { ToastService } from '../../core/services/toast.service';
import { ConversationDao } from '../../data-access/dao/conversation.dao';
import { SmsMessageDao } from '../../data-access/dao/sms-message.dao';
import { DatabaseService } from '../../data-access/database/database.service';
import { CategoryBadgeComponent } from '../../shared/components/category-badge/category-badge.component';
import { formatDateHeader, formatFullDateTime, formatShortTime } from '../../shared/utils/formatters';

@Component({
  selector: 'app-conversation-page',
  standalone: true,
  imports: [
    FormsModule,
    RouterLink,
    LucideArrowLeft,
    LucidePin,
    LucideBan,
    LucideStar,
    LucideCopy,
    LucideBell,
    LucideInfo,
    LucideSend,
    LucideTrash,
    LucideX,
    CategoryBadgeComponent,
  ],
  template: `
    <div class="thread-shell">
      <header class="thread-header">
        <a class="icon-btn" routerLink="/messages" aria-label="Back to messages">
          <svg lucideArrowLeft [size]="19"></svg>
        </a>
        @if (conversation(); as conv) {
          <div class="avatar-circle small" [style.background]="conv.avatarColor">{{ conv.initials }}</div>
          <div class="hdr-meta">
            <h1 class="hdr-title">{{ conv.displayName }}</h1>
            <span class="hdr-sub">{{ conv.senderAddress }}</span>
          </div>
          <button type="button" class="icon-btn" aria-label="Toggle pin" (click)="store.togglePin(conv.id)">
            <svg lucidePin [size]="17" [class.accent-icon]="conv.isPinned"></svg>
          </button>
          <button type="button" class="icon-btn" aria-label="Block sender" (click)="blockSender(conv.senderAddress)">
            <svg lucideBan [size]="17"></svg>
          </button>
        } @else {
          <h1 class="hdr-title">Conversation not found</h1>
        }
      </header>

      <div class="messages-scroll">
        @for (msg of threadMessages(); track msg.id) {
          <div class="bubble-wrap" [class.outgoing]="msg.direction === 'outgoing'">
            <article
              class="bubble"
              [class.outgoing]="msg.direction === 'outgoing'"
              (pointerdown)="startLongPress(msg)"
              (pointerup)="cancelLongPress()"
              (pointercancel)="cancelLongPress()"
              (pointermove)="cancelLongPress()"
              (contextmenu)="onContextMenu($event, msg)"
            >
              <p class="msg-text">{{ msg.body }}</p>

              @if (msg.otpCode) {
                <button type="button" class="inline-action" (click)="copyText(msg.otpCode, 'OTP copied')">
                  <svg lucideCopy [size]="14"></svg>
                  Copy OTP {{ msg.otpCode }}
                </button>
              }
              @if (msg.transactionId) {
                <a class="inline-action" [routerLink]="['/transactions', msg.transactionId]">
                  <svg lucideInfo [size]="14"></svg>
                  View transaction details
                </a>
              }

              <div class="bubble-meta">
                <span>{{ fullDateTime(msg.timestampMs) }}</span>
                @if (msg.simLabel) {
                  <span>· {{ msg.simLabel }}</span>
                }
                @if (msg.direction === 'outgoing') {
                  <span>· {{ msg.status }}</span>
                }
              </div>
              <div class="bubble-actions">
                <button type="button" class="mini-act" aria-label="Star message" (click)="store.toggleStarMessage(msg.id)">
                  <svg lucideStar [size]="14" [class.starred]="msg.isStarred"></svg>
                </button>
                <button type="button" class="mini-act" aria-label="Create reminder" (click)="quickReminder(msg)">
                  <svg lucideBell [size]="14"></svg>
                </button>
                <button type="button" class="mini-act" aria-label="Message options" (click)="selectedMessage.set(msg)">
                  <svg lucideInfo [size]="14"></svg>
                </button>
                <button type="button" class="mini-act danger-act" aria-label="Delete message" (click)="deleteSingleMessage(msg)">
                  <svg lucideTrash [size]="14"></svg>
                </button>
              </div>
            </article>
          </div>
        }
      </div>

      @if (conversation(); as conv) {
        <footer class="composer">
          <button
            type="button"
            class="sim-toggle"
            (click)="selectedSim.set(selectedSim() === 0 ? 1 : 0)"
            aria-label="Switch outgoing SIM"
          >
            SIM {{ selectedSim() + 1 }}
          </button>
          <input
            type="text"
            placeholder="Type a message..."
            [ngModel]="draft()"
            (ngModelChange)="draft.set($event)"
            (keydown.enter)="send(conv.id)"
          />
          <button type="button" class="send-btn" [disabled]="!draft().trim()" aria-label="Send message" (click)="send(conv.id)">
            <svg lucideSend [size]="18"></svg>
          </button>
        </footer>
      }

      @if (selectedMessage(); as msg) {
        <div class="sheet-backdrop" (click)="selectedMessage.set(null)" role="presentation">
          <div class="sheet-panel" (click)="$event.stopPropagation()" (keydown.escape)="selectedMessage.set(null)" role="dialog" aria-label="Message options">
            <div class="sheet-header">
              <h2>Message Options</h2>
              <button type="button" class="icon-btn" aria-label="Close" (click)="selectedMessage.set(null)">
                <svg lucideX [size]="18"></svg>
              </button>
            </div>
            <dl class="meta-grid">
              <dt>Sender</dt><dd>{{ msg.address }}</dd>
              <dt>Received</dt><dd>{{ date(msg.timestampMs) }} · {{ time(msg.timestampMs) }}</dd>
              <dt>SIM Slot</dt><dd>{{ msg.simLabel ?? 'Unknown' }}</dd>
              <dt>Category</dt><dd><app-category-badge [category]="msg.categoryId" /></dd>
            </dl>
            <div class="field">
              <label for="cat-override">Reclassify message (manual override)</label>
              <select
                id="cat-override"
                [ngModel]="msg.categoryId"
                (ngModelChange)="changeCategory(msg.id, $event)"
              >
                @for (cat of assignableCategories; track cat.id) {
                  <option [value]="cat.id">{{ cat.label }}</option>
                }
              </select>
            </div>
            <div class="sheet-btn-stack">
              <button type="button" class="btn-secondary full-btn" (click)="copyText(msg.body, 'Message copied')">
                <svg lucideCopy [size]="15"></svg>
                Copy full message
              </button>
              <button type="button" class="btn-secondary full-btn" (click)="store.toggleStarMessage(msg.id)">
                <svg lucideStar [size]="15" [class.starred]="msg.isStarred"></svg>
                {{ msg.isStarred ? 'Unstar message' : 'Star message' }}
              </button>
              <button type="button" class="btn-danger-outline full-btn" (click)="deleteSingleMessage(msg)">
                <svg lucideTrash [size]="15"></svg>
                Delete message
              </button>
            </div>
          </div>
        </div>
      }
    </div>
  `,
  styles: `
    .thread-shell { display: flex; flex-direction: column; min-height: 100%; max-width: 720px; margin: 0 auto; background: var(--bg-app); padding-bottom: calc(var(--bottom-nav-height) + var(--safe-bottom)); }
    .thread-header {
      position: sticky; top: 0; z-index: 20;
      display: flex; align-items: center; gap: 10px;
      padding: calc(10px + var(--safe-top)) 14px 10px;
      background: var(--bg-header-slate);
      border-bottom: 1px solid var(--divider);
    }
    .avatar-circle.small { width: 38px; height: 38px; font-size: var(--text-xs); }
    .hdr-meta { flex: 1; min-width: 0; }
    .hdr-title { margin: 0; font-size: var(--text-md); font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .hdr-sub { font-size: 11px; color: var(--text-muted); }
    .accent-icon { color: var(--accent); }
    .messages-scroll { flex: 1; padding: 14px; display: flex; flex-direction: column; gap: 10px; }
    .bubble-wrap { display: flex; justify-content: flex-start; }
    .bubble-wrap.outgoing { justify-content: flex-end; }
    .bubble { max-width: 86%; padding: 11px 13px; border-radius: 18px 18px 18px 6px; background: var(--bg-surface-elevated); border: 1px solid var(--divider); user-select: none; -webkit-user-select: none; }
    .bubble.outgoing { border-radius: 18px 18px 6px 18px; background: var(--accent); border-color: var(--accent); color: #ffffff; }
    .msg-text { margin: 0; font-size: var(--text-sm); line-height: 1.48; white-space: pre-wrap; }
    .inline-action { display: inline-flex; align-items: center; gap: 6px; margin-top: 8px; padding: 6px 11px; border-radius: var(--radius-pill); border: none; background: var(--accent-soft); color: var(--accent); font-size: var(--text-xs); font-weight: 700; text-decoration: none; cursor: pointer; }
    .bubble.outgoing .inline-action { background: rgba(255, 255, 255, 0.2); color: #fff; }
    .bubble-meta { margin-top: 6px; font-size: 10px; color: var(--text-muted); display: flex; gap: 4px; }
    .bubble.outgoing .bubble-meta { color: rgba(255, 255, 255, 0.8); }
    .bubble-actions { display: flex; gap: 8px; margin-top: 6px; padding-top: 6px; border-top: 1px solid var(--divider); }
    .mini-act { border: none; background: transparent; color: var(--text-muted); padding: 4px; cursor: pointer; display: grid; place-items: center; }
    .mini-act.danger-act { color: var(--danger); margin-left: auto; }
    .bubble.outgoing .mini-act { color: rgba(255, 255, 255, 0.85); }
    .starred { color: var(--cat-reminders); fill: var(--cat-reminders); }
    .composer {
      position: sticky; bottom: calc(var(--bottom-nav-height) + var(--safe-bottom));
      display: flex; align-items: center; gap: 8px;
      padding: 10px 14px; background: var(--bg-nav);
      border-top: 1px solid var(--divider);
    }
    .sim-toggle { padding: 0 10px; min-height: 40px; border-radius: var(--radius-pill); border: 1px solid var(--border-subtle); background: var(--bg-surface-muted); color: var(--text-primary); font-size: 11px; font-weight: 700; cursor: pointer; flex-shrink: 0; }
    .composer input { flex: 1; min-width: 0; min-height: 42px; padding: 0 14px; border-radius: var(--radius-pill); border: 1px solid var(--border-subtle); background: var(--bg-surface); color: var(--text-primary); font-size: var(--text-sm); outline: none; }
    .send-btn { width: 42px; height: 42px; border-radius: 50%; border: none; background: var(--accent); color: #ffffff; display: grid; place-items: center; cursor: pointer; flex-shrink: 0; }
    .send-btn:disabled { opacity: 0.45; }
    .meta-grid { display: grid; grid-template-columns: 88px 1fr; gap: 8px 10px; margin: 0 0 14px; font-size: var(--text-sm); }
    .meta-grid dt { color: var(--text-muted); font-weight: 600; }
    .meta-grid dd { margin: 0; color: var(--text-primary); }
    .sheet-btn-stack { display: flex; flex-direction: column; gap: 8px; }
    .full-btn { width: 100%; }
  `,
})
export class ConversationPageComponent implements OnInit {
  readonly id = input.required<string>();
  readonly store = inject(SyntheticDataService);
  private readonly router = inject(Router);
  private readonly db = inject(DatabaseService);
  private readonly smsDao = inject(SmsMessageDao);
  private readonly convDao = inject(ConversationDao);
  private readonly reader = inject(SMS_READER_PLUGIN);
  private readonly toast = inject(ToastService);
  private readonly haptics = inject(HapticsService);

  readonly draft = signal('');
  readonly selectedSim = signal<0 | 1>(0);
  readonly selectedMessage = signal<SmsMessageItem | null>(null);
  readonly assignableCategories = MESSAGE_CATEGORIES.filter((c) => c.id !== 'all');
  private pressTimer: ReturnType<typeof setTimeout> | null = null;

  readonly convId = computed(() => Number(this.id()));
  readonly conversation = computed(() => this.store.getConversation(this.convId()));
  readonly threadMessages = computed(() => this.store.getMessagesForConversation(this.convId()));

  ngOnInit(): void {
    const conv = this.conversation();
    if (conv) {
      this.selectedSim.set(conv.defaultSimSlot);
      this.store.markConversationRead(conv.id);
    }
  }

  startLongPress(msg: SmsMessageItem): void {
    this.cancelLongPress();
    this.pressTimer = setTimeout(() => {
      void this.haptics.medium();
      this.selectedMessage.set(msg);
      this.pressTimer = null;
    }, 480);
  }

  cancelLongPress(): void {
    if (this.pressTimer) {
      clearTimeout(this.pressTimer);
      this.pressTimer = null;
    }
  }

  onContextMenu(event: Event, msg: SmsMessageItem): void {
    event.preventDefault();
    this.cancelLongPress();
    void this.haptics.medium();
    this.selectedMessage.set(msg);
  }

  time(ts: number): string {
    return formatShortTime(ts);
  }

  date(ts: number): string {
    return formatDateHeader(ts);
  }

  fullDateTime(ts: number): string {
    return formatFullDateTime(ts);
  }

  async send(conversationId: number): Promise<void> {
    if (!this.draft().trim()) return;
    this.store.sendSyntheticReply(conversationId, this.draft(), this.selectedSim());
    this.draft.set('');
    await this.haptics.light();
    this.toast.show('Reply added', 'success');
  }

  async copyText(text: string, label: string): Promise<void> {
    try {
      await Clipboard.write({ string: text });
    } catch {
      navigator.clipboard?.writeText(text).catch(() => undefined);
    }
    await this.haptics.light();
    this.toast.show(label, 'success');
  }

  async deleteSingleMessage(msg: SmsMessageItem): Promise<void> {
    this.selectedMessage.set(null);

    if (Capacitor.isNativePlatform() && this.db.status() === 'ready') {
      try {
        const row = await this.smsDao.findById(msg.id);
        if (row?.system_sms_id) {
          try {
            await this.reader.deleteMessage({ systemId: row.system_sms_id });
          } catch {
            // Non-default SMS app cannot delete from system provider; still remove locally.
          }
        }
        await this.db.run('DELETE FROM sms_messages WHERE id = ?', [msg.id]);
        await this.convDao.recalculateStats(msg.conversationId);
      } catch {
        // Proceed with removing from UI state.
      }
    }

    this.store.deleteMessage(msg.id);
    await this.haptics.medium();
    this.toast.show('Message deleted', 'info');

    if (this.threadMessages().length === 0) {
      void this.router.navigate(['/messages']);
    }
  }

  quickReminder(msg: SmsMessageItem): void {
    this.store.addReminder({
      title: `Follow up: ${msg.address}`,
      description: msg.body.slice(0, 80),
      type: msg.categoryId === 'bills' ? 'bill' : msg.categoryId === 'travel' ? 'travel' : 'custom',
      dueAtMs: Date.now() + 24 * 3_600_000,
      linkedMessageId: msg.id,
      linkedSender: msg.address,
    });
    this.toast.show('Reminder created from message', 'success');
  }

  changeCategory(messageId: number, categoryId: CategoryId): void {
    this.store.overrideMessageCategory(messageId, categoryId);
    const updated = this.store.messages().find((m) => m.id === messageId) ?? null;
    this.selectedMessage.set(updated);
    this.toast.show('Category updated manually', 'success');
  }

  blockSender(address: string): void {
    this.store.blockSender(address);
    this.toast.show(`Blocked ${address}`, 'warning');
  }
}
