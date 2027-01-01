import type { PluginListenerHandle } from '@capacitor/core';

export interface SystemSmsRecord {
  systemId: number;
  threadId: number;
  address: string;
  body: string;
  direction: 'incoming' | 'outgoing';
  timestampMs: number;
  dateSentMs?: number;
  isRead: boolean;
  isSeen: boolean;
  subId?: number;
  status: 'received' | 'sent' | 'delivered' | 'failed' | 'queued';
}

export interface DeviceContactItem {
  id: string;
  displayName: string;
  phoneNumber: string;
  label: string;
  photoUri?: string;
}

export interface SmsReaderPluginContract {
  checkPermissions(): Promise<{ readSms: string; readContacts: string }>;
  requestPermissions(): Promise<{ readSms: string; readContacts: string }>;
  getMessageCount(): Promise<{ total: number }>;
  getMessages(options: {
    limit: number;
    offset?: number;
    sinceTimestampMs?: number;
    beforeTimestampMs?: number;
    beforeSystemId?: number;
    includeTotal?: boolean;
    threadId?: number;
  }): Promise<{
    messages: SystemSmsRecord[];
    hasMore: boolean;
    totalCount: number;
    nextBeforeTimestampMs?: number;
    nextBeforeSystemId?: number;
  }>;
  resolveContacts(options: {
    phoneNumbers: string[];
  }): Promise<{ contacts: Record<string, { displayName: string; photoUri?: string }> }>;
  listContacts(options?: {
    query?: string;
    limit?: number;
  }): Promise<{ contacts: DeviceContactItem[]; permissionGranted: boolean }>;
  markThreadRead(options: { threadId: number; isRead: boolean }): Promise<{ updated: number }>;
  deleteThread(options: { threadId: number }): Promise<{ deleted: number }>;
  deleteMessage(options: { systemId: number }): Promise<{ deleted: boolean }>;
}

export interface IncomingSmsEvent {
  systemId?: number;
  threadId?: number;
  notificationId?: number;
  address: string;
  body: string;
  timestampMs: number;
  subId?: number;
  isDefaultHandler: boolean;
}

export interface SmsReceiverPluginContract {
  startListening(): Promise<void>;
  stopListening(): Promise<void>;
  drainPendingEvents(): Promise<{ events: IncomingSmsEvent[] }>;
  addListener(
    eventName: 'smsReceived',
    listenerFunc: (event: IncomingSmsEvent) => void
  ): Promise<PluginListenerHandle>;
}

export interface SimInfo {
  subscriptionId: number;
  simSlotIndex: number;
  displayName: string;
  carrierName: string;
  isDefaultSms: boolean;
}

export interface SmsSendStatusEvent {
  clientRequestId: string;
  stage: 'sent' | 'delivered' | 'failed';
  errorCode?: string;
}

export interface SmsSenderPluginContract {
  getAvailableSims(): Promise<{ sims: SimInfo[] }>;
  sendSms(options: {
    clientRequestId: string;
    address: string;
    body: string;
    subscriptionId?: number;
  }): Promise<{ accepted: boolean; partsCount: number; systemId?: number; threadId?: number }>;
  scheduleSms(options: {
    scheduledId: string;
    address: string;
    body: string;
    triggerAtMs: number;
    subscriptionId?: number;
  }): Promise<{ scheduled: boolean }>;
  cancelScheduledSms(options: { scheduledId: string }): Promise<void>;
  addListener(
    eventName: 'smsSendStatus',
    listenerFunc: (event: SmsSendStatusEvent) => void
  ): Promise<PluginListenerHandle>;
}

export interface SmsRolePluginContract {
  getRoleStatus(): Promise<{
    isAvailable: boolean;
    isDefaultSmsApp: boolean;
    currentDefaultPackage?: string;
  }>;
  requestDefaultSmsRole(): Promise<{ granted: boolean }>;
  openDefaultAppsSettings(): Promise<void>;
  openAppSettings(): Promise<void>;
}

export interface RestoreSmsItem {
  address: string;
  body: string;
  direction: 'incoming' | 'outgoing';
  timestampMs: number;
  dateSentMs?: number;
  isRead: boolean;
  subId?: number;
}

export interface SmsRestorePluginContract {
  canRestoreToSystem(): Promise<{ allowed: boolean; reason?: string }>;
  restoreBatch(options: {
    messages: RestoreSmsItem[];
    skipDuplicates: boolean;
  }): Promise<{ inserted: number; skipped: number; failed: number }>;
  getExistingSignatures(options: { sinceTimestampMs?: number }): Promise<{ count: number }>;
}

export interface ScheduleReminderOptions {
  reminderId: string;
  title: string;
  body: string;
  triggerAtMs: number;
  channelId: 'reminders' | 'bills' | 'travel';
  recurrence?: 'daily' | 'weekly' | 'monthly' | 'yearly';
}

export interface NotificationOpenTarget {
  sender?: string;
  conversationId?: number;
}

export interface NotificationActionEvent {
  type: 'mark_read' | 'delete' | 'reply' | 'scheduled_sent';
  systemSmsId?: number;
  sender?: string;
  timestampMs?: number;
  body?: string;
  scheduledId?: string;
  subId?: number;
  status?: 'sent' | 'failed';
  createdAtMs?: number;
}

export interface NotificationPluginContract {
  checkPermission(): Promise<{ granted: boolean }>;
  requestPermission(): Promise<{ granted: boolean }>;
  ensureChannels(): Promise<void>;
  showSmsNotification(options: {
    notificationId: number;
    conversationId: number;
    sender: string;
    preview: string;
    categoryId: string;
    otpCode?: string;
    fullBody?: string;
    systemSmsId?: number;
    timestampMs?: number;
  }): Promise<void>;
  cancelNotification(options: { notificationId: number }): Promise<void>;
  scheduleReminder(options: ScheduleReminderOptions): Promise<{ scheduled: boolean }>;
  cancelReminder(options: { reminderId: string }): Promise<void>;
  openNotificationSettings(): Promise<void>;
  consumePendingOpen(): Promise<{ target?: NotificationOpenTarget }>;
  drainPendingActions(): Promise<{ actions: NotificationActionEvent[] }>;
  addListener(
    eventName: 'notificationOpened',
    listenerFunc: (target: NotificationOpenTarget) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'notificationAction',
    listenerFunc: (action: NotificationActionEvent) => void
  ): Promise<PluginListenerHandle>;
}

export interface SecureStoragePluginContract {
  set(options: { key: string; value: string }): Promise<void>;
  get(options: { key: string }): Promise<{ value: string | null }>;
  remove(options: { key: string }): Promise<void>;
  has(options: { key: string }): Promise<{ exists: boolean }>;
  setScreenSecurity(options: { enabled: boolean }): Promise<{ enabled: boolean }>;
  isBiometricAvailable(): Promise<{ available: boolean; biometryType: 'strong' | 'none' }>;
  authenticateBiometric(options: { title: string; subtitle?: string }): Promise<{ authenticated: boolean }>;
}

export interface DeviceInfoPluginContract {
  getInfo(): Promise<{
    manufacturer: string;
    model: string;
    androidVersion: string;
    sdkInt: number;
    appVersion: string;
    appBuild: string;
    isBatteryOptimizationIgnored: boolean;
    hasDualSim: boolean;
    supportsDynamicColor: boolean;
  }>;
  requestIgnoreBatteryOptimization(): Promise<{ opened: boolean }>;
  getNetworkType(): Promise<{ connected: boolean; isWifi: boolean }>;
}

export interface PickedMediaResult {
  fileName: string;
  displayName: string;
  mimeType: string;
  sizeBytes: number;
  previewDataUrl?: string;
}

export interface MediaPickerPluginContract {
  capturePhoto(): Promise<PickedMediaResult>;
  pickFromGallery(): Promise<PickedMediaResult>;
  pickGif(): Promise<PickedMediaResult>;
  shareWithSystem(options: {
    recipients: string[];
    text: string;
    fileName?: string;
    mimeType?: string;
  }): Promise<{ opened: boolean }>;
}

export interface GoogleAuthPluginContract {
  authorize(): Promise<{ accessToken: string }>;
  getAccessTokenSilent(): Promise<{ accessToken: string }>;
}

export interface UpdateProgressEvent {
  progress: number;
  downloadedBytes: number;
  totalBytes: number;
  phase: 'downloading' | 'verifying' | 'installing';
}

export interface AppUpdaterPluginContract {
  canInstallPackages(): Promise<{ granted: boolean }>;
  openInstallPermissionSettings(): Promise<{ opened: boolean }>;
  downloadAndInstall(options: {
    apkUrl: string;
    fileName: string;
    expectedSha256?: string;
  }): Promise<{ started: boolean; sha256: string }>;
  clearCachedUpdates(): Promise<{ cleared: boolean }>;
  addListener(
    eventName: 'downloadProgress',
    listenerFunc: (event: UpdateProgressEvent) => void
  ): Promise<{ remove: () => Promise<void> }>;
}
