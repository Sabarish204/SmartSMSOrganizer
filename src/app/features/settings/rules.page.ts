import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import {
  LucideArrowLeft,
  LucidePencil,
  LucidePlus,
  LucideRefreshCw,
  LucideShieldCheck,
  LucideTrash,
  LucideX,
} from '@lucide/angular';
import { CategoryId, MESSAGE_CATEGORIES } from '../../core/models/category.model';
import { ClassificationRuleItem } from '../../core/models/sms.model';
import { SmsSyncService } from '../../core/services/sms-sync.service';
import { SyntheticDataService } from '../../core/services/synthetic-data.service';
import { ToastService } from '../../core/services/toast.service';
import { DatabaseService } from '../../data-access/database/database.service';
import { ClassificationRuleRow } from '../../data-access/models/db-entities';
import { SettingsRepository } from '../../data-access/repositories/settings.repository';
import { CategoryBadgeComponent } from '../../shared/components/category-badge/category-badge.component';

interface BuiltInRuleSummary {
  title: string;
  detail: string;
  categoryId: CategoryId;
}

const BUILT_IN_RULES: readonly BuiltInRuleSummary[] = [
  {
    title: 'Blocked Senders',
    detail: 'Always routed to Spam before every other rule.',
    categoryId: 'spam',
  },
  {
    title: 'One-Time Passwords (OTP)',
    detail: 'Detects 4–8 digit verification/login codes locally offline.',
    categoryId: 'otp',
  },
  {
    title: 'Saved Contacts (10-digit numbers)',
    detail: 'Friends and family stay in Personal (even if mentioning bank words).',
    categoryId: 'personal',
  },
  {
    title: 'TRAI DLT Promotional (-P)',
    detail: 'Headers ending in -P route to Promotions / Offers.',
    categoryId: 'promotions',
  },
  {
    title: 'Transactions & UPI',
    detail: 'Debited, credited, refunded, or card transaction alerts.',
    categoryId: 'transactions',
  },
  {
    title: 'Bills & Due Reminders',
    detail: 'Electricity, broadband, gas, card bill, and recharge due alerts.',
    categoryId: 'bills',
  },
  {
    title: 'Banking & Account Alerts',
    detail: 'Statements, loan/EMI, card/account alerts, balance updates.',
    categoryId: 'banking',
  },
  {
    title: 'Travel & Bookings',
    detail: 'PNR, flights, IRCTC trains, cabs, and hotel confirmations.',
    categoryId: 'travel',
  },
  {
    title: 'TRAI DLT Service / Business (-S, -T, -G)',
    detail: 'Commercial headers and order/delivery alerts stay out of Personal.',
    categoryId: 'business',
  },
];

@Component({
  selector: 'app-rules-page',
  standalone: true,
  imports: [
    FormsModule,
    RouterLink,
    LucideArrowLeft,
    LucidePlus,
    LucideRefreshCw,
    LucidePencil,
    LucideTrash,
    LucideShieldCheck,
    LucideX,
    CategoryBadgeComponent,
  ],
  template: `
    <div class="rules-shell">
      <header class="rules-header">
        <a class="hdr-btn" routerLink="/settings" aria-label="Back to settings">
          <svg lucideArrowLeft [size]="22"></svg>
        </a>
        <div class="hdr-meta">
          <h1>Message rules</h1>
          <span class="hdr-sub">Custom rules run before built-in sorting</span>
        </div>
        <button
          type="button"
          class="hdr-btn"
          aria-label="Apply rules to existing messages"
          [disabled]="applying()"
          (click)="applyRulesNow()"
        >
          <svg lucideRefreshCw [size]="19" [class.spin]="applying()"></svg>
        </button>
        <button
          type="button"
          class="hdr-btn accent"
          aria-label="Add new rule"
          (click)="openCreate()"
        >
          <svg lucidePlus [size]="23"></svg>
        </button>
      </header>

      <div class="rules-scroll">
        <section class="section">
          <div class="sec-head">
            <h2>Custom Rules ({{ store.rules().length }})</h2>
            @if (store.rules().length > 0) {
              <button type="button" class="link-btn" [disabled]="applying()" (click)="applyRulesNow()">
                {{ applying() ? 'Applying…' : 'Apply now' }}
              </button>
            }
          </div>

          @if (store.rules().length === 0) {
            <div class="empty-card">
              <p>
                No custom rules yet. Create a rule to always route a sender or keyword (for example,
                <code>SWIGGY</code> → Business or <code>rent</code> → Bills).
              </p>
              <button type="button" class="solid-btn" (click)="openCreate()">
                <svg lucidePlus [size]="16"></svg>
                Create rule
              </button>
            </div>
          } @else {
            <div class="rule-list">
              @for (rule of store.rules(); track rule.id) {
                <article class="rule-card" [class.disabled]="!rule.isEnabled">
                  <div class="rule-top">
                    <div class="rule-info">
                      <strong>{{ rule.name }}</strong>
                      <div class="rule-pattern">
                        {{ rule.matchField }} · {{ rule.matchType }}: <code>{{ rule.pattern }}</code>
                      </div>
                    </div>
                    <button
                      type="button"
                      class="toggle-btn"
                      [class.on]="rule.isEnabled"
                      [attr.aria-label]="'Toggle rule ' + rule.name"
                      (click)="toggleRule(rule)"
                    ></button>
                  </div>
                  <div class="rule-footer">
                    <app-category-badge [category]="rule.targetCategoryId" />
                    <span class="hit-note">{{ rule.hitCount }} hits</span>
                    <div class="rule-acts">
                      <button type="button" class="mini-btn" aria-label="Edit rule" (click)="openEdit(rule)">
                        <svg lucidePencil [size]="15"></svg>
                      </button>
                      <button type="button" class="mini-btn danger" aria-label="Delete rule" (click)="deleteRule(rule)">
                        <svg lucideTrash [size]="15"></svg>
                      </button>
                    </div>
                  </div>
                </article>
              }
            </div>
          }
        </section>

        <section class="section">
          <div class="sec-head">
            <h2>
              <svg lucideShieldCheck [size]="15" class="sec-ic"></svg>
              Built-in Offline Rules
            </h2>
          </div>
          <p class="sec-note">
            These run 100% locally on your phone in priority order. Custom rules above always take priority.
          </p>
          <div class="builtin-list">
            @for (b of builtInRules; track b.title) {
              <div class="builtin-row">
                <div class="b-text">
                  <strong>{{ b.title }}</strong>
                  <span>{{ b.detail }}</span>
                </div>
                <app-category-badge [category]="b.categoryId" />
              </div>
            }
          </div>
        </section>
      </div>

      @if (editorOpen()) {
        <div class="sheet-backdrop" (click)="editorOpen.set(false)" role="presentation">
          <div
            class="sheet-panel rule-sheet"
            (click)="$event.stopPropagation()"
            (keydown.escape)="editorOpen.set(false)"
            role="dialog"
            aria-label="Rule editor"
          >
            <div class="sheet-header">
              <h2>{{ editingId() ? 'Edit rule' : 'New rule' }}</h2>
              <button type="button" class="hdr-btn" aria-label="Close" (click)="editorOpen.set(false)">
                <svg lucideX [size]="18"></svg>
              </button>
            </div>
            <div class="field">
              <label for="ruleName">Rule name</label>
              <input
                id="ruleName"
                type="text"
                placeholder="e.g. Route Swiggy to Business"
                [ngModel]="formName()"
                (ngModelChange)="formName.set($event)"
              />
            </div>
            <div class="two-col">
              <div class="field">
                <label for="ruleField">Match in</label>
                <select id="ruleField" [ngModel]="formField()" (ngModelChange)="formField.set($event)">
                  <option value="sender">Sender ID / Number</option>
                  <option value="body">Message body</option>
                  <option value="both">Sender or body</option>
                </select>
              </div>
              <div class="field">
                <label for="ruleType">Condition</label>
                <select id="ruleType" [ngModel]="formType()" (ngModelChange)="formType.set($event)">
                  <option value="contains">Contains</option>
                  <option value="exact">Exact match</option>
                  <option value="prefix">Starts with</option>
                  <option value="regex">Regex</option>
                </select>
              </div>
            </div>
            <div class="field">
              <label for="rulePattern">Text or pattern</label>
              <input
                id="rulePattern"
                type="text"
                placeholder="e.g. HDFCBK or electricity bill"
                [ngModel]="formPattern()"
                (ngModelChange)="formPattern.set($event)"
              />
            </div>
            <div class="field">
              <label for="ruleCat">Move to category</label>
              <select id="ruleCat" [ngModel]="formCategory()" (ngModelChange)="formCategory.set($event)">
                @for (cat of assignableCategories; track cat.id) {
                  <option [value]="cat.id">{{ cat.label }}</option>
                }
              </select>
            </div>
            <div class="sheet-btns">
              <button type="button" class="outline-btn" (click)="editorOpen.set(false)">Cancel</button>
              <button type="button" class="solid-btn" (click)="saveRule()">
                {{ editingId() ? 'Save changes' : 'Create rule' }}
              </button>
            </div>
          </div>
        </div>
      }
    </div>
  `,
  styles: `
    .rules-shell { position: fixed; inset: 0; display: flex; flex-direction: column; max-width: 720px; margin: 0 auto; background: var(--bg-app); color: var(--text-primary); overflow: hidden; }
    .rules-header { display: flex; align-items: center; gap: 6px; padding: calc(var(--safe-top) + 8px) 10px 10px; background: var(--bg-header-slate); border-bottom: 1px solid var(--divider); flex-shrink: 0; }
    .hdr-btn { width: 40px; height: 40px; border-radius: 50%; border: none; background: transparent; color: var(--text-primary); display: grid; place-items: center; text-decoration: none; cursor: pointer; flex-shrink: 0; }
    .hdr-btn.accent { color: var(--accent); }
    .hdr-btn:disabled { opacity: 0.45; }
    .hdr-meta { flex: 1; min-width: 0; }
    .hdr-meta h1 { margin: 0; font-size: 20px; font-weight: 500; line-height: 1.2; }
    .hdr-sub { font-size: 12px; color: var(--text-secondary); }
    .rules-scroll { flex: 1; min-height: 0; overflow-y: auto; -webkit-overflow-scrolling: touch; touch-action: pan-y; overscroll-behavior-y: contain; padding: 14px 14px calc(var(--safe-bottom) + 28px); display: flex; flex-direction: column; gap: 20px; }
    .section { display: flex; flex-direction: column; gap: 10px; }
    .sec-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
    .sec-head h2 { margin: 0; font-size: 14px; font-weight: 600; color: var(--text-secondary); text-transform: uppercase; letter-spacing: 0.04em; display: inline-flex; align-items: center; gap: 6px; }
    .sec-ic { color: var(--accent); }
    .sec-note { margin: -4px 0 2px; font-size: 12px; color: var(--text-secondary); line-height: 1.4; }
    .link-btn { border: none; background: transparent; color: var(--accent); font-size: 13px; font-weight: 600; cursor: pointer; }
    .empty-card { padding: 20px 16px; border-radius: 14px; background: var(--bg-surface); border: 1px solid var(--divider); display: flex; flex-direction: column; align-items: flex-start; gap: 14px; }
    .empty-card p { margin: 0; font-size: 14px; line-height: 1.48; color: var(--text-secondary); }
    .rule-list, .builtin-list { display: flex; flex-direction: column; gap: 8px; }
    .rule-card { padding: 13px 14px; border-radius: 12px; background: var(--bg-surface); border: 1px solid var(--divider); display: flex; flex-direction: column; gap: 10px; }
    .rule-card.disabled { opacity: 0.58; }
    .rule-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
    .rule-info { flex: 1; min-width: 0; }
    .rule-info strong { font-size: 15px; display: block; margin-bottom: 3px; }
    .rule-pattern { font-size: 12px; color: var(--text-secondary); word-break: break-word; }
    code { font-family: var(--font-mono); font-size: 11px; color: var(--accent); }
    .rule-footer { display: flex; align-items: center; gap: 8px; }
    .hit-note { font-size: 12px; color: var(--text-secondary); flex: 1; }
    .rule-acts { display: flex; gap: 4px; }
    .mini-btn { width: 32px; height: 32px; border-radius: 50%; border: none; background: transparent; color: var(--text-secondary); display: grid; place-items: center; cursor: pointer; }
    .mini-btn.danger { color: #f06d6d; }
    .builtin-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 11px 13px; border-radius: 12px; background: var(--bg-surface); border: 1px solid var(--divider); }
    .b-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
    .b-text strong { font-size: 14px; }
    .b-text span { font-size: 12px; color: var(--text-secondary); line-height: 1.35; }
    .two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .rule-sheet { max-height: 85vh; overflow-y: auto; }
    .sheet-btns { display: flex; justify-content: flex-end; gap: 10px; margin-top: 8px; }
    .solid-btn, .outline-btn { display: inline-flex; align-items: center; gap: 6px; padding: 9px 18px; border-radius: 9999px; font-size: 14px; font-weight: 600; cursor: pointer; }
    .solid-btn { background: var(--accent); border: none; color: #fff; }
    .outline-btn { background: transparent; border: 1px solid var(--border-strong); color: var(--text-primary); }
    .spin { animation: rot 0.8s linear infinite; }
    @keyframes rot { to { transform: rotate(360deg); } }
  `,
})
export class RulesPageComponent implements OnInit {
  readonly store = inject(SyntheticDataService);
  private readonly settingsRepo = inject(SettingsRepository);
  private readonly db = inject(DatabaseService);
  private readonly smsSync = inject(SmsSyncService);
  private readonly toast = inject(ToastService);

  readonly builtInRules = BUILT_IN_RULES;
  readonly assignableCategories = MESSAGE_CATEGORIES.filter((c) => c.id !== 'all');
  readonly applying = signal(false);

  readonly editorOpen = signal(false);
  readonly editingId = signal<string | null>(null);
  readonly formName = signal('');
  readonly formField = signal<'sender' | 'body' | 'both'>('sender');
  readonly formType = signal<'contains' | 'exact' | 'prefix' | 'regex'>('contains');
  readonly formPattern = signal('');
  readonly formCategory = signal<CategoryId>('business');

  ngOnInit(): void {
    void this.loadFromDb();
  }

  openCreate(): void {
    this.editingId.set(null);
    this.formName.set('');
    this.formField.set('sender');
    this.formType.set('contains');
    this.formPattern.set('');
    this.formCategory.set('business');
    this.editorOpen.set(true);
  }

  openEdit(rule: ClassificationRuleItem): void {
    this.editingId.set(rule.id);
    this.formName.set(rule.name);
    this.formField.set(rule.matchField);
    this.formType.set(rule.matchType);
    this.formPattern.set(rule.pattern);
    this.formCategory.set(rule.targetCategoryId);
    this.editorOpen.set(true);
  }

  async saveRule(): Promise<void> {
    const pattern = this.formPattern().trim();
    if (!pattern) {
      this.toast.show('Enter a sender ID, keyword, or pattern', 'warning');
      return;
    }
    if (this.formType() === 'regex') {
      try {
        new RegExp(pattern, 'i');
      } catch {
        this.toast.show('Invalid regex pattern', 'warning');
        return;
      }
    }

    const name = this.formName().trim() || `${this.formCategory()} · ${pattern}`;
    const existingId = this.editingId();
    const id = existingId ?? `user_rule_${Date.now()}`;
    const now = Date.now();
    const existing = existingId ? this.store.rules().find((r) => r.id === existingId) : undefined;

    const item: ClassificationRuleItem = {
      id,
      name,
      matchField: this.formField(),
      matchType: this.formType(),
      pattern,
      targetCategoryId: this.formCategory(),
      isEnabled: existing?.isEnabled ?? true,
      hitCount: existing?.hitCount ?? 0,
    };

    if (Capacitor.isNativePlatform() && this.db.status() === 'ready') {
      const row: ClassificationRuleRow = {
        id: item.id,
        name: item.name,
        match_field: item.matchField,
        match_type: item.matchType,
        pattern: item.pattern,
        target_category_id: item.targetCategoryId,
        priority: 10,
        is_enabled: item.isEnabled ? 1 : 0,
        is_user_defined: 1,
        hit_count: item.hitCount,
        created_at: now,
        updated_at: now,
      };
      await this.settingsRepo.saveRule(row);
    }

    if (existingId) this.store.updateRule(item);
    else this.store.addRule(item);

    this.editorOpen.set(false);
    this.toast.show(
      existingId ? 'Rule updated — tap Apply now to re-sort' : 'Rule saved — tap Apply now to re-sort',
      'success'
    );
  }

  async toggleRule(rule: ClassificationRuleItem): Promise<void> {
    const next = !rule.isEnabled;
    this.store.toggleRule(rule.id);
    if (Capacitor.isNativePlatform() && this.db.status() === 'ready') {
      try {
        await this.settingsRepo.setRuleEnabled(rule.id, next);
      } catch {
        // ignore
      }
    }
  }

  async deleteRule(rule: ClassificationRuleItem): Promise<void> {
    this.store.deleteRule(rule.id);
    if (Capacitor.isNativePlatform() && this.db.status() === 'ready') {
      try {
        await this.settingsRepo.deleteRule(rule.id);
      } catch {
        // ignore
      }
    }
    this.toast.show('Rule deleted', 'info');
  }

  async applyRulesNow(): Promise<void> {
    if (this.applying()) return;
    if (!Capacitor.isNativePlatform() || this.db.status() !== 'ready') {
      this.toast.show('Rules will apply automatically on incoming SMS', 'info');
      return;
    }
    this.applying.set(true);
    try {
      const updated = await this.smsSync.reclassifyAllNonManual();
      this.toast.show(
        updated > 0 ? `Updated ${updated} message${updated === 1 ? '' : 's'}` : 'All messages already match rules',
        'success'
      );
    } catch {
      this.toast.show('Could not re-run rules', 'warning');
    } finally {
      this.applying.set(false);
    }
  }

  private async loadFromDb(): Promise<void> {
    if (!Capacitor.isNativePlatform() || this.db.status() !== 'ready') return;
    try {
      const rows = await this.settingsRepo.getAllRules();
      const mapped: ClassificationRuleItem[] = rows.map((r) => ({
        id: r.id,
        name: r.name,
        matchField: r.match_field,
        matchType: r.match_type,
        pattern: r.pattern,
        targetCategoryId: r.target_category_id as CategoryId,
        isEnabled: r.is_enabled === 1,
        hitCount: r.hit_count,
      }));
      this.store.rules.set(mapped);
    } catch {
      // keep existing state
    }
  }
}
