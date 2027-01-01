import {
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  ViewChild,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Clipboard } from '@capacitor/clipboard';
import { Capacitor } from '@capacitor/core';
import {
  LucideArchive,
  LucideArrowDown,
  LucideArrowLeft,
  LucideBan,
  LucideBell,
  LucideCheck,
  LucideCheckCheck,
  LucideChevronDown,
  LucideChevronUp,
  LucideClock,
  LucideCopy,
  LucideEllipsisVertical,
  LucideFolderInput,
  LucideForward,
  LucideInfo,
  LucidePin,
  LucideSearch,
  LucideSend,
  LucideSquareCheck,
  LucideStar,
  LucideTrash,
  LucideUserPlus,
  LucideVolume2,
  LucideVolumeX,
  LucideX,
} from '@lucide/angular';
import { CategoryId, MESSAGE_CATEGORIES } from '../../core/models/category.model';
import { SmsMessageItem } from '../../core/models/sms.model';
import { SMS_READER_PLUGIN, SMS_SENDER_PLUGIN } from '../../core/native/native-plugins';
import type { DeviceContactItem, SimInfo } from '../../core/native/plugins.types';
import { HapticsService } from '../../core/services/haptics.service';
import { SmsSyncService } from '../../core/services/sms-sync.service';
import { SyntheticDataService } from '../../core/services/synthetic-data.service';
import { ToastService } from '../../core/services/toast.service';
import type { ScheduledSmsRow } from '../../data-access/models/db-entities';
import { ConversationDao } from '../../data-access/dao/conversation.dao';
import { SmsMessageDao } from '../../data-access/dao/sms-message.dao';
import { DatabaseService } from '../../data-access/database/database.service';
import { CategoryBadgeComponent } from '../../shared/components/category-badge/category-badge.component';
import {
  formatDateHeader,
  formatDayGroupLabel,
  formatShortTime,
} from '../../shared/utils/formatters';

interface MessageDateGroup {
  dateKey: string;
  label: string;
  messages: SmsMessageItem[];
}

const QUICK_REPLIES = [
  'Please call me later',
  'In a meeting, will call back',
  'On my way',
  'Got it, thanks!',
];

@Component({
  selector: 'app-conversation-page',
  standalone: true,
  imports: [
    FormsModule,
    RouterLink,
    LucideArrowDown,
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
    LucideForward,
    LucideSquareCheck,
    LucideEllipsisVertical,
    LucideArchive,
    LucideVolumeX,
    LucideVolume2,
    LucideFolderInput,
    LucideUserPlus,
    LucideCheck,
    LucideCheckCheck,
    LucideChevronDown,
    LucideChevronUp,
    LucideClock,
    LucideSearch,
    CategoryBadgeComponent,
  ],
  template: `
    <div class="thread-shell">
      @if (isSelecting()) {
        <header class="thread-header sel-bar" aria-label="Selected message actions">
          <button type="button" class="hdr-btn" aria-label="Cancel selection" (click)="clearSelection()">
            <svg lucideX [size]="21"></svg>
          </button>
          <span class="sel-count">{{ selectedIds().size }}</span>
          <div class="sel-actions">
            <button type="button" class="hdr-btn" aria-label="Select all messages" (click)="toggleSelectAll()">
              <svg lucideSquareCheck [size]="20" [class.accent-ic]="allSelected()"></svg>
            </button>
            <button type="button" class="hdr-btn" aria-label="Delete selected messages" (click)="deleteSelected()">
              <svg lucideTrash [size]="20"></svg>
            </button>
            <button type="button" class="hdr-btn" aria-label="Copy selected messages" (click)="copySelected()">
              <svg lucideCopy [size]="20"></svg>
            </button>
            <button type="button" class="hdr-btn" aria-label="Forward selected messages" (click)="forwardSelected()">
              <svg lucideForward [size]="20"></svg>
            </button>
            <button type="button" class="hdr-btn" aria-label="Star selected messages" (click)="starSelected()">
              <svg lucideStar [size]="20" [class.starred]="selectedAllStarred()"></svg>
            </button>
            @if (selectedIds().size === 1) {
              <button type="button" class="hdr-btn" aria-label="Message details" (click)="openDetailsForSelected()">
                <svg lucideInfo [size]="20"></svg>
              </button>
            }
          </div>
        </header>
      } @else {
        <header class="thread-header">
          <a class="hdr-btn" routerLink="/messages" aria-label="Back to messages">
            <svg lucideArrowLeft [size]="21"></svg>
          </a>
          @if (conversation(); as conv) {
            <div class="avatar-sm" [style.background]="conv.avatarColor">{{ conv.initials }}</div>
            <div class="hdr-meta">
              <h1 class="hdr-title">{{ conv.displayName }}</h1>
              <span class="hdr-sub">{{ conv.senderAddress }}</span>
            </div>
            <button
              type="button"
              class="hdr-btn"
              aria-label="Search in conversation"
              (click)="toggleThreadSearch()"
            >
              <svg lucideSearch [size]="20"></svg>
            </button>
            <button
              type="button"
              class="hdr-btn"
              aria-label="Conversation options"
              (click)="menuOpen.set(!menuOpen())"
            >
              <svg lucideEllipsisVertical [size]="21"></svg>
            </button>
          } @else {
            <h1 class="hdr-title">Conversation not found</h1>
          }
        </header>
      }

      @if (threadSearchOpen()) {
        <div class="thread-search-bar" role="search">
          <input
            type="search"
            placeholder="Find in chat..."
            aria-label="Search messages in this chat"
            [value]="threadSearchQuery()"
            (input)="onThreadSearchInput($event)"
          />
          @if (threadSearchQuery().trim().length > 0) {
            <span class="search-cnt">
              {{ searchMatchIds().length > 0 ? (searchMatchIdx() + 1) + '/' + searchMatchIds().length : '0' }}
            </span>
            <button type="button" class="hdr-btn sm" aria-label="Previous match" (click)="stepSearchMatch(-1)">
              <svg lucideChevronUp [size]="18"></svg>
            </button>
            <button type="button" class="hdr-btn sm" aria-label="Next match" (click)="stepSearchMatch(1)">
              <svg lucideChevronDown [size]="18"></svg>
            </button>
          }
          <button type="button" class="hdr-btn sm" aria-label="Close search" (click)="toggleThreadSearch()">
            <svg lucideX [size]="18"></svg>
          </button>
        </div>
      }

      @if (menuOpen() && conversation(); as conv) {
        <div class="menu-backdrop" (click)="menuOpen.set(false)" role="presentation"></div>
        <div class="overflow-menu" role="menu">
          <button type="button" class="menu-item" (click)="openMoveCategory()">
            <svg lucideFolderInput [size]="18" class="m-ic"></svg>
            <span>Move to</span>
          </button>
          <button type="button" class="menu-item" (click)="togglePinChat(conv.id)">
            <svg lucidePin [size]="18" class="m-ic"></svg>
            <span>{{ conv.isPinned ? 'Unpin chat' : 'Pin chat' }}</span>
          </button>
          <button type="button" class="menu-item" (click)="toggleMuteChat(conv.id)">
            @if (conv.isMuted) {
              <svg lucideVolume2 [size]="18" class="m-ic"></svg>
              <span>Unmute Sender</span>
            } @else {
              <svg lucideVolumeX [size]="18" class="m-ic"></svg>
              <span>Mute Sender</span>
            }
          </button>
          <button type="button" class="menu-item" (click)="deleteChat(conv.id)">
            <svg lucideTrash [size]="18" class="m-ic"></svg>
            <span>Delete Chat</span>
          </button>
          <button type="button" class="menu-item" (click)="toggleQuickReplies()">
            <svg lucideCheckCheck [size]="18" class="m-ic"></svg>
            <span>{{ showQuickReplies() ? 'Hide Quick Replies' : 'Quick Replies' }}</span>
          </button>
          <button type="button" class="menu-item" (click)="openAttachContact()">
            <svg lucideUserPlus [size]="18" class="m-ic"></svg>
            <span>Attach Contact</span>
          </button>
          <button type="button" class="menu-item" (click)="selectAllFromMenu()">
            <svg lucideSquareCheck [size]="18" class="m-ic"></svg>
            <span>Select All</span>
          </button>
          <button type="button" class="menu-item" (click)="blockSender(conv.senderAddress)">
            <svg lucideBan [size]="18" class="m-ic"></svg>
            <span>Block Sender</span>
          </button>
          <button type="button" class="menu-item" (click)="toggleArchiveChat(conv.id)">
            <svg lucideArchive [size]="18" class="m-ic"></svg>
            <span>{{ conv.isArchived ? 'Unarchive' : 'Archive' }}</span>
          </button>
        </div>
      }

      <div #messagesScroll class="messages-scroll" (scroll)="onMessagesScroll()">
        @if (hasOlderMessages()) {
          <button
            type="button"
            class="load-older-btn"
            [disabled]="loadingOlder()"
            (click)="loadOlderMessages()"
          >
            {{ loadingOlder() ? 'Loading older messages…' : 'Load older messages (' + olderRemaining() + ' more)' }}
          </button>
        }
        @for (group of groupedMessages(); track group.dateKey) {
          <div class="date-pill" role="separator">{{ group.label }}</div>
          @for (msg of group.messages; track msg.id) {
            <div
              class="msg-row"
              [attr.id]="'msg-' + msg.id"
              [class.outgoing]="msg.direction === 'outgoing'"
              [class.selected]="selectedIds().has(msg.id)"
              [class.search-hit]="activeSearchMatchId() === msg.id"
              (click)="onBubbleTap(msg)"
              (keydown.enter)="onBubbleTap(msg)"
              (pointerdown)="startLongPress(msg)"
              (pointerup)="cancelLongPress()"
              (pointercancel)="cancelLongPress()"
              (pointermove)="cancelLongPress()"
              (contextmenu)="onContextMenu($event, msg)"
              role="presentation"
            >
              <article class="bubble" [class.outgoing]="msg.direction === 'outgoing'">
                <p class="msg-text">{{ msg.body }}</p>

                @if (!isSelecting() && msg.otpCode) {
                  <button
                    type="button"
                    class="inline-action"
                    (click)="$event.stopPropagation(); copyText(msg.otpCode, 'OTP copied')"
                  >
                    <svg lucideCopy [size]="13"></svg>
                    Copy OTP {{ msg.otpCode }}
                  </button>
                }
                @if (!isSelecting() && msg.transactionId) {
                  <a
                    class="inline-action"
                    [routerLink]="['/transactions', msg.transactionId]"
                    (click)="$event.stopPropagation()"
                  >
                    <svg lucideInfo [size]="13"></svg>
                    View transaction details
                  </a>
                }

                <div class="bubble-meta">
                  @if (msg.isStarred) {
                    <svg lucideStar [size]="11" class="starred"></svg>
                  }
                  <span>{{ time(msg.timestampMs) }}</span>
                  @if (msg.direction === 'outgoing') {
                    <svg lucideCheck [size]="12" class="sent-tick"></svg>
                  }
                </div>
              </article>

              @if (isSelecting()) {
                <span class="sel-check" [class.checked]="selectedIds().has(msg.id)" aria-hidden="true">
                  @if (selectedIds().has(msg.id)) {
                    <svg lucideCheck [size]="13" [strokeWidth]="2.8"></svg>
                  }
                </span>
              }
            </div>
          }
        }
      </div>

      @if (showScrollDown()) {
        <button
          type="button"
          class="anchor-down-btn"
          aria-label="Scroll to latest message"
          (click)="scrollToBottom(true)"
        >
          <svg lucideArrowDown [size]="19" [strokeWidth]="2.1"></svg>
        </button>
      }

      @if (conversation(); as conv) {
        <footer class="composer-dock">
          @if (scheduledItems().length > 0) {
            <div class="sched-banner" role="status">
              <svg lucideClock [size]="14"></svg>
              <span class="sched-txt">
                Scheduled ({{ scheduledItems().length }}): {{ scheduledItems()[0].body }} · {{ formatSched(scheduledItems()[0].scheduled_at_ms) }}
              </span>
              <button type="button" class="sched-cancel" (click)="cancelScheduled(scheduledItems()[0].id)">Cancel</button>
            </div>
          }
          @if (showQuickReplies() && !isSelecting()) {
            <div class="quick-row" aria-label="Quick replies">
              @for (reply of quickReplies; track reply) {
                <button type="button" class="qr-pill" (click)="useQuickReply(reply)">
                  {{ reply }}
                </button>
              }
            </div>
          }
          <div class="composer">
            <button
              type="button"
              class="sim-toggle"
              (click)="cycleSim()"
              aria-label="Switch outgoing SIM"
            >
              SIM {{ selectedSim() + 1 }}
            </button>
            <input
              type="text"
              placeholder="Message..."
              aria-label="Reply message"
              [ngModel]="draft()"
              (ngModelChange)="onDraftChange($event)"
              (keydown.enter)="send(conv.id, conv.senderAddress)"
            />
            <button
              type="button"
              class="sched-btn"
              [disabled]="!draft().trim() || isSending()"
              aria-label="Schedule message"
              (click)="openScheduleModal()"
            >
              <svg lucideClock [size]="17"></svg>
            </button>
            <button
              type="button"
              class="send-btn"
              [disabled]="!draft().trim() || isSending()"
              aria-label="Send message"
              (click)="send(conv.id, conv.senderAddress)"
            >
              <svg lucideSend [size]="18"></svg>
            </button>
          </div>
        </footer>
      }

      @if (detailsMessage(); as msg) {
        <div class="sheet-backdrop" (click)="detailsMessage.set(null)" role="presentation">
          <div
            class="sheet-panel"
            (click)="$event.stopPropagation()"
            (keydown.escape)="detailsMessage.set(null)"
            role="dialog"
            aria-label="Message options"
          >
            <div class="sheet-header">
              <h2>Message Details</h2>
              <button type="button" class="hdr-btn" aria-label="Close" (click)="detailsMessage.set(null)">
                <svg lucideX [size]="18"></svg>
              </button>
            </div>
            <dl class="meta-grid">
              <dt>Sender</dt><dd>{{ msg.address }}</dd>
              <dt>Date &amp; Time</dt><dd>{{ date(msg.timestampMs) }} · {{ time(msg.timestampMs) }}</dd>
              <dt>SIM Slot</dt><dd>{{ msg.simLabel ?? 'Unknown' }}</dd>
              <dt>Category</dt><dd><app-category-badge [category]="msg.categoryId" /></dd>
            </dl>
            <div class="field">
              <label for="cat-override">Reclassify message</label>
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
                Copy
              </button>
              <button type="button" class="btn-secondary full-btn" (click)="forwardText(msg.body)">
                <svg lucideForward [size]="15"></svg>
                Forward
              </button>
              <button type="button" class="btn-secondary full-btn" (click)="quickReminder(msg)">
                <svg lucideBell [size]="15"></svg>
                Create reminder
              </button>
              <button type="button" class="btn-secondary full-btn" (click)="toggleStarSingle(msg)">
                <svg lucideStar [size]="15" [class.starred]="msg.isStarred"></svg>
                {{ msg.isStarred ? 'Unstar' : 'Star' }}
              </button>
              <button type="button" class="btn-danger-outline full-btn" (click)="deleteSingleMessage(msg)">
                <svg lucideTrash [size]="15"></svg>
                Delete
              </button>
            </div>
          </div>
        </div>
      }

      @if (moveCatOpen() && conversation(); as conv) {
        <div class="sheet-backdrop" (click)="moveCatOpen.set(false)" role="presentation">
          <div
            class="sheet-panel"
            (click)="$event.stopPropagation()"
            (keydown.escape)="moveCatOpen.set(false)"
            role="dialog"
            aria-label="Move conversation to category"
          >
            <div class="sheet-header">
              <h2>Move chat to</h2>
              <button type="button" class="hdr-btn" aria-label="Close" (click)="moveCatOpen.set(false)">
                <svg lucideX [size]="18"></svg>
              </button>
            </div>
            <div class="cat-grid">
              @for (cat of assignableCategories; track cat.id) {
                <button
                  type="button"
                  class="cat-pill"
                  [class.active]="conv.primaryCategoryId === cat.id"
                  (click)="moveConversationTo(conv.id, cat.id)"
                >
                  {{ cat.label }}
                </button>
              }
            </div>
          </div>
        </div>
      }

      @if (contactSheetOpen()) {
        <div class="sheet-backdrop" (click)="contactSheetOpen.set(false)" role="presentation">
          <div
            class="sheet-panel contact-modal"
            (click)="$event.stopPropagation()"
            (keydown.escape)="contactSheetOpen.set(false)"
            role="dialog"
            aria-label="Attach contact"
          >
            <div class="sheet-header">
              <h2>Attach contact</h2>
              <button type="button" class="hdr-btn" aria-label="Close" (click)="contactSheetOpen.set(false)">
                <svg lucideX [size]="18"></svg>
              </button>
            </div>
            <div class="field">
              <label for="threadContactSearch">Search contacts</label>
              <input
                id="threadContactSearch"
                type="search"
                placeholder="Name or number"
                [ngModel]="contactQuery()"
                (ngModelChange)="contactQuery.set($event)"
              />
            </div>
            <div class="contact-scroll">
              @for (c of filteredContacts(); track c.id) {
                <button type="button" class="contact-item" (click)="insertContactDraft(c)">
                  <strong>{{ c.displayName }}</strong>
                  <span>{{ c.phoneNumber }}</span>
                </button>
              } @empty {
                <p class="empty-note">No contacts available. Check Contacts permission in Settings.</p>
              }
            </div>
          </div>
        </div>
      }

      @if (scheduleSheetOpen() && conversation(); as conv) {
        <div class="sheet-backdrop" (click)="scheduleSheetOpen.set(false)" role="presentation">
          <div
            class="sheet-panel"
            (click)="$event.stopPropagation()"
            (keydown.escape)="scheduleSheetOpen.set(false)"
            role="dialog"
            aria-label="Schedule message"
          >
            <div class="sheet-header">
              <h2>Schedule message</h2>
              <button type="button" class="hdr-btn" aria-label="Close" (click)="scheduleSheetOpen.set(false)">
                <svg lucideX [size]="18"></svg>
              </button>
            </div>
            <div class="sheet-btn-stack">
              <button type="button" class="btn-secondary full-btn" (click)="schedulePreset(conv.id, conv.senderAddress, '1h')">In 1 hour</button>
              <button type="button" class="btn-secondary full-btn" (click)="schedulePreset(conv.id, conv.senderAddress, 'tonight')">Tonight, 8:00 PM</button>
              <button type="button" class="btn-secondary full-btn" (click)="schedulePreset(conv.id, conv.senderAddress, 'tomorrow')">Tomorrow, 9:00 AM</button>
            </div>
            <div class="field sched-custom">
              <label for="schedDateTime">Custom date &amp; time</label>
              <input id="schedDateTime" type="datetime-local" [ngModel]="scheduleCustom()" (ngModelChange)="scheduleCustom.set($event)" />
            </div>
            <button type="button" class="btn-primary full-btn" (click)="schedulePreset(conv.id, conv.senderAddress, 'custom')">
              Schedule Send
            </button>
          </div>
        </div>
      }
    </div>
  `,
  styles: `
    .thread-shell { position: fixed; inset: 0; display: flex; flex-direction: column; max-width: 720px; margin: 0 auto; background: var(--bg-app); color: var(--text-primary); overflow: hidden; }
    .thread-header { display: flex; align-items: center; gap: 8px; padding: calc(8px + var(--safe-top)) 10px 8px; background: var(--bg-header-slate); border-bottom: 1px solid var(--divider); flex-shrink: 0; min-height: calc(56px + var(--safe-top)); }
    .hdr-btn { width: 38px; height: 38px; border-radius: 50%; border: none; background: transparent; color: var(--text-primary); display: grid; place-items: center; text-decoration: none; cursor: pointer; flex-shrink: 0; }
    .sel-count { flex: 1; font-size: 19px; font-weight: 500; padding-left: 4px; }
    .sel-actions { display: flex; align-items: center; gap: 2px; }
    .accent-ic { color: var(--accent); }
    .avatar-sm { width: 36px; height: 36px; border-radius: 50%; display: grid; place-items: center; color: #fff; font-size: 13px; font-weight: 600; flex-shrink: 0; }
    .hdr-meta { flex: 1; min-width: 0; }
    .hdr-title { margin: 0; font-size: 17px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .hdr-sub { font-size: 11px; color: var(--text-secondary); }
    .menu-backdrop { position: fixed; inset: 0; z-index: 55; }
    .overflow-menu { position: fixed; top: calc(var(--safe-top) + 48px); right: 10px; z-index: 60; width: 224px; padding: 6px 0; border-radius: 8px; background: #262830; box-shadow: 0 12px 32px rgba(0,0,0,.6); display: flex; flex-direction: column; max-height: 70vh; overflow-y: auto; }
    :host-context([data-theme='light']) .overflow-menu { background: #fff; border: 1px solid var(--border-subtle); }
    .menu-item { display: flex; align-items: center; gap: 14px; width: 100%; min-height: 44px; padding: 0 16px; border: none; background: transparent; color: var(--text-primary); font-size: 15px; text-align: left; cursor: pointer; }
    .m-ic { color: var(--text-secondary); flex-shrink: 0; }
    .messages-scroll { flex: 1; min-height: 0; overflow-y: auto; -webkit-overflow-scrolling: touch; touch-action: pan-y; overscroll-behavior-y: contain; padding: 12px 14px; display: flex; flex-direction: column; gap: 8px; }
    .date-pill { align-self: center; margin: 8px 0 4px; font-size: 12px; color: var(--text-secondary); font-weight: 500; }
    .msg-row { display: flex; align-items: center; justify-content: flex-start; gap: 10px; }
    .msg-row.outgoing { justify-content: flex-end; }
    .bubble { max-width: 82%; padding: 9px 13px 7px; border-radius: 14px 14px 14px 4px; background: #1c1d21; border: 1px solid rgba(255,255,255,.04); user-select: none; -webkit-user-select: none; }
    :host-context([data-theme='light']) .bubble { background: #f1f5f9; border-color: var(--divider); }
    .bubble.outgoing { border-radius: 14px 14px 4px 14px; background: #262c44; border-color: rgba(116,133,199,.25); color: #f8fafc; }
    :host-context([data-theme='light']) .bubble.outgoing { background: var(--accent); color: #fff; }
    .msg-row.selected .bubble { outline: 1.5px solid var(--accent); }
    .msg-text { margin: 0; font-size: 15px; line-height: 1.42; white-space: pre-wrap; word-break: break-word; }
    .inline-action { display: inline-flex; align-items: center; gap: 5px; margin-top: 7px; padding: 5px 10px; border-radius: 9999px; border: none; background: rgba(116,133,199,.22); color: #b9c5f6; font-size: 12px; font-weight: 600; text-decoration: none; cursor: pointer; }
    .bubble-meta { margin-top: 4px; font-size: 11px; color: var(--text-secondary); display: flex; align-items: center; justify-content: flex-end; gap: 4px; }
    .bubble.outgoing .bubble-meta { color: rgba(255,255,255,.68); }
    .sent-tick { opacity: 0.8; }
    .starred { color: var(--cat-reminders); fill: var(--cat-reminders); }
    .sel-check { width: 22px; height: 22px; border-radius: 6px; border: 1.8px solid var(--text-secondary); display: grid; place-items: center; flex-shrink: 0; }
    .sel-check.checked { background: var(--accent); border-color: var(--accent); color: #0b0e18; }
    .anchor-down-btn { position: absolute; right: 16px; bottom: calc(108px + var(--safe-bottom)); z-index: 25; width: 40px; height: 40px; border-radius: 50%; border: 1px solid rgba(116,133,199,.45); background: #232736; color: #e8eefc; display: grid; place-items: center; box-shadow: 0 6px 18px rgba(0,0,0,.5); cursor: pointer; }
    .composer-dock { flex-shrink: 0; background: #141519; border-top: 1px solid var(--divider); padding-bottom: var(--safe-bottom); }
    .quick-row { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; padding: 8px 12px 2px; }
    .quick-row::-webkit-scrollbar { display: none; }
    .qr-pill { padding: 6px 14px; border-radius: 9999px; border: 1px solid rgba(255,255,255,.22); background: transparent; color: var(--text-primary); font-size: 13px; white-space: nowrap; flex-shrink: 0; cursor: pointer; }
    .composer { display: flex; align-items: center; gap: 8px; padding: 8px 10px 10px; }
    .sim-toggle { padding: 0 9px; min-height: 36px; border-radius: 9999px; border: 1px solid var(--border-strong); background: transparent; color: var(--accent); font-size: 11px; font-weight: 700; cursor: pointer; flex-shrink: 0; }
    .composer input { flex: 1; min-width: 0; min-height: 40px; padding: 0 12px; border-radius: 9999px; border: 1px solid var(--divider); background: var(--bg-app); color: var(--text-primary); font-size: 15px; outline: none; }
    .send-btn { width: 40px; height: 40px; border-radius: 50%; border: none; background: var(--accent); color: #fff; display: grid; place-items: center; cursor: pointer; flex-shrink: 0; }
    .send-btn:disabled { opacity: 0.35; }
    .meta-grid { display: grid; grid-template-columns: 88px 1fr; gap: 8px 10px; margin: 0 0 14px; font-size: 14px; }
    .meta-grid dt { color: var(--text-secondary); font-weight: 600; }
    .meta-grid dd { margin: 0; color: var(--text-primary); }
    .sheet-btn-stack { display: flex; flex-direction: column; gap: 8px; }
    .full-btn { width: 100%; }
    .cat-grid { display: flex; flex-wrap: wrap; gap: 8px; }
    .cat-pill { padding: 8px 14px; border-radius: 9999px; border: 1px solid var(--border-strong); background: transparent; color: var(--text-primary); font-size: 13px; cursor: pointer; }
    .cat-pill.active { background: var(--accent); border-color: var(--accent); color: #fff; font-weight: 600; }
    .contact-modal { max-height: 75vh; display: flex; flex-direction: column; overflow: hidden; }
    .contact-scroll { flex: 1; min-height: 0; overflow-y: auto; -webkit-overflow-scrolling: touch; display: flex; flex-direction: column; gap: 4px; }
    .contact-item { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; width: 100%; padding: 10px 8px; border: none; border-bottom: 1px solid var(--divider); background: transparent; color: var(--text-primary); text-align: left; cursor: pointer; }
    .contact-item span, .empty-note { font-size: 12px; color: var(--text-secondary); }
    .load-older-btn { align-self: center; margin: 6px 0 8px; padding: 6px 14px; border-radius: 9999px; border: 1px solid var(--border-strong); background: transparent; color: var(--accent); font-size: 12px; font-weight: 600; cursor: pointer; }
    .hdr-btn.sm { width: 32px; height: 32px; }
    .thread-search-bar { display: flex; align-items: center; gap: 6px; padding: 6px 10px; background: var(--bg-header-slate); border-bottom: 1px solid var(--divider); flex-shrink: 0; }
    .thread-search-bar input { flex: 1; min-width: 0; height: 34px; padding: 0 12px; border-radius: 9999px; border: 1px solid var(--divider); background: var(--bg-app); color: var(--text-primary); font-size: 14px; outline: none; }
    .search-cnt { font-size: 12px; color: var(--text-secondary); white-space: nowrap; }
    .msg-row.search-hit .bubble { outline: 2px solid #f59e0b; }
    .sched-banner { display: flex; align-items: center; gap: 8px; padding: 6px 12px; background: rgba(116,133,199,.14); color: var(--accent); font-size: 12px; }
    .sched-txt { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .sched-cancel { border: none; background: transparent; color: var(--danger); font-size: 12px; font-weight: 700; cursor: pointer; }
    .sched-custom { margin: 12px 0; }
    .sched-btn { width: 36px; height: 36px; border-radius: 50%; border: 1px solid var(--border-strong); background: transparent; color: var(--text-secondary); display: grid; place-items: center; cursor: pointer; flex-shrink: 0; }
    .sched-btn:disabled { opacity: 0.35; }
  `,
})
export class ConversationPageComponent implements OnInit, OnDestroy {
  @ViewChild('messagesScroll') private messagesScroll?: ElementRef<HTMLElement>;

  readonly id = input.required<string>();
  readonly store = inject(SyntheticDataService);
  private readonly router = inject(Router);
  private readonly db = inject(DatabaseService);
  private readonly smsDao = inject(SmsMessageDao);
  private readonly convDao = inject(ConversationDao);
  private readonly reader = inject(SMS_READER_PLUGIN);
  private readonly sender = inject(SMS_SENDER_PLUGIN);
  private readonly smsSync = inject(SmsSyncService);
  private readonly toast = inject(ToastService);
  private readonly haptics = inject(HapticsService);

  readonly draft = signal('');
  readonly selectedSim = signal<0 | 1>(0);
  readonly availableSims = signal<SimInfo[]>([]);
  readonly isSending = signal(false);

  readonly selectedIds = signal<Set<number>>(new Set());
  readonly isSelecting = computed(() => this.selectedIds().size > 0);
  readonly detailsMessage = signal<SmsMessageItem | null>(null);
  readonly menuOpen = signal(false);
  readonly moveCatOpen = signal(false);
  readonly showQuickReplies = signal(true);
  readonly showScrollDown = signal(false);

  readonly contactSheetOpen = signal(false);
  readonly contactQuery = signal('');
  readonly contacts = signal<DeviceContactItem[]>([]);

  readonly quickReplies = QUICK_REPLIES;
  readonly assignableCategories = MESSAGE_CATEGORIES.filter((c) => c.id !== 'all');
  private pressTimer: ReturnType<typeof setTimeout> | null = null;
  private longPressTriggered = false;

  private readonly threadPageSize = 200;
  private readonly dbMessages = signal<SmsMessageItem[] | null>(null);
  private readonly dbTotalCount = signal(0);
  private readonly deletedIds = signal<Set<number>>(new Set());
  readonly loadingOlder = signal(false);

  readonly threadSearchOpen = signal(false);
  readonly threadSearchQuery = signal('');
  readonly searchMatchIds = signal<number[]>([]);
  readonly searchMatchIdx = signal(0);
  readonly activeSearchMatchId = computed(() => {
    const ids = this.searchMatchIds();
    return ids.length > 0 ? ids[this.searchMatchIdx()] ?? null : null;
  });

  readonly scheduleSheetOpen = signal(false);
  readonly scheduleCustom = signal(new Date(Date.now() + 3_600_000).toISOString().slice(0, 16));
  readonly scheduledItems = signal<ScheduledSmsRow[]>([]);
  private draftTimer: ReturnType<typeof setTimeout> | null = null;
  private searchTimer: ReturnType<typeof setTimeout> | null = null;

  readonly convId = computed(() => Number(this.id()));
  readonly conversation = computed(() => this.store.getConversation(this.convId()));
  readonly threadMessages = computed(() => {
    const dbList = this.dbMessages();
    const deleted = this.deletedIds();
    const live = this.store.getMessagesForConversation(this.convId());
    if (dbList === null) {
      return deleted.size === 0 ? live : live.filter((m) => !deleted.has(m.id));
    }
    const byId = new Map<number, SmsMessageItem>();
    for (const m of dbList) {
      if (!deleted.has(m.id)) byId.set(m.id, m);
    }
    // Merge any newer/updated in-memory messages (e.g. just received or sent while thread is open).
    for (const m of live) {
      if (!deleted.has(m.id)) byId.set(m.id, m);
    }
    return Array.from(byId.values()).sort((a, b) => a.timestampMs - b.timestampMs || a.id - b.id);
  });
  readonly hasOlderMessages = computed(() => {
    const dbList = this.dbMessages();
    return dbList !== null && dbList.length < this.dbTotalCount();
  });
  readonly olderRemaining = computed(() => {
    const dbList = this.dbMessages();
    if (dbList === null) return 0;
    return Math.max(0, this.dbTotalCount() - dbList.length);
  });

  readonly groupedMessages = computed<MessageDateGroup[]>(() => {
    const groups: MessageDateGroup[] = [];
    for (const msg of this.threadMessages()) {
      const d = new Date(msg.timestampMs);
      const dateKey = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
      const prev = groups[groups.length - 1];
      if (prev && prev.dateKey === dateKey) {
        prev.messages.push(msg);
      } else {
        groups.push({
          dateKey,
          label: formatDayGroupLabel(msg.timestampMs),
          messages: [msg],
        });
      }
    }
    return groups;
  });

  readonly allSelected = computed(() => {
    const total = this.threadMessages().length;
    return total > 0 && this.selectedIds().size === total;
  });

  readonly selectedAllStarred = computed(() => {
    const sel = this.selectedMessagesList();
    return sel.length > 0 && sel.every((m) => m.isStarred);
  });

  readonly filteredContacts = computed(() => {
    const q = this.contactQuery().trim().toLowerCase();
    const list = this.contacts();
    if (!q) return list.slice(0, 80);
    return list
      .filter(
        (c) =>
          c.displayName.toLowerCase().includes(q) ||
          c.phoneNumber.toLowerCase().includes(q)
      )
      .slice(0, 80);
  });

  ngOnInit(): void {
    const conv = this.conversation();
    if (conv) {
      this.selectedSim.set(conv.defaultSimSlot);
      if (conv.draftText) this.draft.set(conv.draftText);
      void this.smsSync.markConversationRead(conv.id);
    }
    void this.loadSims();
    void this.loadInitialThreadFromDb();
    void this.loadScheduledItems();
    this.scrollToBottom();
  }

  ngOnDestroy(): void {
    if (this.draftTimer) {
      clearTimeout(this.draftTimer);
      this.draftTimer = null;
      void this.smsSync.saveDraft(this.convId(), this.draft());
    }
    if (this.searchTimer) {
      clearTimeout(this.searchTimer);
      this.searchTimer = null;
    }
  }

  private async loadInitialThreadFromDb(): Promise<void> {
    if (!Capacitor.isNativePlatform() || this.db.status() !== 'ready') return;
    const convId = this.convId();
    try {
      const page = await this.smsSync.loadConversationMessages(convId, this.threadPageSize, 0);
      if (this.convId() !== convId) return;
      this.dbMessages.set(page.items);
      this.dbTotalCount.set(page.total);
      this.scrollToBottom();
    } catch {
      // Keep in-memory thread fallback if direct SQLite read fails.
    }
  }

  async loadOlderMessages(): Promise<void> {
    if (this.loadingOlder() || !this.hasOlderMessages()) return;
    const current = this.dbMessages() ?? [];
    const convId = this.convId();
    const el = this.messagesScroll?.nativeElement;
    const prevHeight = el?.scrollHeight ?? 0;
    const prevTop = el?.scrollTop ?? 0;

    this.loadingOlder.set(true);
    try {
      const page = await this.smsSync.loadConversationMessages(
        convId,
        this.threadPageSize,
        current.length
      );
      if (this.convId() !== convId) return;
      const merged = new Map<number, SmsMessageItem>();
      for (const m of page.items) merged.set(m.id, m);
      for (const m of current) merged.set(m.id, m);
      this.dbMessages.set(
        Array.from(merged.values()).sort((a, b) => a.timestampMs - b.timestampMs || a.id - b.id)
      );
      this.dbTotalCount.set(page.total);
      setTimeout(() => {
        if (el) {
          el.scrollTop = prevTop + (el.scrollHeight - prevHeight);
        }
      }, 0);
    } finally {
      this.loadingOlder.set(false);
    }
  }

  onMessagesScroll(): void {
    const el = this.messagesScroll?.nativeElement;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    this.showScrollDown.set(distanceFromBottom > 120);
  }

  startLongPress(msg: SmsMessageItem): void {
    this.cancelLongPress();
    this.longPressTriggered = false;
    this.pressTimer = setTimeout(() => {
      this.longPressTriggered = true;
      void this.haptics.medium();
      this.toggleSelection(msg.id);
      this.pressTimer = null;
    }, 450);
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
    this.toggleSelection(msg.id);
  }

  onBubbleTap(msg: SmsMessageItem): void {
    if (this.longPressTriggered) {
      this.longPressTriggered = false;
      return;
    }
    if (this.isSelecting()) {
      this.toggleSelection(msg.id);
    }
  }

  clearSelection(): void {
    this.selectedIds.set(new Set());
  }

  toggleSelectAll(): void {
    if (this.allSelected()) {
      this.clearSelection();
    } else {
      this.selectedIds.set(new Set(this.threadMessages().map((m) => m.id)));
    }
  }

  selectAllFromMenu(): void {
    this.menuOpen.set(false);
    this.selectedIds.set(new Set(this.threadMessages().map((m) => m.id)));
  }

  async copySelected(): Promise<void> {
    const sel = this.selectedMessagesList();
    if (sel.length === 0) return;
    const text = sel.map((m) => m.body).join('\n\n');
    await this.copyText(text, sel.length === 1 ? 'Message copied' : `Copied ${sel.length} messages`);
    this.clearSelection();
  }

  forwardSelected(): void {
    const sel = this.selectedMessagesList();
    if (sel.length === 0) return;
    const text = sel.map((m) => m.body).join('\n\n');
    this.clearSelection();
    this.forwardText(text);
  }

  forwardText(text: string): void {
    this.detailsMessage.set(null);
    void this.router.navigate(['/compose'], { state: { forwardText: text } });
  }

  starSelected(): void {
    const sel = this.selectedMessagesList();
    if (sel.length === 0) return;
    const shouldStar = !sel.every((m) => m.isStarred);
    const changed = new Set<number>();
    for (const msg of sel) {
      if (msg.isStarred !== shouldStar) {
        this.store.toggleStarMessage(msg.id);
        changed.add(msg.id);
      }
    }
    if (changed.size > 0) {
      this.dbMessages.update((list) =>
        list ? list.map((m) => (changed.has(m.id) ? { ...m, isStarred: shouldStar } : m)) : null
      );
    }
    this.toast.show(
      shouldStar ? `Starred ${sel.length} message(s)` : `Unstarred ${sel.length} message(s)`,
      'success'
    );
    this.clearSelection();
  }

  toggleStarSingle(msg: SmsMessageItem): void {
    this.store.toggleStarMessage(msg.id);
    const nextStar = !msg.isStarred;
    this.dbMessages.update((list) =>
      list ? list.map((m) => (m.id === msg.id ? { ...m, isStarred: nextStar } : m)) : null
    );
    const updated = this.threadMessages().find((m) => m.id === msg.id) ?? null;
    this.detailsMessage.set(updated);
  }

  openDetailsForSelected(): void {
    const first = this.selectedMessagesList()[0];
    if (!first) return;
    this.detailsMessage.set(first);
    this.clearSelection();
  }

  async deleteSelected(): Promise<void> {
    const sel = this.selectedMessagesList();
    if (sel.length === 0) return;
    this.clearSelection();
    for (const msg of sel) {
      await this.deleteMessageInternal(msg);
    }
    await this.haptics.medium();
    this.toast.show(
      sel.length === 1 ? 'Moved to Trash' : `Moved ${sel.length} to Trash`,
      'info',
      5000,
      { label: 'Undo', callback: () => void this.undoDelete(sel) }
    );
    if (this.threadMessages().length === 0) {
      void this.router.navigate(['/messages']);
    }
  }

  async deleteSingleMessage(msg: SmsMessageItem): Promise<void> {
    this.detailsMessage.set(null);
    await this.deleteMessageInternal(msg);
    await this.haptics.medium();
    this.toast.show('Moved to Trash', 'info', 5000, {
      label: 'Undo',
      callback: () => void this.undoDelete([msg]),
    });
    if (this.threadMessages().length === 0) {
      void this.router.navigate(['/messages']);
    }
  }

  private async undoDelete(msgs: SmsMessageItem[]): Promise<void> {
    const restoredIds = new Set(msgs.map((m) => m.id));
    for (const msg of msgs) {
      await this.smsSync.restoreDeletedMessage(msg.id, msg.conversationId);
    }
    this.deletedIds.update((prev) => {
      const next = new Set(prev);
      for (const id of restoredIds) next.delete(id);
      return next;
    });
    void this.loadInitialThreadFromDb();
    this.toast.show('Restored', 'success');
  }

  time(ts: number): string {
    return formatShortTime(ts);
  }

  date(ts: number): string {
    return formatDateHeader(ts);
  }

  cycleSim(): void {
    const count = Math.max(2, this.availableSims().length);
    this.selectedSim.update((i) => (i + 1 >= count ? 0 : (i + 1) as 0 | 1));
    const slot = this.selectedSim();
    const activeSim = this.availableSims()[slot];
    void this.smsSync.setConversationDefaultSim(this.convId(), slot, activeSim?.subscriptionId ?? null);
  }

  onDraftChange(value: string): void {
    this.draft.set(value);
    if (this.draftTimer) clearTimeout(this.draftTimer);
    this.draftTimer = setTimeout(() => {
      this.draftTimer = null;
      void this.smsSync.saveDraft(this.convId(), value);
    }, 250);
  }

  useQuickReply(text: string): void {
    this.onDraftChange(text);
  }

  toggleQuickReplies(): void {
    this.showQuickReplies.update((v) => !v);
    this.menuOpen.set(false);
  }

  async send(conversationId: number, address: string): Promise<void> {
    const body = this.draft().trim();
    if (!body || this.isSending()) return;
    this.isSending.set(true);
    try {
      if (Capacitor.isNativePlatform()) {
        const activeSim = this.availableSims()[this.selectedSim()];
        try {
          await this.sender.sendSms({
            clientRequestId: `reply_${Date.now()}`,
            address,
            body,
            subscriptionId: activeSim?.subscriptionId,
          });
          this.clearDraftAfterSend(conversationId);
          void this.smsSync.setConversationDefaultSim(
            conversationId,
            this.selectedSim(),
            activeSim?.subscriptionId ?? null
          );
          await this.haptics.light();
          this.toast.show('SMS sent', 'success');
          await this.smsSync.requestPermissionsAndSync(100, 50);
          void this.loadInitialThreadFromDb();
          this.scrollToBottom();
          return;
        } catch {
          this.toast.show('Grant SEND_SMS or set Default SMS App in Settings', 'warning');
          return;
        }
      }
      this.store.sendSyntheticReply(conversationId, body, this.selectedSim());
      this.clearDraftAfterSend(conversationId);
      await this.haptics.light();
      this.toast.show('Reply added', 'success');
      this.scrollToBottom();
    } finally {
      this.isSending.set(false);
    }
  }

  private clearDraftAfterSend(conversationId: number): void {
    if (this.draftTimer) {
      clearTimeout(this.draftTimer);
      this.draftTimer = null;
    }
    this.draft.set('');
    void this.smsSync.saveDraft(conversationId, '');
  }

  async copyText(text: string, _label?: string): Promise<void> {
    try {
      await Clipboard.write({ string: text });
    } catch {
      navigator.clipboard?.writeText(text).catch(() => undefined);
    }
    await this.haptics.light();
  }

  quickReminder(msg: SmsMessageItem): void {
    this.detailsMessage.set(null);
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
    this.dbMessages.update((list) =>
      list
        ? list.map((m) =>
            m.id === messageId ? { ...m, categoryId, categorySource: 'manual' } : m
          )
        : null
    );
    const updated = this.threadMessages().find((m) => m.id === messageId) ?? null;
    this.detailsMessage.set(updated);
    this.toast.show('Category updated', 'success');
  }

  openMoveCategory(): void {
    this.menuOpen.set(false);
    this.moveCatOpen.set(true);
  }

  async moveConversationTo(conversationId: number, categoryId: CategoryId): Promise<void> {
    this.moveCatOpen.set(false);
    this.store.setConversationCategory(conversationId, categoryId);
    if (Capacitor.isNativePlatform() && this.db.status() === 'ready') {
      try {
        await this.db.run(
          'UPDATE conversations SET primary_category_id = ?, updated_at = ? WHERE id = ?',
          [categoryId, Date.now(), conversationId]
        );
      } catch {
        // UI state already updated.
      }
    }
    this.toast.show(`Moved chat to ${categoryId}`, 'success');
  }

  async togglePinChat(conversationId: number): Promise<void> {
    this.menuOpen.set(false);
    const next = !(this.conversation()?.isPinned ?? false);
    this.store.togglePin(conversationId);
    if (Capacitor.isNativePlatform() && this.db.status() === 'ready') {
      try {
        await this.convDao.setFlag(conversationId, 'is_pinned', next);
      } catch {
        // ignore
      }
    }
    this.toast.show(next ? 'Chat pinned' : 'Chat unpinned', 'info');
  }

  async toggleMuteChat(conversationId: number): Promise<void> {
    this.menuOpen.set(false);
    const next = !(this.conversation()?.isMuted ?? false);
    this.store.toggleMute(conversationId);
    if (Capacitor.isNativePlatform() && this.db.status() === 'ready') {
      try {
        await this.convDao.setFlag(conversationId, 'is_muted', next);
      } catch {
        // ignore
      }
    }
    this.toast.show(next ? 'Sender muted' : 'Sender unmuted', 'info');
  }

  async toggleArchiveChat(conversationId: number): Promise<void> {
    this.menuOpen.set(false);
    const next = !(this.conversation()?.isArchived ?? false);
    this.store.toggleArchive(conversationId);
    if (Capacitor.isNativePlatform() && this.db.status() === 'ready') {
      try {
        await this.convDao.setFlag(conversationId, 'is_archived', next);
      } catch {
        // ignore
      }
    }
    this.toast.show(next ? 'Chat archived' : 'Chat unarchived', 'info');
  }

  async deleteChat(conversationId: number): Promise<void> {
    this.menuOpen.set(false);
    if (Capacitor.isNativePlatform() && this.db.status() === 'ready') {
      try {
        const convRow = await this.convDao.findById(conversationId);
        if (convRow?.system_thread_id) {
          try {
            await this.reader.deleteThread({ threadId: convRow.system_thread_id });
          } catch {
            // Non-default SMS app removes local copy only.
          }
        }
        await this.db.run('DELETE FROM sms_messages WHERE conversation_id = ?', [conversationId]);
        await this.convDao.deleteById(conversationId);
      } catch {
        // ignore
      }
    }
    this.store.deleteConversation(conversationId);
    this.toast.show('Chat deleted', 'info');
    void this.router.navigate(['/messages']);
  }

  async openAttachContact(): Promise<void> {
    this.menuOpen.set(false);
    this.contactQuery.set('');
    this.contactSheetOpen.set(true);
    if (!Capacitor.isNativePlatform()) {
      this.contacts.set(
        this.store
          .conversations()
          .filter((c) => /^\+?[\d\s\-()]{7,}$/.test(c.senderAddress))
          .map((c) => ({
            id: String(c.id),
            displayName: c.displayName,
            phoneNumber: c.senderAddress,
            label: 'Mobile',
          }))
      );
      return;
    }
    try {
      const res = await this.reader.listContacts({ limit: 1000 });
      this.contacts.set(res.contacts);
    } catch {
      this.contacts.set([]);
    }
  }

  insertContactDraft(c: DeviceContactItem): void {
    const snippet = `${c.displayName}: ${c.phoneNumber}`;
    const existing = this.draft().trim();
    this.draft.set(existing ? `${existing} ${snippet}` : snippet);
    this.contactSheetOpen.set(false);
  }

  blockSender(address: string): void {
    this.menuOpen.set(false);
    this.store.blockSender(address);
    this.toast.show(`Blocked ${address}`, 'warning');
  }

  private toggleSelection(messageId: number): void {
    this.selectedIds.update((prev) => {
      const next = new Set(prev);
      if (next.has(messageId)) next.delete(messageId);
      else next.add(messageId);
      return next;
    });
  }

  private selectedMessagesList(): SmsMessageItem[] {
    const ids = this.selectedIds();
    return this.threadMessages().filter((m) => ids.has(m.id));
  }

  private async deleteMessageInternal(msg: SmsMessageItem): Promise<void> {
    if (Capacitor.isNativePlatform() && this.db.status() === 'ready') {
      try {
        await this.db.run(
          'UPDATE sms_messages SET is_deleted_local = 1, updated_at = ? WHERE id = ?',
          [Date.now(), msg.id]
        );
        await this.convDao.recalculateStats(msg.conversationId);
      } catch {
        // Proceed with UI removal.
      }
    }
    this.deletedIds.update((prev) => {
      const next = new Set(prev);
      next.add(msg.id);
      return next;
    });
    this.dbMessages.update((list) => (list ? list.filter((m) => m.id !== msg.id) : null));
    this.dbTotalCount.update((c) => Math.max(0, c - 1));
    this.store.deleteMessage(msg.id);
  }

  private async loadSims(): Promise<void> {
    if (!Capacitor.isNativePlatform()) return;
    try {
      const { sims } = await this.sender.getAvailableSims();
      this.availableSims.set(sims);
      const conv = this.conversation();
      if (conv?.defaultSubId) {
        const rememberedIdx = sims.findIndex((s) => s.subscriptionId === conv.defaultSubId);
        if (rememberedIdx === 0 || rememberedIdx === 1) {
          this.selectedSim.set(rememberedIdx);
          return;
        }
      }
      const defaultIdx = sims.findIndex((s) => s.isDefaultSms);
      if (defaultIdx === 0 || defaultIdx === 1) this.selectedSim.set(defaultIdx);
    } catch {
      // ignore
    }
  }

  toggleThreadSearch(): void {
    const next = !this.threadSearchOpen();
    this.threadSearchOpen.set(next);
    if (!next) {
      this.threadSearchQuery.set('');
      this.searchMatchIds.set([]);
      this.searchMatchIdx.set(0);
    }
  }

  onThreadSearchInput(ev: Event): void {
    const q = (ev.target as HTMLInputElement).value;
    this.threadSearchQuery.set(q);
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => {
      void this.runThreadSearch(q);
    }, 180);
  }

  private async runThreadSearch(q: string): Promise<void> {
    const ids = await this.smsSync.searchConversationMessages(this.convId(), q);
    this.searchMatchIds.set(ids);
    const lastIdx = Math.max(0, ids.length - 1);
    this.searchMatchIdx.set(lastIdx);
    if (ids.length > 0) {
      await this.scrollToMessageId(ids[lastIdx]);
    }
  }

  stepSearchMatch(delta: -1 | 1): void {
    const ids = this.searchMatchIds();
    if (ids.length === 0) return;
    const next = (this.searchMatchIdx() + delta + ids.length) % ids.length;
    this.searchMatchIdx.set(next);
    void this.scrollToMessageId(ids[next]);
  }

  private async scrollToMessageId(msgId: number): Promise<void> {
    if (!this.threadMessages().some((m) => m.id === msgId) && this.hasOlderMessages()) {
      const page = await this.smsSync.loadConversationMessages(this.convId(), this.dbTotalCount(), 0);
      this.dbMessages.set(page.items);
      this.dbTotalCount.set(page.total);
    }
    setTimeout(() => {
      const el = this.messagesScroll?.nativeElement.querySelector(`#msg-${msgId}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 40);
  }

  openScheduleModal(): void {
    if (!this.draft().trim()) return;
    this.scheduleCustom.set(new Date(Date.now() + 3_600_000).toISOString().slice(0, 16));
    this.scheduleSheetOpen.set(true);
  }

  async schedulePreset(
    conversationId: number,
    address: string,
    mode: '1h' | 'tonight' | 'tomorrow' | 'custom'
  ): Promise<void> {
    const body = this.draft().trim();
    if (!body) return;
    const now = new Date();
    let targetMs = Date.now() + 3_600_000;
    if (mode === 'tonight') {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 20, 0, 0, 0);
      targetMs = d.getTime() > Date.now() ? d.getTime() : d.getTime() + 86_400_000;
    } else if (mode === 'tomorrow') {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9, 0, 0, 0);
      targetMs = d.getTime();
    } else if (mode === 'custom') {
      const parsed = Date.parse(this.scheduleCustom());
      if (!Number.isFinite(parsed) || parsed <= Date.now() + 10_000) {
        this.toast.show('Pick a future date and time', 'warning');
        return;
      }
      targetMs = parsed;
    }

    const scheduledId = `sch_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`;
    const activeSim = this.availableSims()[this.selectedSim()];
    const tsNow = Date.now();
    this.scheduleSheetOpen.set(false);

    if (Capacitor.isNativePlatform()) {
      try {
        await this.sender.scheduleSms({
          scheduledId,
          address,
          body,
          triggerAtMs: targetMs,
          subscriptionId: activeSim?.subscriptionId,
        });
      } catch {
        this.toast.show('Grant SEND_SMS permission to schedule messages', 'warning');
        return;
      }
    }

    if (this.db.status() === 'ready') {
      await this.db.run(
        `INSERT INTO scheduled_sms (id, conversation_id, address, body, subscription_id, scheduled_at_ms, status, error_message, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', NULL, ?, ?)`,
        [scheduledId, conversationId, address, body, activeSim?.subscriptionId ?? null, targetMs, tsNow, tsNow]
      );
      await this.loadScheduledItems();
    } else {
      this.scheduledItems.update((list) => [
        ...list,
        {
          id: scheduledId,
          conversation_id: conversationId,
          address,
          body,
          subscription_id: activeSim?.subscriptionId ?? null,
          scheduled_at_ms: targetMs,
          status: 'pending',
          error_message: null,
          created_at: tsNow,
          updated_at: tsNow,
        },
      ]);
    }

    this.clearDraftAfterSend(conversationId);
    this.toast.show(`Scheduled for ${this.formatSched(targetMs)}`, 'success');
  }

  async cancelScheduled(scheduledId: string): Promise<void> {
    if (Capacitor.isNativePlatform()) {
      try {
        await this.sender.cancelScheduledSms({ scheduledId });
      } catch {
        // continue
      }
    }
    if (this.db.status() === 'ready') {
      await this.db.run(
        `UPDATE scheduled_sms SET status = 'cancelled', updated_at = ? WHERE id = ?`,
        [Date.now(), scheduledId]
      );
    }
    this.scheduledItems.update((list) => list.filter((x) => x.id !== scheduledId));
    this.toast.show('Scheduled message cancelled', 'info');
  }

  private async loadScheduledItems(): Promise<void> {
    if (this.db.status() !== 'ready') return;
    try {
      const rows = await this.db.query<ScheduledSmsRow>(
        `SELECT * FROM scheduled_sms
         WHERE conversation_id = ? AND status = 'pending'
         ORDER BY scheduled_at_ms ASC`,
        [this.convId()]
      );
      this.scheduledItems.set(rows);
    } catch {
      this.scheduledItems.set([]);
    }
  }

  formatSched(ts: number): string {
    return new Date(ts).toLocaleString('en-IN', {
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
    });
  }

  scrollToBottom(smooth = false): void {
    setTimeout(() => {
      const el = this.messagesScroll?.nativeElement;
      if (!el) return;
      if (smooth && typeof el.scrollTo === 'function') {
        el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
      } else {
        el.scrollTop = el.scrollHeight;
      }
      this.showScrollDown.set(false);
    }, 60);
  }
}
