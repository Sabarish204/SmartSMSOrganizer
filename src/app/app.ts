import { Component, ElementRef, OnDestroy, OnInit, ViewChild, inject, signal } from '@angular/core';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { App as CapApp } from '@capacitor/app';
import { Capacitor, PluginListenerHandle } from '@capacitor/core';
import { Subscription, filter } from 'rxjs';
import { BackupOrchestratorService } from './core/backup/backup-orchestrator.service';
import { NOTIFICATION_PLUGIN } from './core/native/native-plugins';
import type { NotificationOpenTarget } from './core/native/plugins.types';
import { AppLockService } from './core/security/app-lock.service';
import { AppLoggerService } from './core/services/app-logger.service';
import { AppUpdateService } from './core/services/app-update.service';
import { SmsSyncService } from './core/services/sms-sync.service';
import { SyntheticDataService } from './core/services/synthetic-data.service';
import { ThemeService } from './core/services/theme.service';
import { DatabaseService } from './data-access/database/database.service';
import { AppLockOverlayComponent } from './shared/components/app-lock-overlay/app-lock-overlay.component';
import { BottomNavComponent } from './shared/components/bottom-nav/bottom-nav.component';
import { ToastHostComponent } from './shared/components/toast-host/toast-host.component';
import { UpdateDialogComponent } from './shared/components/update-dialog/update-dialog.component';

const BOTTOM_TABS = ['/messages', '/reminders', '/finance'] as const;
const EDGE_GUARD_PX = 28;
const MIN_SWIPE_X_PX = 65;
const MAX_SWIPE_MS = 600;
const NO_SWIPE_SELECTOR =
  '.pill-bar, input, textarea, select, [contenteditable="true"], .sheet-backdrop, .sheet-panel, .overflow-menu, .menu-backdrop, [role="dialog"], canvas, [data-no-tab-swipe]';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, BottomNavComponent, ToastHostComponent, AppLockOverlayComponent, UpdateDialogComponent],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App implements OnInit, OnDestroy {
  @ViewChild('appViewport') private appViewport?: ElementRef<HTMLElement>;

  private readonly router = inject(Router);
  private readonly theme = inject(ThemeService);
  private readonly database = inject(DatabaseService);
  readonly smsSync = inject(SmsSyncService);
  private readonly notifications = inject(NOTIFICATION_PLUGIN);
  private readonly backupOrchestrator = inject(BackupOrchestratorService);
  private readonly appUpdate = inject(AppUpdateService);
  private readonly appLock = inject(AppLockService);
  private readonly logger = inject(AppLoggerService);
  readonly store = inject(SyntheticDataService);

  readonly title = 'SmartSMS Organizer';
  readonly hideBottomNav = signal(false);
  readonly swipeDir = signal<'left' | 'right' | null>(null);
  private appStateHandle: PluginListenerHandle | null = null;
  private notifOpenHandle: PluginListenerHandle | null = null;
  private navSub: Subscription | null = null;
  private swipeStartX = 0;
  private swipeStartY = 0;
  private swipeStartTime = 0;
  private swipeActive = false;
  private swipeResetTimer: ReturnType<typeof setTimeout> | null = null;

  ngOnInit(): void {
    const shouldHideNav = (url: string) =>
      url.startsWith('/compose') ||
      url.startsWith('/conversations/') ||
      url.startsWith('/settings/rules');
    this.hideBottomNav.set(shouldHideNav(this.router.url));
    this.navSub = this.router.events
      .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
      .subscribe((e) => {
        const dest = e.urlAfterRedirects;
        this.hideBottomNav.set(shouldHideNav(dest));
        // Keep saved scroll position when returning to the main Messages list.
        if (!dest.startsWith('/messages')) {
          this.appViewport?.nativeElement.scrollTo({ top: 0, behavior: 'auto' });
        }
      });
    void this.initialize();
  }

  ngOnDestroy(): void {
    this.navSub?.unsubscribe();
    if (this.swipeResetTimer !== null) {
      clearTimeout(this.swipeResetTimer);
      this.swipeResetTimer = null;
    }
    void this.smsSync.stopLiveListener();
    void this.appStateHandle?.remove();
    void this.notifOpenHandle?.remove();
  }

  onTouchStart(event: TouchEvent): void {
    this.swipeActive = false;
    if (event.touches.length !== 1) return;
    if (this.getActiveBottomTabIndex() === -1) return;

    const touch = event.touches[0];
    const width = typeof window !== 'undefined' ? window.innerWidth : 0;
    if (touch.clientX < EDGE_GUARD_PX || (width > 0 && touch.clientX > width - EDGE_GUARD_PX)) {
      return;
    }

    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest(NO_SWIPE_SELECTOR)) return;

    this.swipeStartX = touch.clientX;
    this.swipeStartY = touch.clientY;
    this.swipeStartTime = Date.now();
    this.swipeActive = true;
  }

  onTouchEnd(event: TouchEvent): void {
    if (!this.swipeActive) return;
    this.swipeActive = false;

    const touch = event.changedTouches[0];
    if (!touch) return;

    const dt = Date.now() - this.swipeStartTime;
    const dx = touch.clientX - this.swipeStartX;
    const dy = touch.clientY - this.swipeStartY;
    if (dt > MAX_SWIPE_MS) return;
    if (Math.abs(dx) < MIN_SWIPE_X_PX) return;
    if (Math.abs(dx) <= Math.abs(dy) * 1.5) return;

    const currentIdx = this.getActiveBottomTabIndex();
    if (currentIdx === -1) return;

    const nextIdx = dx < 0 ? currentIdx + 1 : currentIdx - 1;
    if (nextIdx < 0 || nextIdx >= BOTTOM_TABS.length) return;

    this.triggerSwipeAnimation(dx < 0 ? 'left' : 'right');
    void this.router.navigate([BOTTOM_TABS[nextIdx]]);
  }

  onTouchCancel(): void {
    this.swipeActive = false;
  }

  private getActiveBottomTabIndex(): number {
    const path = this.router.url.split('?')[0].split('#')[0];
    return BOTTOM_TABS.indexOf(path as (typeof BOTTOM_TABS)[number]);
  }

  private triggerSwipeAnimation(dir: 'left' | 'right'): void {
    if (this.swipeResetTimer !== null) {
      clearTimeout(this.swipeResetTimer);
    }
    this.swipeDir.set(null);
    requestAnimationFrame(() => {
      this.swipeDir.set(dir);
      this.swipeResetTimer = setTimeout(() => {
        this.swipeDir.set(null);
        this.swipeResetTimer = null;
      }, 240);
    });
  }

  private async handleNotificationOpen(target: NotificationOpenTarget): Promise<void> {
    try {
      const convId = await this.smsSync.resolveNotificationConversationId(target);
      if (convId !== null) {
        await this.router.navigate(['/conversations', convId]);
      } else {
        await this.router.navigate(['/messages']);
      }
    } catch {
      this.logger.error('App', 'Notification route failed', 'NOTIF_ROUTE_ERROR');
    }
  }

  private async initialize(): Promise<void> {
    try {
      await this.appLock.initialize();
    } catch {
      this.logger.error('App', 'AppLock initialization failed', 'APPLOCK_INIT_ERROR');
    }

    if (Capacitor.isNativePlatform()) {
      try {
        this.appStateHandle = await CapApp.addListener('appStateChange', ({ isActive }) => {
          if (isActive) {
            this.appLock.onAppForegrounded();
            try {
              void this.smsSync.refreshOnResume();
              void this.backupOrchestrator.maybeRunScheduledAutoBackup();
            } catch {
              this.logger.error('App', 'Resume SMS refresh failed', 'SMS_SYNC_RESUME_ERROR');
            }
          } else {
            this.appLock.onAppBackgrounded();
          }
        });
      } catch {
        this.logger.error('App', 'AppState listener failed', 'APP_STATE_ERROR');
      }

      try {
        this.notifOpenHandle = await this.notifications.addListener(
          'notificationOpened',
          (target) => {
            void this.handleNotificationOpen(target);
          }
        );
      } catch {
        this.logger.error('App', 'Notification open listener failed', 'NOTIF_LISTENER_ERROR');
      }
    }

    let summary = null;
    try {
      summary = await this.database.initialize();
    } catch {
      this.logger.error('App', 'Database initialization failed', 'DB_INIT_ERROR');
    }

    if (this.database.status() === 'ready') {
      try {
        await this.smsSync.startLiveListener();
      } catch {
        this.logger.error('App', 'Live SMS listener failed', 'SMS_LISTENER_ERROR');
      }
    }

    // Always run permission check/prompt + sync on native Android, even if SQLite reported an error.
    try {
      await this.smsSync.initializeAndSyncOnLaunch();
    } catch {
      this.logger.error('App', 'Launch SMS sync failed', 'SMS_SYNC_LAUNCH_ERROR');
    }

    if (Capacitor.isNativePlatform()) {
      try {
        const pending = await this.notifications.consumePendingOpen();
        if (pending?.target) {
          await this.handleNotificationOpen(pending.target);
        }
      } catch {
        this.logger.error('App', 'Pending notification check failed', 'NOTIF_PENDING_ERROR');
      }
      // Fire silent scheduled encrypted Google Drive backup if due & configured.
      void this.backupOrchestrator.maybeRunScheduledAutoBackup();
      // Auto-extract upcoming bill/travel/appointment reminders & honor opt-in OTP auto-cleanup.
      void this.smsSync.scanSmsForReminders();
      void this.smsSync.runOtpCleanupIfEnabled();
      // Quietly check GitHub Releases (throttled to once every 24h) & clear stale APK cache.
      void this.appUpdate.initOnLaunch();
    }

    this.logger.info('App', 'Initialized', {
      theme: this.theme.resolvedTheme(),
      dbStatus: this.database.status(),
      schemaVersion: summary?.currentVersion ?? 0,
      fts5: summary?.fts5Enabled ?? false,
    });
  }
}
