import { InjectionToken } from '@angular/core';
import { registerPlugin } from '@capacitor/core';
import type {
  AppUpdaterPluginContract,
  DeviceInfoPluginContract,
  GoogleAuthPluginContract,
  MediaPickerPluginContract,
  NotificationPluginContract,
  SecureStoragePluginContract,
  SmsReaderPluginContract,
  SmsReceiverPluginContract,
  SmsRestorePluginContract,
  SmsRolePluginContract,
  SmsSenderPluginContract,
} from './plugins.types';

export const SmsReaderNative = registerPlugin<SmsReaderPluginContract>('SmsReader', {
  web: async () => ({
    checkPermissions: async () => ({ readSms: 'prompt', readContacts: 'prompt' }),
    requestPermissions: async () => ({ readSms: 'denied', readContacts: 'denied' }),
    getMessageCount: async () => ({ total: 0 }),
    getMessages: async () => ({ messages: [], hasMore: false, totalCount: 0 }),
    resolveContacts: async () => ({ contacts: {} }),
    listContacts: async () => ({ contacts: [], permissionGranted: false }),
    markThreadRead: async () => ({ updated: 0 }),
    deleteThread: async () => ({ deleted: 0 }),
    deleteMessage: async () => ({ deleted: false }),
  }),
});

export const SmsReceiverNative = registerPlugin<SmsReceiverPluginContract>('SmsReceiver', {
  web: async () => ({
    startListening: async () => undefined,
    stopListening: async () => undefined,
    drainPendingEvents: async () => ({ events: [] }),
    addListener: async () => ({ remove: async () => undefined }),
  }),
});

export const SmsSenderNative = registerPlugin<SmsSenderPluginContract>('SmsSender', {
  web: async () => ({
    getAvailableSims: async () => ({ sims: [] }),
    sendSms: async () => ({ accepted: false, partsCount: 0 }),
    scheduleSms: async () => ({ scheduled: false }),
    cancelScheduledSms: async () => undefined,
    addListener: async () => ({ remove: async () => undefined }),
  }),
});

export const SmsRoleNative = registerPlugin<SmsRolePluginContract>('SmsRole', {
  web: async () => ({
    getRoleStatus: async () => ({ isAvailable: false, isDefaultSmsApp: false }),
    requestDefaultSmsRole: async () => ({ granted: false }),
    openDefaultAppsSettings: async () => undefined,
    openAppSettings: async () => undefined,
  }),
});

export const SmsRestoreNative = registerPlugin<SmsRestorePluginContract>('SmsRestore', {
  web: async () => ({
    canRestoreToSystem: async () => ({ allowed: false, reason: 'Web preview environment' }),
    restoreBatch: async () => ({ inserted: 0, skipped: 0, failed: 0 }),
    getExistingSignatures: async () => ({ count: 0 }),
  }),
});

export const NotificationNative = registerPlugin<NotificationPluginContract>('NotificationPlugin', {
  web: async () => ({
    checkPermission: async () => ({ granted: false }),
    requestPermission: async () => ({ granted: false }),
    ensureChannels: async () => undefined,
    showSmsNotification: async () => undefined,
    cancelNotification: async () => undefined,
    scheduleReminder: async () => ({ scheduled: false }),
    cancelReminder: async () => undefined,
    openNotificationSettings: async () => undefined,
    consumePendingOpen: async () => ({}),
    drainPendingActions: async () => ({ actions: [] }),
    addListener: async () => ({ remove: async () => undefined }),
  }),
});

export const SecureStorageNative = registerPlugin<SecureStoragePluginContract>('SecureStorage', {
  web: async () => {
    const mem = new Map<string, string>();
    return {
      set: async ({ key, value }: { key: string; value: string }) => {
        mem.set(key, value);
      },
      get: async ({ key }: { key: string }) => ({ value: mem.get(key) ?? null }),
      remove: async ({ key }: { key: string }) => {
        mem.delete(key);
      },
      has: async ({ key }: { key: string }) => ({ exists: mem.has(key) }),
      setScreenSecurity: async ({ enabled }: { enabled: boolean }) => ({ enabled }),
      isBiometricAvailable: async () => ({ available: false, biometryType: 'none' }),
      authenticateBiometric: async () => ({ authenticated: false }),
    };
  },
});

export const DeviceInfoNative = registerPlugin<DeviceInfoPluginContract>('DeviceInfo', {
  web: async () => ({
    getInfo: async () => ({
      manufacturer: 'Web',
      model: 'Browser Preview',
      androidVersion: 'N/A',
      sdkInt: 0,
      appVersion: '1.0',
      appBuild: '1',
      isBatteryOptimizationIgnored: false,
      hasDualSim: false,
      supportsDynamicColor: false,
    }),
    requestIgnoreBatteryOptimization: async () => ({ opened: false }),
    getNetworkType: async () => ({
      connected: typeof navigator !== 'undefined' ? navigator.onLine : true,
      isWifi: true,
    }),
  }),
});

function guardPluginProxy<T extends object>(plugin: T): T {
  return new Proxy(plugin, {
    get(target, prop, receiver) {
      if (prop === 'ngOnDestroy' || prop === 'ɵprov' || prop === 'then') {
        return undefined;
      }
      return Reflect.get(target, prop, receiver);
    },
  });
}

// Angular DI tokens for clean testability without spying on Capacitor Proxies.
export const SMS_READER_PLUGIN = new InjectionToken<SmsReaderPluginContract>('SMS_READER_PLUGIN', {
  providedIn: 'root',
  factory: () => guardPluginProxy(SmsReaderNative),
});
export const SMS_RECEIVER_PLUGIN = new InjectionToken<SmsReceiverPluginContract>('SMS_RECEIVER_PLUGIN', {
  providedIn: 'root',
  factory: () => guardPluginProxy(SmsReceiverNative),
});
export const SMS_SENDER_PLUGIN = new InjectionToken<SmsSenderPluginContract>('SMS_SENDER_PLUGIN', {
  providedIn: 'root',
  factory: () => guardPluginProxy(SmsSenderNative),
});
export const SMS_ROLE_PLUGIN = new InjectionToken<SmsRolePluginContract>('SMS_ROLE_PLUGIN', {
  providedIn: 'root',
  factory: () => guardPluginProxy(SmsRoleNative),
});
export const SMS_RESTORE_PLUGIN = new InjectionToken<SmsRestorePluginContract>('SMS_RESTORE_PLUGIN', {
  providedIn: 'root',
  factory: () => guardPluginProxy(SmsRestoreNative),
});
export const NOTIFICATION_PLUGIN = new InjectionToken<NotificationPluginContract>('NOTIFICATION_PLUGIN', {
  providedIn: 'root',
  factory: () => guardPluginProxy(NotificationNative),
});
export const SECURE_STORAGE_PLUGIN = new InjectionToken<SecureStoragePluginContract>('SECURE_STORAGE_PLUGIN', {
  providedIn: 'root',
  factory: () => guardPluginProxy(SecureStorageNative),
});
export const DEVICE_INFO_PLUGIN = new InjectionToken<DeviceInfoPluginContract>('DEVICE_INFO_PLUGIN', {
  providedIn: 'root',
  factory: () => guardPluginProxy(DeviceInfoNative),
});

export const MediaPickerNative = registerPlugin<MediaPickerPluginContract>('MediaPicker', {
  web: async () => ({
    capturePhoto: async () => {
      throw new Error('Camera capture is available on Android device');
    },
    pickFromGallery: async () => {
      throw new Error('Gallery picker is available on Android device');
    },
    pickGif: async () => {
      throw new Error('GIF picker is available on Android device');
    },
    shareWithSystem: async () => ({ opened: false }),
  }),
});

export const MEDIA_PICKER_PLUGIN = new InjectionToken<MediaPickerPluginContract>(
  'MEDIA_PICKER_PLUGIN',
  {
    providedIn: 'root',
    factory: () => guardPluginProxy(MediaPickerNative),
  }
);

export const GoogleAuthNative = registerPlugin<GoogleAuthPluginContract>('GoogleAuth', {
  web: async () => ({
    authorize: async () => {
      throw new Error('1-tap Google Drive Sign-In works on Android device');
    },
    getAccessTokenSilent: async () => {
      throw new Error('Silent Google token refresh works on Android device');
    },
  }),
});

export const GOOGLE_AUTH_PLUGIN = new InjectionToken<GoogleAuthPluginContract>(
  'GOOGLE_AUTH_PLUGIN',
  {
    providedIn: 'root',
    factory: () => guardPluginProxy(GoogleAuthNative),
  }
);

export const AppUpdaterNative = registerPlugin<AppUpdaterPluginContract>('AppUpdater', {
  web: async () => ({
    canInstallPackages: async () => ({ granted: false }),
    openInstallPermissionSettings: async () => ({ opened: false }),
    downloadAndInstall: async () => {
      throw new Error('In-app APK installation is available on Android device');
    },
    clearCachedUpdates: async () => ({ cleared: true }),
    addListener: async () => ({ remove: async () => undefined }),
  }),
});

export const APP_UPDATER_PLUGIN = new InjectionToken<AppUpdaterPluginContract>(
  'APP_UPDATER_PLUGIN',
  {
    providedIn: 'root',
    factory: () => guardPluginProxy(AppUpdaterNative),
  }
);
