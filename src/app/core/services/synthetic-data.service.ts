import { Injectable, computed, signal } from '@angular/core';
import { createSyntheticSeed } from '../../../testing/synthetic-sms.generator';
import { CategoryId } from '../models/category.model';
import {
  BackupHistoryItem,
  BlockedSenderItem,
  ClassificationRuleItem,
  ConversationItem,
  DashboardSectionConfig,
  ReminderItem,
  ReminderType,
  SmsMessageItem,
  TransactionItem,
} from '../models/sms.model';

const DEFAULT_DASHBOARD_SECTIONS: DashboardSectionConfig[] = [
  { id: 'kpis', label: 'Overview KPIs', visible: true },
  { id: 'quickCategories', label: 'Quick Category Filters', visible: true },
  { id: 'recentOtp', label: 'Recent OTPs', visible: true },
  { id: 'reminders', label: 'Upcoming Reminders', visible: true },
  { id: 'finance', label: 'Financial Activity', visible: true },
  { id: 'recentChats', label: 'Recent Conversations', visible: true },
];

/**
 * In-memory reactive store powered by synthetic data for Phase 2 UI.
 * Phase 3 replaces the backing persistence with SQLite DAOs & repositories.
 */
@Injectable({ providedIn: 'root' })
export class SyntheticDataService {
  private readonly seed = createSyntheticSeed();

  readonly conversations = signal<ConversationItem[]>(this.seed.conversations);
  readonly messages = signal<SmsMessageItem[]>(this.seed.messages);
  readonly transactions = signal<TransactionItem[]>(this.seed.transactions);
  readonly reminders = signal<ReminderItem[]>(this.seed.reminders);
  readonly blockedSenders = signal<BlockedSenderItem[]>(this.seed.blockedSenders);
  readonly rules = signal<ClassificationRuleItem[]>(this.seed.rules);
  readonly backupHistory = signal<BackupHistoryItem[]>(this.seed.backupHistory);
  readonly searchHistory = signal<string[]>(['HDFC', 'IndiGo', 'Blue Tokai', 'OTP']);
  readonly dashboardSections = signal<DashboardSectionConfig[]>(DEFAULT_DASHBOARD_SECTIONS);

  readonly dataSource = signal<'synthetic' | 'device'>('synthetic');
  readonly readSmsPermission = signal<'unknown' | 'prompt' | 'granted' | 'denied'>('unknown');
  readonly isDefaultSmsApp = signal(false);

  // Local UI preferences (preview until Phase 3/7/9)
  readonly otpAutoCleanupEnabled = signal(false);
  readonly otpRetentionDays = signal<number>(7);
  readonly hideSensitivePreviews = signal(true);
  readonly biometricLockEnabled = signal(false);
  readonly blockScreenshotsEnabled = signal(false);
  readonly defaultSimSlot = signal<0 | 1>(0);
  readonly isDriveConnectedPreview = signal(true);
  readonly backupFrequency = signal<'manual' | 'daily' | 'weekly' | 'monthly'>('daily');
  readonly backupWifiOnly = signal(true);
  readonly showFinanceBalances = signal(true);
  readonly financeSecurityEnabled = signal(false);
  readonly showQuickReplies = signal(true);
  readonly swipeAction = signal<'tab_change' | 'archive_read'>('tab_change');
  readonly activeMessagesTab = signal<'personal' | 'transactions' | 'promotions' | 'starred' | 'otp'>('personal');
  readonly messagesScrollByTab: Record<string, number> = {};
  readonly messagesPageLimitByTab: Record<string, number> = {};

  clearForDeviceMode(): void {
    this.dataSource.set('device');
    this.conversations.set([]);
    this.messages.set([]);
    this.transactions.set([]);
    this.reminders.set([]);
    this.blockedSenders.set([]);
    this.rules.set([]);
    this.backupHistory.set([]);
    this.searchHistory.set([]);
  }

  hydrateDeviceData(payload: {
    conversations: ConversationItem[];
    messages: SmsMessageItem[];
    transactions: TransactionItem[];
    reminders: ReminderItem[];
    blockedSenders: BlockedSenderItem[];
    rules: ClassificationRuleItem[];
  }): void {
    this.dataSource.set('device');
    this.conversations.set(payload.conversations);
    this.messages.set(payload.messages);
    this.transactions.set(payload.transactions);
    this.reminders.set(payload.reminders);
    this.blockedSenders.set(payload.blockedSenders);
    this.rules.set(payload.rules);
  }

  readonly totalMessages = computed(() =>
    this.conversations().reduce((sum, c) => sum + c.messageCount, 0)
  );
  readonly unreadMessages = computed(() =>
    this.conversations()
      .filter((c) => !c.isArchived && !c.isBlocked)
      .reduce((sum, c) => sum + c.unreadCount, 0)
  );
  readonly importantCount = computed(
    () => this.conversations().filter((c) => c.isImportant && !c.isBlocked).length
  );
  readonly otpMessages = computed(() =>
    this.messages()
      .filter((m) => Boolean(m.otpCode))
      .sort((a, b) => b.timestampMs - a.timestampMs)
  );
  readonly upcomingReminders = computed(() =>
    this.reminders()
      .filter((r) => r.status !== 'completed')
      .sort((a, b) => a.dueAtMs - b.dueAtMs)
  );
  readonly totalDebitMinor = computed(() =>
    this.transactions()
      .filter((t) => t.txType === 'debit')
      .reduce((sum, t) => sum + t.amountMinor, 0)
  );
  readonly totalCreditMinor = computed(() =>
    this.transactions()
      .filter((t) => t.txType === 'credit' || t.txType === 'refund')
      .reduce((sum, t) => sum + t.amountMinor, 0)
  );

  readonly categoryCounts = computed<Record<CategoryId, number>>(() => {
    const counts: Record<CategoryId, number> = {
      all: 0,
      personal: 0,
      banking: 0,
      transactions: 0,
      otp: 0,
      bills: 0,
      promotions: 0,
      offers: 0,
      travel: 0,
      business: 0,
      spam: 0,
      unknown: 0,
    };
    for (const msg of this.messages()) {
      counts.all += 1;
      counts[msg.categoryId] += 1;
    }
    return counts;
  });

  getConversation(id: number): ConversationItem | undefined {
    return this.conversations().find((c) => c.id === id);
  }

  getMessagesForConversation(conversationId: number): SmsMessageItem[] {
    return this.messages()
      .filter((m) => m.conversationId === conversationId)
      .sort((a, b) => a.timestampMs - b.timestampMs);
  }

  getTransaction(id: number): TransactionItem | undefined {
    return this.transactions().find((t) => t.id === id);
  }

  togglePin(conversationId: number): void {
    this.conversations.update((list) =>
      list.map((c) => (c.id === conversationId ? { ...c, isPinned: !c.isPinned } : c))
    );
  }

  toggleArchive(conversationId: number): void {
    this.conversations.update((list) =>
      list.map((c) => (c.id === conversationId ? { ...c, isArchived: !c.isArchived } : c))
    );
  }

  toggleMute(conversationId: number): void {
    this.conversations.update((list) =>
      list.map((c) => (c.id === conversationId ? { ...c, isMuted: !c.isMuted } : c))
    );
  }

  setConversationCategory(conversationId: number, categoryId: CategoryId): void {
    this.conversations.update((list) =>
      list.map((c) => (c.id === conversationId ? { ...c, primaryCategoryId: categoryId } : c))
    );
  }

  toggleRead(conversationId: number): void {
    this.conversations.update((list) =>
      list.map((c) =>
        c.id === conversationId ? { ...c, unreadCount: c.unreadCount > 0 ? 0 : 1 } : c
      )
    );
  }

  markConversationRead(conversationId: number): void {
    this.conversations.update((list) =>
      list.map((c) => (c.id === conversationId ? { ...c, unreadCount: 0 } : c))
    );
    this.messages.update((list) =>
      list.map((m) => (m.conversationId === conversationId ? { ...m, isRead: true } : m))
    );
  }

  markAllRead(): void {
    this.conversations.update((list) => list.map((c) => ({ ...c, unreadCount: 0 })));
    this.messages.update((list) => list.map((m) => (m.isRead ? m : { ...m, isRead: true })));
  }

  deleteConversation(conversationId: number): void {
    this.conversations.update((list) => list.filter((c) => c.id !== conversationId));
    this.messages.update((list) => list.filter((m) => m.conversationId !== conversationId));
  }

  deleteMessage(messageId: number): void {
    const target = this.messages().find((m) => m.id === messageId);
    if (!target) return;
    const remaining = this.messages().filter((m) => m.id !== messageId);
    this.messages.set(remaining);

    const convRemaining = remaining
      .filter((m) => m.conversationId === target.conversationId)
      .sort((a, b) => b.timestampMs - a.timestampMs);

    if (convRemaining.length === 0) {
      this.conversations.update((list) => list.filter((c) => c.id !== target.conversationId));
      return;
    }

    const latest = convRemaining[0];
    this.conversations.update((list) =>
      list.map((c) =>
        c.id === target.conversationId
          ? {
              ...c,
              messageCount: convRemaining.length,
              lastMessagePreview: latest.body,
              lastMessageAt: latest.timestampMs,
              unreadCount: convRemaining.filter((m) => !m.isRead && m.direction === 'incoming')
                .length,
            }
          : c
      )
    );
  }

  toggleStarMessage(messageId: number): void {
    this.messages.update((list) =>
      list.map((m) => (m.id === messageId ? { ...m, isStarred: !m.isStarred } : m))
    );
  }

  overrideMessageCategory(messageId: number, categoryId: CategoryId): void {
    this.messages.update((list) =>
      list.map((m) =>
        m.id === messageId ? { ...m, categoryId, categorySource: 'manual' } : m
      )
    );
  }

  sendSyntheticReply(conversationId: number, body: string, simSlot: 0 | 1): void {
    const trimmed = body.trim();
    const conv = this.getConversation(conversationId);
    if (!trimmed || !conv) return;
    const now = Date.now();
    const newMsg: SmsMessageItem = {
      id: now,
      conversationId,
      address: conv.senderAddress,
      body: trimmed,
      direction: 'outgoing',
      timestampMs: now,
      isRead: true,
      isStarred: false,
      categoryId: conv.primaryCategoryId,
      categorySource: 'rule',
      simSlot,
      simLabel: simSlot === 0 ? 'SIM 1' : 'SIM 2',
      status: 'sent',
    };
    this.messages.update((list) => [...list, newMsg]);
    this.conversations.update((list) =>
      list.map((c) =>
        c.id === conversationId
          ? {
              ...c,
              lastMessagePreview: trimmed,
              lastMessageAt: now,
              messageCount: c.messageCount + 1,
              defaultSimSlot: simSlot,
            }
          : c
      )
    );
  }

  updateTransaction(
    id: number,
    patch: Pick<TransactionItem, 'merchant' | 'amountMinor' | 'categoryTag' | 'txType'>
  ): void {
    this.transactions.update((list) =>
      list.map((t) =>
        t.id === id ? { ...t, ...patch, isManualOverride: true, isAmbiguous: false } : t
      )
    );
  }

  addReminder(input: {
    title: string;
    description: string;
    type: ReminderType;
    dueAtMs: number;
    recurrence?: 'daily' | 'weekly' | 'monthly' | 'yearly';
    linkedMessageId?: number;
    linkedSender?: string;
  }): void {
    const item: ReminderItem = {
      id: `rem-${Date.now()}`,
      title: input.title.trim(),
      description: input.description.trim(),
      type: input.type,
      dueAtMs: input.dueAtMs,
      recurrence: input.recurrence,
      status: 'pending',
      linkedMessageId: input.linkedMessageId,
      linkedSender: input.linkedSender,
    };
    this.reminders.update((list) => [item, ...list]);
  }

  toggleReminderComplete(id: string): void {
    this.reminders.update((list) =>
      list.map((r) =>
        r.id === id
          ? { ...r, status: r.status === 'completed' ? 'pending' : 'completed' }
          : r
      )
    );
  }

  snoozeReminder(id: string, addMs: number): void {
    this.reminders.update((list) =>
      list.map((r) =>
        r.id === id ? { ...r, dueAtMs: Math.max(Date.now(), r.dueAtMs) + addMs, status: 'snoozed' } : r
      )
    );
  }

  deleteReminder(id: string): void {
    this.reminders.update((list) => list.filter((r) => r.id !== id));
  }

  blockSender(address: string, reason = 'Manually blocked'): void {
    const clean = address.trim();
    if (!clean) return;
    const exists = this.blockedSenders().some(
      (b) => b.address.toLowerCase() === clean.toLowerCase()
    );
    if (!exists) {
      this.blockedSenders.update((list) => [
        { id: Date.now(), address: clean, reason, blockedAtMs: Date.now() },
        ...list,
      ]);
    }
    this.conversations.update((list) =>
      list.map((c) =>
        c.senderAddress.toLowerCase() === clean.toLowerCase()
          ? { ...c, isBlocked: true, primaryCategoryId: 'spam' }
          : c
      )
    );
  }

  unblockSender(id: number): void {
    const target = this.blockedSenders().find((b) => b.id === id);
    this.blockedSenders.update((list) => list.filter((b) => b.id !== id));
    if (target) {
      this.conversations.update((list) =>
        list.map((c) =>
          c.senderAddress.toLowerCase() === target.address.toLowerCase()
            ? { ...c, isBlocked: false }
            : c
        )
      );
    }
  }

  toggleRule(id: string): void {
    this.rules.update((list) =>
      list.map((r) => (r.id === id ? { ...r, isEnabled: !r.isEnabled } : r))
    );
  }

  addRule(rule: ClassificationRuleItem): void {
    this.rules.update((list) => [rule, ...list]);
  }

  updateRule(rule: ClassificationRuleItem): void {
    this.rules.update((list) => list.map((r) => (r.id === rule.id ? rule : r)));
  }

  deleteRule(id: string): void {
    this.rules.update((list) => list.filter((r) => r.id !== id));
  }

  addSearchHistory(query: string): void {
    const trimmed = query.trim();
    if (!trimmed) return;
    this.searchHistory.update((list) =>
      [trimmed, ...list.filter((q) => q.toLowerCase() !== trimmed.toLowerCase())].slice(0, 8)
    );
  }

  clearSearchHistory(): void {
    this.searchHistory.set([]);
  }

  toggleDashboardSection(id: DashboardSectionConfig['id']): void {
    this.dashboardSections.update((list) =>
      list.map((s) => (s.id === id ? { ...s, visible: !s.visible } : s))
    );
  }

  moveDashboardSection(id: DashboardSectionConfig['id'], direction: -1 | 1): void {
    this.dashboardSections.update((list) => {
      const idx = list.findIndex((s) => s.id === id);
      const nextIdx = idx + direction;
      if (idx < 0 || nextIdx < 0 || nextIdx >= list.length) return list;
      const copy = [...list];
      const [moved] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, moved);
      return copy;
    });
  }

  setDraft(conversationId: number, draftText: string): void {
    const clean = draftText.trim().length > 0 ? draftText : null;
    this.conversations.update((list) =>
      list.map((c) => (c.id === conversationId ? { ...c, draftText: clean } : c))
    );
  }

  setConversationDefaultSim(conversationId: number, slot: 0 | 1, subId?: number | null): void {
    this.conversations.update((list) =>
      list.map((c) =>
        c.id === conversationId
          ? { ...c, defaultSimSlot: slot, defaultSubId: subId ?? c.defaultSubId }
          : c
      )
    );
  }
}
