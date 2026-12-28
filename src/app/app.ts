import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { App as CapApp } from '@capacitor/app';
import { Capacitor, PluginListenerHandle } from '@capacitor/core';
import { AppLockService } from './core/security/app-lock.service';
import { AppLoggerService } from './core/services/app-logger.service';
import { SmsSyncService } from './core/services/sms-sync.service';
import { SyntheticDataService } from './core/services/synthetic-data.service';
import { ThemeService } from './core/services/theme.service';
import { DatabaseService } from './data-access/database/database.service';
import { AppLockOverlayComponent } from './shared/components/app-lock-overlay/app-lock-overlay.component';
import { BottomNavComponent } from './shared/components/bottom-nav/bottom-nav.component';
import { ToastHostComponent } from './shared/components/toast-host/toast-host.component';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, BottomNavComponent, ToastHostComponent, AppLockOverlayComponent],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App implements OnInit, OnDestroy {
  private readonly theme = inject(ThemeService);
  private readonly database = inject(DatabaseService);
  private readonly smsSync = inject(SmsSyncService);
  private readonly appLock = inject(AppLockService);
  private readonly logger = inject(AppLoggerService);
  readonly store = inject(SyntheticDataService);

  readonly title = 'SmartSMS Organizer';
  private appStateHandle: PluginListenerHandle | null = null;

  ngOnInit(): void {
    void this.initialize();
  }

  ngOnDestroy(): void {
    void this.smsSync.stopLiveListener();
    void this.appStateHandle?.remove();
  }

  private async initialize(): Promise<void> {
    try {
      await this.appLock.initialize();
      if (Capacitor.isNativePlatform()) {
        this.appStateHandle = await CapApp.addListener('appStateChange', ({ isActive }) => {
          if (isActive) {
            this.appLock.onAppForegrounded();
          } else {
            this.appLock.onAppBackgrounded();
          }
        });
      }

      const summary = await this.database.initialize();
      if (this.database.status() === 'ready') {
        await this.smsSync.startLiveListener();
      }
      this.logger.info('App', 'Initialized', {
        theme: this.theme.resolvedTheme(),
        dbStatus: this.database.status(),
        schemaVersion: summary?.currentVersion ?? 0,
        fts5: summary?.fts5Enabled ?? false,
      });
    } catch {
      this.logger.error('App', 'Initialization failed', 'APP_INIT_ERROR');
    }
  }
}
