import { CategoryId } from './category.model';

export interface SmsMessageItem {
  id: number;
  conversationId: number;
  address: string;
  body: string;
  direction: 'incoming' | 'outgoing';
  timestampMs: number;
  isRead: boolean;
  isStarred: boolean;
  categoryId: CategoryId;
  categorySource: 'rule' | 'user_rule' | 'manual';
  simSlot?: 0 | 1;
  simLabel?: string;
  status: 'received' | 'sent' | 'delivered' | 'failed';
  otpCode?: string;
  otpExpiresInMin?: number;
  transactionId?: number;
}

export interface ConversationItem {
  id: number;
  senderAddress: string;
  displayName: string;
  initials: string;
  avatarColor: string;
  primaryCategoryId: CategoryId;
  lastMessagePreview: string;
  lastMessageAt: number;
  unreadCount: number;
  messageCount: number;
  isPinned: boolean;
  isArchived: boolean;
  isMuted: boolean;
  isBlocked: boolean;
  isImportant: boolean;
  defaultSimSlot: 0 | 1;
  defaultSubId?: number | null;
  draftText?: string | null;
}

export type TransactionType = 'debit' | 'credit' | 'refund' | 'bill_due';

export interface TransactionItem {
  id: number;
  messageId: number;
  conversationId: number;
  txType: TransactionType;
  amountMinor: number; // integer paise (INR)
  currency: 'INR';
  bankName: string;
  accountLast4: string;
  merchant: string;
  referenceNo?: string;
  balanceMinor?: number;
  timestampMs: number;
  confidence: number;
  isAmbiguous: boolean;
  isManualOverride: boolean;
  categoryTag: string;
}

export type ReminderType = 'bill' | 'travel' | 'appointment' | 'custom';
export type ReminderStatus = 'pending' | 'snoozed' | 'completed';

export interface ReminderItem {
  id: string;
  title: string;
  description: string;
  type: ReminderType;
  dueAtMs: number;
  recurrence?: 'daily' | 'weekly' | 'monthly' | 'yearly';
  status: ReminderStatus;
  amountMinor?: number;
  linkedMessageId?: number;
  linkedSender?: string;
}

export interface BlockedSenderItem {
  id: number;
  address: string;
  reason: string;
  blockedAtMs: number;
}

export interface ClassificationRuleItem {
  id: string;
  name: string;
  matchField: 'sender' | 'body' | 'both';
  matchType: 'exact' | 'contains' | 'prefix' | 'regex';
  pattern: string;
  targetCategoryId: CategoryId;
  isEnabled: boolean;
  hitCount: number;
}

export interface BackupHistoryItem {
  id: string;
  createdAtMs: number;
  backupType: 'manual' | 'daily' | 'weekly' | 'monthly';
  status: 'success' | 'failed';
  sizeBytes: number;
  messageCount: number;
  schemaVersion: number;
  keyId: string;
  errorMessage?: string;
}

export interface DashboardSectionConfig {
  id: 'kpis' | 'quickCategories' | 'recentOtp' | 'reminders' | 'finance' | 'recentChats';
  label: string;
  visible: boolean;
}
