import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import {
  LucideArrowLeft,
  LucideCalendarClock,
  LucideCamera,
  LucideCheck,
  LucideClock,
  LucideContact,
  LucideFilm,
  LucideImage,
  LucidePaperclip,
  LucideSearch,
  LucideSend,
  LucideShare2,
  LucideUserPlus,
  LucideX,
} from '@lucide/angular';
import {
  MEDIA_PICKER_PLUGIN,
  SMS_READER_PLUGIN,
  SMS_SENDER_PLUGIN,
} from '../../core/native/native-plugins';
import type {
  DeviceContactItem,
  PickedMediaResult,
  SimInfo,
} from '../../core/native/plugins.types';
import { HapticsService } from '../../core/services/haptics.service';
import { ReminderSchedulerService } from '../../core/services/reminder-scheduler.service';
import { SmsSyncService } from '../../core/services/sms-sync.service';
import { SyntheticDataService } from '../../core/services/synthetic-data.service';
import { ToastService } from '../../core/services/toast.service';
import { DatabaseService } from '../../data-access/database/database.service';
import { formatBytes, formatFullDateTime } from '../../shared/utils/formatters';
import { calculateSmsSegments } from '../../shared/utils/sms-segment.util';

interface RecipientChip {
  key: string;
  displayName: string;
  phoneNumber: string;
}

interface ComposeDraft {
  recipients: RecipientChip[];
  body: string;
}

const DRAFT_STORAGE_KEY = 'smartsms.compose_draft';
const QUICK_SNIPPETS = [
  'On my way',
  "I'll call you back",
  'Got it, thanks!',
  'Running 10 min late',
];

function normalizePhoneKey(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length >= 10) return digits.slice(-10);
  return digits || raw.trim().toLowerCase();
}

function isValidRecipientInput(raw: string): boolean {
  const trimmed = raw.trim();
  const digits = trimmed.replace(/\D/g, '');
  return digits.length >= 3 && /^[+\d\s\-()]+$/.test(trimmed);
}

@Component({
  selector: 'app-compose-page',
  standalone: true,
  imports: [
    FormsModule,
    RouterLink,
    LucideArrowLeft,
    LucideUserPlus,
    LucidePaperclip,
    LucideCalendarClock,
    LucideCamera,
    LucideImage,
    LucideFilm,
    LucideContact,
    LucideSend,
    LucideShare2,
    LucideClock,
    LucideSearch,
    LucideCheck,
    LucideX,
  ],
  template: `
    <div class="compose-shell">
      <header class="compose-header">
        <a class="hdr-btn" routerLink="/messages" aria-label="Back to messages">
          <svg lucideArrowLeft [size]="22" [strokeWidth]="1.9"></svg>
        </a>
        <div class="hdr-titles">
          <h1>New message</h1>
          @if (recipients().length > 1) {
            <span class="hdr-sub">{{ recipients().length }} recipients</span>
          }
        </div>
        @if (recipients().length > 0 || messageBody().trim() || attachment()) {
          <button type="button" class="hdr-clear" (click)="clearDraft()">Clear</button>
        }
      </header>

      <section class="to-row" aria-label="Recipients">
        <label class="to-lbl" for="recipientInput">To:</label>
        <div class="to-field">
          @for (r of recipients(); track r.key) {
            <span class="recipient-chip">
              <span class="chip-name">{{ r.displayName }}</span>
              <button
                type="button"
                class="chip-rm"
                [attr.aria-label]="'Remove ' + r.displayName"
                (click)="removeRecipient(r.key)"
              >
                <svg lucideX [size]="12"></svg>
              </button>
            </span>
          }
          <input
            id="recipientInput"
            type="text"
            class="to-input"
            placeholder="Type by name, number etc"
            [ngModel]="recipientQuery()"
            (ngModelChange)="onRecipientQueryChange($event)"
            (keydown)="onRecipientKeydown($event)"
          />
        </div>
        <button
          type="button"
          class="picker-btn"
          aria-label="Choose contacts from phone book"
          (click)="openContactPicker('recipients')"
        >
          <svg lucideUserPlus [size]="22" [strokeWidth]="1.9"></svg>
        </button>
      </section>

      <div class="compose-canvas">
        @if (recipientSuggestions().length > 0) {
          <div class="suggestions-list" role="listbox" aria-label="Matching contacts">
            @for (c of recipientSuggestions(); track c.id) {
              <button
                type="button"
                class="suggestion-row"
                role="option"
                [attr.aria-selected]="isRecipientSelected(c.phoneNumber)"
                (click)="addContactRecipient(c)"
              >
                <span class="contact-avatar">{{ initials(c.displayName) }}</span>
                <span class="contact-meta">
                  <span class="contact-name">{{ c.displayName }}</span>
                  <span class="contact-num">{{ c.phoneNumber }} · {{ c.label }}</span>
                </span>
              </button>
            }
          </div>
        } @else if (canAddTypedNumber()) {
          <button type="button" class="suggestion-row add-raw" (click)="commitTypedRecipient()">
            <span class="contact-avatar raw">+</span>
            <span class="contact-meta">
              <span class="contact-name">Send to {{ recipientQuery().trim() }}</span>
              <span class="contact-num">Tap to add number</span>
            </span>
          </button>
        }

        @if (scheduledAtMs(); as sched) {
          <div class="status-pill">
            <svg lucideClock [size]="15"></svg>
            <span>Scheduled: {{ formatDateTime(sched) }}</span>
            <button type="button" class="pill-rm" aria-label="Remove schedule" (click)="scheduledAtMs.set(null)">
              <svg lucideX [size]="14"></svg>
            </button>
          </div>
        }

        @if (attachment(); as media) {
          <article class="media-card">
            <div class="media-top">
              @if (media.previewDataUrl) {
                <img [src]="media.previewDataUrl" [alt]="media.displayName" class="media-thumb" />
              } @else {
                <div class="media-thumb placeholder">
                  <svg lucideImage [size]="24"></svg>
                </div>
              }
              <div class="media-info">
                <div class="media-name">{{ media.displayName }}</div>
                <div class="media-meta">{{ media.mimeType }} · {{ formatSize(media.sizeBytes) }}</div>
                <div class="media-note">
                  Standard SMS sends text only. Tap <strong>Share via MMS</strong> to send this media through your carrier app.
                </div>
              </div>
              <button type="button" class="hdr-btn small" aria-label="Remove attachment" (click)="attachment.set(null)">
                <svg lucideX [size]="18"></svg>
              </button>
            </div>
            <div class="media-actions">
              <button type="button" class="mms-btn" (click)="shareAttachmentViaSystem()">
                <svg lucideShare2 [size]="15"></svg>
                Share via MMS
              </button>
            </div>
          </article>
        }

        @if (!messageBody().trim() && !attachment() && recipientSuggestions().length === 0) {
          <div class="snippets-wrap">
            <span class="snippets-lbl">Quick replies</span>
            <div class="snippets-row">
              @for (snippet of quickSnippets; track snippet) {
                <button type="button" class="snippet-chip" (click)="applySnippet(snippet)">
                  {{ snippet }}
                </button>
              }
            </div>
          </div>
        }
      </div>

      <footer class="composer-dock">
        @if (availableSims().length > 1 || messageBody().length > 0) {
          <div class="dock-meta">
            @if (availableSims().length > 1) {
              <button type="button" class="sim-chip" (click)="cycleSim()">
                {{ activeSimLabel() }}
              </button>
            } @else {
              <span></span>
            }
            @if (messageBody().length > 0) {
              <span class="seg-counter" [class.multi]="segmentInfo().segments > 1">
                {{ segmentInfo().remaining }} left · {{ segmentInfo().segments }} SMS
                @if (segmentInfo().encoding === 'Unicode') {
                  · Unicode
                }
              </span>
            }
          </div>
        }

        <div class="dock-bar">
          <button
            type="button"
            class="dock-icon"
            aria-label="Attach file or contact"
            (click)="attachmentSheetOpen.set(true)"
          >
            <svg lucidePaperclip [size]="22" [strokeWidth]="1.9"></svg>
          </button>
          <button
            type="button"
            class="dock-icon accent"
            aria-label="Schedule message"
            (click)="openScheduleSheet()"
          >
            <svg lucideCalendarClock [size]="22" [strokeWidth]="1.9"></svg>
          </button>
          <textarea
            rows="1"
            class="msg-input"
            placeholder="Message..."
            aria-label="Message text"
            [ngModel]="messageBody()"
            (ngModelChange)="onMessageChange($event)"
          ></textarea>
          @if (attachment()) {
            <button
              type="button"
              class="send-circle"
              [disabled]="isSending()"
              aria-label="Share attachment via MMS"
              (click)="shareAttachmentViaSystem()"
            >
              <svg lucideShare2 [size]="18"></svg>
            </button>
          } @else {
            <button
              type="button"
              class="send-circle"
              [disabled]="!canSend() || isSending()"
              [attr.aria-label]="scheduledAtMs() ? 'Schedule message' : 'Send SMS'"
              (click)="submitMessage()"
            >
              @if (scheduledAtMs()) {
                <svg lucideClock [size]="18"></svg>
              } @else {
                <svg lucideSend [size]="18"></svg>
              }
            </button>
          }
        </div>
      </footer>

      @if (attachmentSheetOpen()) {
        <div class="sheet-overlay" (click)="attachmentSheetOpen.set(false)" role="presentation">
          <div class="attach-sheet" (click)="$event.stopPropagation()" (keydown.escape)="attachmentSheetOpen.set(false)" role="dialog" aria-label="Attach">
            <div class="sheet-handle" aria-hidden="true"></div>
            <button type="button" class="attach-item" (click)="pickMedia('camera')">
              <svg lucideCamera [size]="22" class="attach-ic"></svg>
              <span>Camera</span>
            </button>
            <button type="button" class="attach-item" (click)="pickMedia('gallery')">
              <svg lucideImage [size]="22" class="attach-ic"></svg>
              <span>Gallery</span>
            </button>
            <button type="button" class="attach-item" (click)="pickMedia('gif')">
              <svg lucideFilm [size]="22" class="attach-ic"></svg>
              <span>GIF</span>
            </button>
            <button type="button" class="attach-item" (click)="pickContactAttachment()">
              <svg lucideContact [size]="22" class="attach-ic"></svg>
              <span>Contact</span>
            </button>
          </div>
        </div>
      }

      @if (contactPickerOpen()) {
        <div class="sheet-overlay full" (click)="contactPickerOpen.set(false)" role="presentation">
          <div class="contact-sheet" (click)="$event.stopPropagation()" (keydown.escape)="contactPickerOpen.set(false)" role="dialog" aria-label="Select contacts">
            <div class="picker-hdr">
              <button type="button" class="hdr-btn" aria-label="Close contacts" (click)="contactPickerOpen.set(false)">
                <svg lucideX [size]="20"></svg>
              </button>
              <h2>{{ contactPickerMode() === 'recipients' ? 'Select contacts' : 'Attach contact' }}</h2>
              <button
                type="button"
                class="done-btn"
                [disabled]="pickerSelection().size === 0"
                (click)="confirmContactPicker()"
              >
                Add{{ pickerSelection().size > 0 ? ' (' + pickerSelection().size + ')' : '' }}
              </button>
            </div>

            <div class="picker-search">
              <svg lucideSearch [size]="18" class="srch-ic"></svg>
              <input
                type="search"
                placeholder="Search name or phone number"
                aria-label="Search contacts"
                [ngModel]="contactSearch()"
                (ngModelChange)="contactSearch.set($event)"
              />
            </div>

            @if (!contactsPermissionGranted() && isNative) {
              <div class="perm-box">
                <p>Allow Contacts permission to choose multiple contacts from your phone book.</p>
                <button type="button" class="solid-btn" (click)="requestContactsAndLoad()">
                  Allow Contacts
                </button>
              </div>
            } @else if (loadingContacts()) {
              <div class="picker-empty">Loading phone book…</div>
            } @else if (filteredPickerContacts().length === 0) {
              <div class="picker-empty">No matching contacts found.</div>
            } @else {
              <div class="picker-list">
                @for (c of filteredPickerContacts(); track c.id) {
                  <button
                    type="button"
                    class="picker-row"
                    [class.selected]="pickerSelection().has(contactKey(c))"
                    (click)="togglePickerContact(c)"
                  >
                    <span class="contact-avatar">{{ initials(c.displayName) }}</span>
                    <span class="contact-meta">
                      <span class="contact-name">{{ c.displayName }}</span>
                      <span class="contact-num">{{ c.phoneNumber }} · {{ c.label }}</span>
                    </span>
                    <span class="check-circle" [class.checked]="pickerSelection().has(contactKey(c))">
                      @if (pickerSelection().has(contactKey(c))) {
                        <svg lucideCheck [size]="14" [strokeWidth]="2.8"></svg>
                      }
                    </span>
                  </button>
                }
              </div>
            }
          </div>
        </div>
      }

      @if (scheduleSheetOpen()) {
        <div class="sheet-overlay" (click)="scheduleSheetOpen.set(false)" role="presentation">
          <div class="attach-sheet schedule" (click)="$event.stopPropagation()" (keydown.escape)="scheduleSheetOpen.set(false)" role="dialog" aria-label="Schedule message">
            <div class="sheet-handle" aria-hidden="true"></div>
            <h2 class="sched-title">Schedule message reminder</h2>
            <p class="sched-sub">
              Creates a local notification reminder with your recipient &amp; message text so you can send it on time.
            </p>
            <div class="preset-grid">
              <button type="button" class="preset-btn" (click)="applySchedulePreset('1h')">In 1 hour</button>
              <button type="button" class="preset-btn" (click)="applySchedulePreset('tonight')">Tonight 8 PM</button>
              <button type="button" class="preset-btn" (click)="applySchedulePreset('tomorrow')">Tomorrow 9 AM</button>
            </div>
            <div class="field">
              <label for="schedDatetime">Custom date &amp; time</label>
              <input
                id="schedDatetime"
                type="datetime-local"
                [ngModel]="scheduleInputValue()"
                (ngModelChange)="scheduleInputValue.set($event)"
              />
            </div>
            <div class="sched-actions">
              <button type="button" class="preset-btn" (click)="scheduleSheetOpen.set(false)">Cancel</button>
              <button type="button" class="solid-btn" (click)="confirmCustomSchedule()">Set time</button>
            </div>
          </div>
        </div>
      }
    </div>
  `,
  styles: `
    .compose-shell { position: fixed; inset: 0; display: flex; flex-direction: column; max-width: 720px; margin: 0 auto; background: var(--bg-app); color: var(--text-primary); }
    .compose-header, .picker-hdr { display: flex; align-items: center; gap: 8px; padding: calc(var(--safe-top) + 8px) 10px 10px; background: var(--bg-header-slate); border-bottom: 1px solid var(--divider); flex-shrink: 0; }
    .picker-hdr { padding-top: 8px; }
    .hdr-btn, .picker-btn, .dock-icon { width: 40px; height: 40px; border-radius: 50%; border: none; background: transparent; color: var(--text-primary); display: grid; place-items: center; text-decoration: none; cursor: pointer; flex-shrink: 0; }
    .hdr-btn.small { width: 32px; height: 32px; }
    .picker-btn, .dock-icon.accent { color: var(--accent); }
    .dock-icon { color: var(--text-secondary); }
    .hdr-titles, .picker-hdr h2 { flex: 1; min-width: 0; margin: 0; font-size: 19px; font-weight: 500; }
    .hdr-titles h1 { margin: 0; font-size: 20px; font-weight: 500; line-height: 1.2; }
    .hdr-sub, .contact-num, .media-meta, .media-note, .snippets-lbl, .dock-meta, .sched-sub { font-size: 12px; color: var(--text-secondary); }
    .hdr-clear { border: none; background: transparent; color: var(--accent); font-size: 14px; font-weight: 600; padding: 6px 10px; cursor: pointer; }
    .to-row { display: flex; align-items: flex-start; gap: 8px; padding: 10px 14px; border-bottom: 1px solid var(--divider); flex-shrink: 0; }
    .to-lbl { font-size: 16px; padding-top: 7px; flex-shrink: 0; }
    .to-field { flex: 1; min-width: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
    .recipient-chip, .status-pill { display: inline-flex; align-items: center; gap: 6px; border-radius: 9999px; font-size: 13px; background: rgba(116,133,199,.2); }
    .recipient-chip { max-width: 100%; padding: 4px 8px 4px 10px; border: 1px solid rgba(116,133,199,.45); }
    .status-pill { align-self: flex-start; padding: 7px 12px; color: var(--accent); font-weight: 500; }
    .chip-name, .contact-name, .contact-num, .media-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .chip-name { max-width: 170px; }
    .chip-rm, .pill-rm { width: 18px; height: 18px; border-radius: 50%; border: none; background: transparent; color: var(--text-secondary); display: grid; place-items: center; padding: 0; cursor: pointer; }
    .to-input, .picker-search input, .msg-input { flex: 1; min-width: 0; border: none; background: transparent; color: var(--text-primary); font-size: 16px; outline: none; }
    .to-input { min-width: 140px; min-height: 36px; }
    .to-input::placeholder, .msg-input::placeholder { color: var(--text-secondary); }
    .compose-canvas { flex: 1; min-height: 0; overflow-y: auto; -webkit-overflow-scrolling: touch; touch-action: pan-y; overscroll-behavior-y: contain; padding: 12px 14px; display: flex; flex-direction: column; gap: 12px; }
    .suggestions-list, .media-card { border-radius: 12px; background: var(--bg-surface); border: 1px solid var(--divider); overflow: hidden; }
    .suggestion-row, .picker-row { display: flex; align-items: center; gap: 12px; width: 100%; padding: 11px 14px; border: none; border-bottom: 1px solid var(--divider); background: transparent; color: var(--text-primary); text-align: left; cursor: pointer; }
    .suggestion-row:last-child, .picker-row:last-child { border-bottom: none; }
    .suggestion-row.add-raw { border-radius: 12px; background: var(--bg-surface); border: 1px solid var(--divider); }
    .picker-row.selected { background: rgba(116,133,199,.14); }
    .contact-avatar { width: 38px; height: 38px; border-radius: 50%; background: #2b2f5a; color: #fff; font-size: 14px; font-weight: 600; display: grid; place-items: center; flex-shrink: 0; }
    .contact-avatar.raw { background: var(--accent); font-size: 20px; }
    .contact-meta, .media-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
    .contact-name { font-size: 15px; font-weight: 500; }
    .media-card { padding: 12px; display: flex; flex-direction: column; gap: 10px; }
    .media-top { display: flex; align-items: flex-start; gap: 10px; }
    .media-thumb { width: 72px; height: 72px; border-radius: 10px; object-fit: cover; flex-shrink: 0; background: #1c1f2b; }
    .media-thumb.placeholder { display: grid; place-items: center; color: var(--accent); }
    .media-name { font-size: 14px; font-weight: 600; }
    .media-note { line-height: 1.35; }
    .media-actions, .sched-actions { display: flex; justify-content: flex-end; gap: 10px; }
    .mms-btn, .solid-btn, .done-btn { display: inline-flex; align-items: center; gap: 6px; padding: 8px 16px; border-radius: 9999px; border: none; background: var(--accent); color: #fff; font-size: 13px; font-weight: 600; cursor: pointer; }
    .done-btn:disabled { background: rgba(116,133,199,.25); color: rgba(255,255,255,.6); }
    .send-circle:disabled { opacity: 0.35; }
    .snippets-wrap { margin-top: auto; display: flex; flex-direction: column; gap: 8px; }
    .snippets-row { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; }
    .snippets-row::-webkit-scrollbar { display: none; }
    .snippet-chip, .preset-btn { padding: 7px 14px; border-radius: 9999px; border: 1px solid var(--border-strong); background: transparent; color: var(--text-primary); font-size: 13px; white-space: nowrap; cursor: pointer; }
    .composer-dock { flex-shrink: 0; background: #16171b; border-top: 1px solid var(--divider); padding: 6px 10px calc(var(--safe-bottom) + 10px); }
    .dock-meta { display: flex; align-items: center; justify-content: space-between; padding: 0 4px 6px; }
    .sim-chip { border: 1px solid var(--border-strong); background: transparent; color: var(--accent); border-radius: 9999px; padding: 2px 10px; font-size: 11px; font-weight: 600; cursor: pointer; }
    .seg-counter.multi { color: #f59e0b; font-weight: 600; }
    .dock-bar { display: flex; align-items: flex-end; gap: 4px; }
    .msg-input { min-height: 42px; max-height: 120px; padding: 10px 8px; line-height: 1.35; resize: none; }
    .send-circle { width: 42px; height: 42px; border-radius: 50%; border: none; background: var(--accent); color: #fff; display: grid; place-items: center; cursor: pointer; flex-shrink: 0; }
    .sheet-overlay { position: fixed; inset: 0; z-index: 70; background: rgba(0,0,0,.58); display: flex; flex-direction: column; justify-content: flex-end; overflow: hidden; }
    .sheet-overlay.full { justify-content: stretch; }
    .attach-sheet { background: #1c1d22; border-radius: 20px 20px 0 0; padding: 10px 18px calc(var(--safe-bottom) + 18px); display: flex; flex-direction: column; gap: 4px; }
    .sheet-handle { width: 36px; height: 4px; border-radius: 9999px; background: rgba(255,255,255,.28); align-self: center; margin-bottom: 12px; }
    .attach-item { display: flex; align-items: center; gap: 18px; width: 100%; min-height: 52px; border: none; background: transparent; color: var(--text-primary); font-size: 17px; text-align: left; cursor: pointer; padding: 0 4px; }
    .attach-ic, .srch-ic { color: var(--accent); flex-shrink: 0; }
    .srch-ic { color: var(--text-secondary); }
    .contact-sheet { flex: 1; height: 100%; min-height: 0; overflow: hidden; display: flex; flex-direction: column; background: var(--bg-app); padding-top: var(--safe-top); }
    .picker-search { flex-shrink: 0; display: flex; align-items: center; gap: 10px; margin: 10px 14px; padding: 0 14px; min-height: 44px; border-radius: 9999px; background: var(--bg-surface); border: 1px solid var(--divider); }
    .picker-search input { font-size: 15px; }
    .picker-list { flex: 1; min-height: 0; overflow-y: auto; -webkit-overflow-scrolling: touch; touch-action: pan-y; overscroll-behavior-y: contain; padding-bottom: calc(var(--safe-bottom) + 20px); }
    .check-circle { width: 24px; height: 24px; border-radius: 50%; border: 2px solid var(--text-secondary); display: grid; place-items: center; flex-shrink: 0; }
    .check-circle.checked { background: var(--accent); border-color: var(--accent); color: #fff; }
    .picker-empty, .perm-box { padding: 36px 24px; text-align: center; color: var(--text-secondary); display: flex; flex-direction: column; align-items: center; gap: 14px; }
    .sched-title { margin: 0 0 4px; font-size: 17px; font-weight: 600; }
    .sched-sub { margin: 0 0 14px; line-height: 1.4; }
    .preset-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 14px; }
    .sched-actions { margin-top: 12px; }
  `,
})
export class ComposePageComponent implements OnInit {
  private readonly router = inject(Router);
  private readonly reader = inject(SMS_READER_PLUGIN);
  private readonly sender = inject(SMS_SENDER_PLUGIN);
  private readonly mediaPicker = inject(MEDIA_PICKER_PLUGIN);
  private readonly smsSync = inject(SmsSyncService);
  private readonly store = inject(SyntheticDataService);
  private readonly db = inject(DatabaseService);
  private readonly scheduler = inject(ReminderSchedulerService);
  private readonly toast = inject(ToastService);
  private readonly haptics = inject(HapticsService);

  readonly isNative = Capacitor.isNativePlatform();
  readonly quickSnippets = QUICK_SNIPPETS;

  readonly recipients = signal<RecipientChip[]>([]);
  readonly recipientQuery = signal('');
  readonly messageBody = signal('');
  readonly attachment = signal<PickedMediaResult | null>(null);
  readonly scheduledAtMs = signal<number | null>(null);
  readonly isSending = signal(false);

  readonly contacts = signal<DeviceContactItem[]>([]);
  readonly contactsPermissionGranted = signal(false);
  readonly loadingContacts = signal(false);
  readonly contactSearch = signal('');
  readonly contactPickerOpen = signal(false);
  readonly contactPickerMode = signal<'recipients' | 'attach'>('recipients');
  readonly pickerSelection = signal<Set<string>>(new Set());

  readonly attachmentSheetOpen = signal(false);
  readonly scheduleSheetOpen = signal(false);
  readonly scheduleInputValue = signal('');

  readonly availableSims = signal<SimInfo[]>([]);
  readonly selectedSimIdx = signal(0);

  readonly segmentInfo = computed(() => calculateSmsSegments(this.messageBody()));

  readonly activeSimLabel = computed(() => {
    const sims = this.availableSims();
    const active = sims[this.selectedSimIdx()] ?? sims[0];
    return active ? `${active.displayName} (${active.carrierName})` : 'SIM 1';
  });

  readonly canSend = computed(
    () => this.recipients().length > 0 && this.messageBody().trim().length > 0
  );

  readonly canAddTypedNumber = computed(() => {
    const q = this.recipientQuery().trim();
    return q.length >= 3 && isValidRecipientInput(q) && !this.isRecipientSelected(q);
  });

  readonly recipientSuggestions = computed(() => {
    const q = this.recipientQuery().trim().toLowerCase();
    if (!q) return [];
    const digits = q.replace(/\D/g, '');
    return this.contacts()
      .filter((c) => {
        if (this.isRecipientSelected(c.phoneNumber)) return false;
        const nameMatch = c.displayName.toLowerCase().includes(q);
        const numMatch =
          c.phoneNumber.toLowerCase().includes(q) ||
          (digits.length >= 2 && c.phoneNumber.replace(/\D/g, '').includes(digits));
        return nameMatch || numMatch;
      })
      .slice(0, 8);
  });

  readonly filteredPickerContacts = computed(() => {
    const q = this.contactSearch().trim().toLowerCase();
    if (!q) return this.contacts();
    const digits = q.replace(/\D/g, '');
    return this.contacts().filter((c) => {
      const nameMatch = c.displayName.toLowerCase().includes(q);
      const numMatch =
        c.phoneNumber.toLowerCase().includes(q) ||
        (digits.length >= 2 && c.phoneNumber.replace(/\D/g, '').includes(digits));
      return nameMatch || numMatch;
    });
  });

  ngOnInit(): void {
    const navState = (this.router.getCurrentNavigation()?.extras.state ??
      (typeof history !== 'undefined' ? history.state : null)) as {
      forwardText?: unknown;
    } | null;
    const forwarded =
      typeof navState?.forwardText === 'string' ? navState.forwardText.trim() : '';

    if (forwarded) {
      this.recipients.set([]);
      this.messageBody.set(forwarded);
      this.attachment.set(null);
      this.scheduledAtMs.set(null);
      this.saveDraft();
      this.toast.show('Select recipient(s) to forward message', 'info');
      try {
        const nextState = { ...(typeof history !== 'undefined' ? history.state : {}) };
        delete nextState.forwardText;
        history.replaceState(nextState, '');
      } catch {
        // ignore history API restriction
      }
    } else {
      this.restoreDraft();
    }

    void this.loadSims();
    void this.loadContacts(false);
  }

  onRecipientQueryChange(val: string): void {
    this.recipientQuery.set(val);
    if (val.endsWith(',') || val.endsWith(';')) {
      const cleaned = val.slice(0, -1).trim();
      if (isValidRecipientInput(cleaned)) {
        this.addRecipientChip(cleaned, cleaned);
        this.recipientQuery.set('');
      }
    }
  }

  onRecipientKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter' && this.recipientQuery().trim()) {
      event.preventDefault();
      const first = this.recipientSuggestions()[0];
      if (first) {
        this.addContactRecipient(first);
      } else {
        this.commitTypedRecipient();
      }
    } else if (event.key === 'Backspace' && !this.recipientQuery() && this.recipients().length > 0) {
      const list = this.recipients();
      this.removeRecipient(list[list.length - 1].key);
    }
  }

  commitTypedRecipient(): void {
    const raw = this.recipientQuery().trim();
    if (!raw || !isValidRecipientInput(raw)) {
      this.toast.show('Enter a valid phone number or select a contact', 'warning');
      return;
    }
    this.addRecipientChip(raw, raw);
    this.recipientQuery.set('');
  }

  addContactRecipient(c: DeviceContactItem): void {
    this.addRecipientChip(c.displayName, c.phoneNumber);
    this.recipientQuery.set('');
  }

  removeRecipient(key: string): void {
    this.recipients.update((list) => list.filter((r) => r.key !== key));
    this.saveDraft();
  }

  isRecipientSelected(phone: string): boolean {
    const key = normalizePhoneKey(phone);
    return this.recipients().some((r) => r.key === key);
  }

  onMessageChange(val: string): void {
    this.messageBody.set(val);
    this.saveDraft();
  }

  applySnippet(text: string): void {
    this.messageBody.set(text);
    this.saveDraft();
  }

  cycleSim(): void {
    const count = this.availableSims().length;
    if (count > 1) {
      this.selectedSimIdx.update((i) => (i + 1) % count);
    }
  }

  async openContactPicker(mode: 'recipients' | 'attach'): Promise<void> {
    this.contactPickerMode.set(mode);
    this.contactSearch.set('');
    const preset = new Set<string>();
    if (mode === 'recipients') {
      for (const r of this.recipients()) preset.add(r.key);
    }
    this.pickerSelection.set(preset);
    this.contactPickerOpen.set(true);
    if (this.contacts().length === 0) {
      await this.loadContacts(true);
    }
  }

  async requestContactsAndLoad(): Promise<void> {
    await this.loadContacts(true);
  }

  togglePickerContact(c: DeviceContactItem): void {
    const key = this.contactKey(c);
    this.pickerSelection.update((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  confirmContactPicker(): void {
    const selectedKeys = this.pickerSelection();
    const chosen = this.contacts().filter((c) => selectedKeys.has(this.contactKey(c)));

    if (this.contactPickerMode() === 'recipients') {
      const merged = new Map<string, RecipientChip>();
      for (const r of this.recipients()) merged.set(r.key, r);
      for (const c of chosen) {
        const key = normalizePhoneKey(c.phoneNumber);
        merged.set(key, { key, displayName: c.displayName, phoneNumber: c.phoneNumber });
      }
      this.recipients.set(Array.from(merged.values()));
      this.saveDraft();
      this.toast.show(`Added ${chosen.length} contact${chosen.length === 1 ? '' : 's'}`, 'success');
    } else if (chosen.length > 0) {
      const cardText = chosen.map((c) => `${c.displayName}: ${c.phoneNumber}`).join('\n');
      const existing = this.messageBody().trim();
      this.messageBody.set(existing ? `${existing}\n\n${cardText}` : cardText);
      this.saveDraft();
      this.toast.show('Contact details added to SMS', 'success');
    }

    this.contactPickerOpen.set(false);
  }

  async pickMedia(kind: 'camera' | 'gallery' | 'gif'): Promise<void> {
    this.attachmentSheetOpen.set(false);
    if (!this.isNative) {
      this.toast.show(`${kind.toUpperCase()} picker runs on Android device`, 'info');
      return;
    }
    try {
      const res =
        kind === 'camera'
          ? await this.mediaPicker.capturePhoto()
          : kind === 'gallery'
            ? await this.mediaPicker.pickFromGallery()
            : await this.mediaPicker.pickGif();
      this.attachment.set(res);
      await this.haptics.light();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/cancel/i.test(msg)) {
        this.toast.show('Could not attach media', 'warning');
      }
    }
  }

  async pickContactAttachment(): Promise<void> {
    this.attachmentSheetOpen.set(false);
    await this.openContactPicker('attach');
  }

  async shareAttachmentViaSystem(): Promise<void> {
    const media = this.attachment();
    const nums = this.recipients().map((r) => r.phoneNumber);
    if (!this.isNative) {
      this.toast.show('System MMS share sheet opens on Android device', 'info');
      return;
    }
    try {
      await this.mediaPicker.shareWithSystem({
        recipients: nums,
        text: this.messageBody().trim(),
        fileName: media?.fileName,
        mimeType: media?.mimeType,
      });
    } catch {
      this.toast.show('Could not open share sheet', 'warning');
    }
  }

  openScheduleSheet(): void {
    const defaultDt = new Date(Date.now() + 60 * 60_000);
    const pad = (n: number) => String(n).padStart(2, '0');
    this.scheduleInputValue.set(
      `${defaultDt.getFullYear()}-${pad(defaultDt.getMonth() + 1)}-${pad(defaultDt.getDate())}T${pad(defaultDt.getHours())}:${pad(defaultDt.getMinutes())}`
    );
    this.scheduleSheetOpen.set(true);
  }

  applySchedulePreset(preset: '1h' | 'tonight' | 'tomorrow'): void {
    const dt = new Date();
    if (preset === '1h') {
      dt.setTime(dt.getTime() + 3_600_000);
    } else if (preset === 'tonight') {
      dt.setHours(20, 0, 0, 0);
      if (dt.getTime() <= Date.now()) dt.setDate(dt.getDate() + 1);
    } else {
      dt.setDate(dt.getDate() + 1);
      dt.setHours(9, 0, 0, 0);
    }
    this.scheduledAtMs.set(dt.getTime());
    this.scheduleSheetOpen.set(false);
  }

  confirmCustomSchedule(): void {
    const parsed = Date.parse(this.scheduleInputValue());
    if (!Number.isFinite(parsed) || parsed <= Date.now()) {
      this.toast.show('Pick a future date and time', 'warning');
      return;
    }
    this.scheduledAtMs.set(parsed);
    this.scheduleSheetOpen.set(false);
  }

  async submitMessage(): Promise<void> {
    if (!this.canSend() || this.isSending()) return;
    const recips = this.recipients();
    const body = this.messageBody().trim();
    const sched = this.scheduledAtMs();

    if (sched) {
      await this.scheduleReminder(recips, body, sched);
      return;
    }

    this.isSending.set(true);
    try {
      if (!this.isNative) {
        this.toast.show(`Preview: ready to send to ${recips.length} recipient(s)`, 'info');
        this.clearDraft();
        void this.router.navigate(['/messages']);
        return;
      }

      const activeSim = this.availableSims()[this.selectedSimIdx()];
      let sentCount = 0;
      for (let i = 0; i < recips.length; i += 1) {
        const target = recips[i];
        try {
          await this.sender.sendSms({
            clientRequestId: `cmp_${Date.now()}_${i}`,
            address: target.phoneNumber,
            body,
            subscriptionId: activeSim?.subscriptionId,
          });
          sentCount += 1;
        } catch {
          // Continue remaining recipients and report summary.
        }
      }

      if (sentCount > 0) {
        await this.haptics.medium();
        this.toast.show(
          sentCount === recips.length
            ? `Sent to ${sentCount} recipient${sentCount === 1 ? '' : 's'}`
            : `Sent to ${sentCount} of ${recips.length} recipients`,
          'success'
        );
        this.clearDraft();
        await this.smsSync.requestPermissionsAndSync(200, 100);
        void this.router.navigate(['/messages']);
      } else {
        this.toast.show('Grant SEND_SMS or set as Default SMS App in Settings', 'warning');
      }
    } finally {
      this.isSending.set(false);
    }
  }

  clearDraft(): void {
    this.recipients.set([]);
    this.recipientQuery.set('');
    this.messageBody.set('');
    this.attachment.set(null);
    this.scheduledAtMs.set(null);
    try {
      localStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
      // ignore
    }
  }

  contactKey(c: DeviceContactItem): string {
    return normalizePhoneKey(c.phoneNumber);
  }

  initials(name: string): string {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return '#';
    if (parts.length === 1) return parts[0].slice(0, 1).toUpperCase();
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }

  formatDateTime(ts: number): string {
    return formatFullDateTime(ts);
  }

  formatSize(bytes: number): string {
    return formatBytes(bytes);
  }

  private addRecipientChip(displayName: string, phoneNumber: string): void {
    const key = normalizePhoneKey(phoneNumber);
    if (this.recipients().some((r) => r.key === key)) return;
    this.recipients.update((list) => [...list, { key, displayName, phoneNumber }]);
    this.saveDraft();
  }

  private async scheduleReminder(
    recips: RecipientChip[],
    body: string,
    dueAtMs: number
  ): Promise<void> {
    const names = recips.map((r) => r.displayName).join(', ');
    const title = `Send SMS to ${names}`;
    const description = body.slice(0, 160);

    if (this.isNative && this.db.status() === 'ready') {
      try {
        await this.scheduler.createReminder(
          {
            id: `sms_sched_${Date.now()}`,
            title,
            description,
            type: 'custom',
            dueAtMs,
          },
          true
        );
      } catch {
        // Fallback to in-app store reminder below.
      }
    }

    this.store.addReminder({
      title,
      description,
      type: 'custom',
      dueAtMs,
      linkedSender: recips[0]?.phoneNumber,
    });
    this.toast.show(`Reminder set for ${formatFullDateTime(dueAtMs)}`, 'success');
    this.clearDraft();
    void this.router.navigate(['/reminders']);
  }

  private async loadSims(): Promise<void> {
    if (!this.isNative) return;
    try {
      const { sims } = await this.sender.getAvailableSims();
      this.availableSims.set(sims);
      const defaultIdx = sims.findIndex((s) => s.isDefaultSms);
      if (defaultIdx >= 0) this.selectedSimIdx.set(defaultIdx);
    } catch {
      // Optional SIM lookup failure keeps default SIM behavior.
    }
  }

  private async loadContacts(requestPermission: boolean): Promise<void> {
    if (!this.isNative) {
      // Populate web preview from existing numeric conversations.
      const fallback = this.store
        .conversations()
        .filter((c) => /^\+?[\d\s\-()]{7,}$/.test(c.senderAddress))
        .map((c) => ({
          id: String(c.id),
          displayName: c.displayName,
          phoneNumber: c.senderAddress,
          label: 'Mobile',
        }));
      this.contacts.set(fallback);
      this.contactsPermissionGranted.set(true);
      return;
    }

    this.loadingContacts.set(true);
    try {
      let perms = await this.reader.checkPermissions();
      if (perms.readContacts !== 'granted' && requestPermission) {
        perms = await this.reader.requestPermissions();
      }
      const res = await this.reader.listContacts({ limit: 1000 });
      this.contactsPermissionGranted.set(res.permissionGranted);
      this.contacts.set(res.contacts);
    } catch {
      this.contactsPermissionGranted.set(false);
    } finally {
      this.loadingContacts.set(false);
    }
  }

  private saveDraft(): void {
    try {
      const payload: ComposeDraft = {
        recipients: this.recipients(),
        body: this.messageBody(),
      };
      if (payload.recipients.length === 0 && !payload.body) {
        localStorage.removeItem(DRAFT_STORAGE_KEY);
      } else {
        localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(payload));
      }
    } catch {
      // ignore storage errors
    }
  }

  private restoreDraft(): void {
    try {
      const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<ComposeDraft>;
      if (Array.isArray(parsed.recipients)) {
        this.recipients.set(
          parsed.recipients.filter(
            (r): r is RecipientChip =>
              Boolean(r && typeof r.key === 'string' && typeof r.phoneNumber === 'string')
          )
        );
      }
      if (typeof parsed.body === 'string') {
        this.messageBody.set(parsed.body);
      }
    } catch {
      // ignore corrupted drafts
    }
  }
}
