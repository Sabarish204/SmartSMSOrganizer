# SmartSMS Organizer — Native Android SMS Integration & Plugin Contracts

## 1. Platform Target & Android 16 (API 36) Notes

- **Primary Device:** OnePlus 15R — OxygenOS 16.0 (Android 16, API 36), Snapdragon 8 Gen 5, Dual nano-SIM, In-Display Fingerprint, X-axis linear motor.
- **SDK Targets:** `minSdkVersion = 26` (Android 8.0), `compileSdkVersion = 36`, `targetSdkVersion = 36`.
- **Android 16 Edge-to-Edge:** `windowOptOutEdgeToEdgeEnforcement` is deprecated and disabled on API 36. Layouts MUST use Capacitor 8's `SystemBars` plugin + CSS `env(safe-area-inset-*)` tokens.
- **Package Name:** `com.smartsms.organizer`
- **Kotlin Plugin Package:** `com.smartsms.organizer.nativeplugins` (under `android/app/src/main/java/nativeplugins/` per repository layout; namespace/package aligned cleanly in Phase 4).

---

## 2. Default SMS App Requirements (Android Contract)

SmartSMS Organizer MUST NOT prompt for `RoleManager.ROLE_SMS` until **all** mandatory Android components are implemented and tested (Phase 4):

| Component | Manifest Requirement | Purpose |
|---|---|---|
| `SmsDeliverReceiver` | `<receiver>` with `BROADCAST_SMS` permission + intent filter `android.provider.Telephony.SMS_DELIVER` | Receives incoming SMS when app **is** default SMS app; responsible for writing to Telephony SMS Provider |
| `MmsWapPushDeliverReceiver` | `<receiver>` with `BROADCAST_WAP_PUSH` permission + `WAP_PUSH_DELIVER` (`application/vnd.wap.mms-message`) | Required by Android to qualify as default SMS handler (gracefully logs metadata/notifies unsupported MMS media if deferred) |
| `SmsReceivedReceiver` | `<receiver>` with `SMS_RECEIVED` intent filter | Fallback notification listener when app is **not** default SMS app (read-only mode) |
| `MainActivity` (or `ComposeSmsActivity`) | `<intent-filter>` for `ACTION_SEND`, `ACTION_SENDTO` with schemes `sms`, `smsto`, `mms`, `mmsto` | Handles "send SMS" intents from other apps (Contacts, Dialer, Browser) |
| `HeadlessSmsSendService` | `<service>` with `SEND_RESPOND_VIA_MESSAGE` permission + `ACTION_RESPOND_VIA_MESSAGE` for `sms`, `smsto`, `mms`, `mmsto` | Quick-reply SMS when rejecting incoming phone calls |
| `RoleManager` check | `roleManager.isRoleAvailable(ROLE_SMS)` + `createRequestRoleIntent(ROLE_SMS)` | Android 10+ default SMS prompt (with `Telephony.Sms.Intents.ACTION_CHANGE_DEFAULT` fallback for API 26–28) |

### Required Runtime Permissions (Least Privilege)
- `READ_SMS` — read existing system SMS provider.
- `RECEIVE_SMS` — receive incoming SMS broadcasts.
- `SEND_SMS` — send outgoing SMS via `SmsManager`.
- `READ_PHONE_STATE` — enumerate active dual-SIM subscriptions (`SubscriptionManager`) for SIM picker.
- `READ_CONTACTS` — optional, requested only when user enables contact name resolution.
- `POST_NOTIFICATIONS` — Android 13+ notification permission for incoming SMS and reminders.
- `RECEIVE_BOOT_COMPLETED` — reschedule reminders / WorkManager tasks after reboot.
- `USE_BIOMETRIC` — optional biometric app lock via AndroidX `BiometricPrompt`.
- `INTERNET`, `ACCESS_NETWORK_STATE` — strictly for optional Google Drive backup/restore and Wi-Fi-only check.

> Explicitly **NOT** requested: `ACCESS_FINE_LOCATION`, `READ_CALL_LOG`, `CAMERA`, `RECORD_AUDIO`, `READ_EXTERNAL_STORAGE` (unnecessary).

---

## 3. Dual-SIM Strategy (No Hardcoding)

- Enumerate SIMs dynamically via `SubscriptionManager.activeSubscriptionInfoList` (requires `READ_PHONE_STATE`; gracefully returns `[]` if denied or single-SIM).
- Each SIM exposes `{ subscriptionId, simSlotIndex, displayName, carrierName, isDefaultSms }`.
- Outgoing messages pass optional `subscriptionId`.
  - Android 12+ (`API 31+`): `context.getSystemService(SmsManager::class.java).createForSubscriptionId(subId)`.
  - API 26–30: `SmsManager.getSmsManagerForSubscriptionId(subId)`.
- Never assume slot 0/1 corresponds to a specific carrier or device brand.

---

## 4. Custom Capacitor Plugin Contracts (TypeScript ↔ Kotlin)

All 8 plugins live under `android/app/src/main/java/nativeplugins/` with matching strongly-typed TypeScript interfaces and web mock implementations under `src/app/core/native/`.

Every plugin method:
- Checks required runtime permissions and rejects with typed error code (`PERMISSION_DENIED`, `NOT_DEFAULT_SMS_APP`, `SIM_UNAVAILABLE`, `INVALID_ARGUMENT`, `PLATFORM_ERROR`).
- Dispatches I/O and `ContentResolver` queries off the main thread (`Dispatchers.IO`).
- Never logs SMS bodies, OTP codes, phone numbers, or secrets in `Log.*`.

### 4.1 `SmsReaderPlugin`
Reads system SMS provider, threads, and contact names with pagination.

```ts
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
  simSlot?: number;
  status: 'received' | 'sent' | 'delivered' | 'failed' | 'queued';
}

export interface SmsReaderPlugin {
  checkPermissions(): Promise<{ readSms: string; readContacts: string }>;
  requestPermissions(): Promise<{ readSms: string; readContacts: string }>;
  getMessages(options: {
    limit: number;
    offset?: number;
    sinceTimestampMs?: number;
    threadId?: number;
  }): Promise<{ messages: SystemSmsRecord[]; hasMore: boolean; totalCount: number }>;
  getMessageCount(): Promise<{ total: number }>;
  resolveContacts(options: {
    phoneNumbers: string[];
  }): Promise<{ contacts: Record<string, { displayName: string; photoUri?: string }> }>;
  markThreadRead(options: { threadId: number; isRead: boolean }): Promise<{ updated: number }>;
  deleteThread(options: { threadId: number }): Promise<{ deleted: number }>;
  deleteMessage(options: { systemId: number }): Promise<{ deleted: boolean }>;
}
```

### 4.2 `SmsReceiverPlugin`
Bridges native `SMS_DELIVER` / `SMS_RECEIVED` broadcasts to Angular via Capacitor event listeners and queues headless arrivals while WebView is terminated.

```ts
export interface IncomingSmsEvent {
  systemId?: number;
  threadId?: number;
  address: string;
  body: string;
  timestampMs: number;
  subId?: number;
  simSlot?: number;
  isDefaultHandler: boolean;
}

export interface SmsReceiverPlugin {
  startListening(): Promise<void>;
  stopListening(): Promise<void>;
  drainPendingEvents(): Promise<{ events: IncomingSmsEvent[] }>;
  addListener(
    eventName: 'smsReceived',
    listenerFunc: (event: IncomingSmsEvent) => void
  ): Promise<PluginListenerHandle>;
}
```

> **Background guarantee:** When an SMS arrives while Angular/WebView is killed, `SmsDeliverReceiver` writes it to the system SMS provider, queues a lightweight event reference in a native Room/SharedPreferences buffer (or reads delta via `sinceTimestampMs` on next launch), triggers the native notification (with category-aware OTP copy action), and notifies Angular via `smsReceived` if the bridge is live.

### 4.3 `SmsSenderPlugin`
Sends single and multipart SMS with SIM selection and sent/delivered status events.

```ts
export interface SimInfo {
  subscriptionId: number;
  simSlotIndex: number;
  displayName: string;
  carrierName: string;
  isDefaultSms: boolean;
}

export interface SmsSendStatusEvent {
  clientRequestId: string;
  systemId?: number;
  stage: 'sent' | 'delivered' | 'failed';
  errorCode?: string;
}

export interface SmsSenderPlugin {
  getAvailableSims(): Promise<{ sims: SimInfo[] }>;
  sendSms(options: {
    clientRequestId: string;
    address: string;
    body: string;
    subscriptionId?: number;
  }): Promise<{ accepted: boolean; partsCount: number; systemId?: number; threadId?: number }>;
  addListener(
    eventName: 'smsSendStatus',
    listenerFunc: (event: SmsSendStatusEvent) => void
  ): Promise<PluginListenerHandle>;
}
```

### 4.4 `SmsRolePlugin`
Checks and requests the Android Default SMS App role.

```ts
export interface SmsRolePlugin {
  getRoleStatus(): Promise<{
    isAvailable: boolean;
    isDefaultSmsApp: boolean;
    currentDefaultPackage?: string;
  }>;
  requestDefaultSmsRole(): Promise<{ granted: boolean }>;
  openDefaultAppsSettings(): Promise<void>;
}
```

### 4.5 `SmsRestorePlugin`
Restores SMS records into the Android Telephony SMS Provider (**requires Default SMS App role**).

```ts
export interface RestoreSmsItem {
  address: string;
  body: string;
  direction: 'incoming' | 'outgoing';
  timestampMs: number;
  dateSentMs?: number;
  isRead: boolean;
  subId?: number;
}

export interface SmsRestorePlugin {
  canRestoreToSystem(): Promise<{ allowed: boolean; reason?: string }>;
  restoreBatch(options: {
    messages: RestoreSmsItem[];
    skipDuplicates: boolean;
  }): Promise<{ inserted: number; skipped: number; failed: number }>;
  getExistingSignatures(options: {
    sinceTimestampMs?: number;
  }): Promise<{ count: number }>;
}
```

### 4.6 `NotificationPlugin`
Manages Android notification channels, category-aware SMS notifications (including masked/copy-OTP actions), and reminder scheduling via `WorkManager` / `AlarmManager`.

```ts
export interface ScheduleReminderOptions {
  reminderId: string;
  title: string;
  body: string;
  triggerAtMs: number;
  channelId: 'reminders' | 'bills' | 'travel';
  recurrence?: 'daily' | 'weekly' | 'monthly' | 'yearly';
}

export interface NotificationPlugin {
  checkPermission(): Promise<{ granted: boolean }>;
  requestPermission(): Promise<{ granted: boolean }>;
  ensureChannels(): Promise<void>;
  showSmsNotification(options: {
    notificationId: number;
    conversationId: number;
    sender: string;
    preview: string;
    categoryId: string;
    otpCode?: string;               // Enables "Copy OTP" action without logging value
  }): Promise<void>;
  cancelNotification(options: { notificationId: number }): Promise<void>;
  scheduleReminder(options: ScheduleReminderOptions): Promise<{ scheduled: boolean }>;
  cancelReminder(options: { reminderId: string }): Promise<void>;
  openNotificationSettings(): Promise<void>;
}
```

### 4.7 `SecureStoragePlugin`
Hardware-backed Android Keystore wrapper (AES-256-GCM) for OAuth tokens, backup metadata keys, and app lock settings — plus `BiometricPrompt`.

```ts
export interface SecureStoragePlugin {
  set(options: { key: string; value: string }): Promise<void>;
  get(options: { key: string }): Promise<{ value: string | null }>;
  remove(options: { key: string }): Promise<void>;
  has(options: { key: string }): Promise<{ exists: boolean }>;
  isBiometricAvailable(): Promise<{ available: boolean; biometryType: 'fingerprint' | 'face' | 'strong' | 'none' }>;
  authenticateBiometric(options: { title: string; subtitle?: string }): Promise<{ authenticated: boolean }>;
}
```

### 4.8 `DeviceInfoPlugin`
Provides device/runtime diagnostics without exposing personal identifiers.

```ts
export interface DeviceInfoPlugin {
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
```

---

## 5. OnePlus 15R (OxygenOS 16) Specific Considerations

- **Battery Management:** OxygenOS aggressively restricts background apps. Settings will include a guided battery-optimization exemption link (`DeviceInfoPlugin.requestIgnoreBatteryOptimization`) for reliable reminder delivery and scheduled backups.
- **Dual nano-SIM:** Both slots surfaced dynamically through `SmsSenderPlugin.getAvailableSims()`.
- **High-refresh display (165 Hz):** Use CSS `transform`/`opacity` animations, virtual scrolling on large lists, and `content-visibility: auto` where beneficial so scrolling stays fluid.
- **Haptics:** Use `@capacitor/haptics` light impact feedback for swipe actions, OTP copy, and tab switches (calibrated well for the X-axis linear motor).
