import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  LucideChevronRight,
  LucideCloudUpload,
  LucideShield,
  LucideShieldExclamationPoint,
  LucideSmartphone,
  LucideSparkles,
} from '@lucide/angular';
import { SyntheticDataService } from '../../core/services/synthetic-data.service';
import { AccentColor, FontScale, ThemeMode, ThemeService } from '../../core/services/theme.service';
import { AppCardComponent } from '../../shared/components/app-card/app-card.component';
import { PageHeaderComponent } from '../../shared/components/page-header/page-header.component';
import { SectionHeaderComponent } from '../../shared/components/section-header/section-header.component';

@Component({
  selector: 'app-settings-page',
  standalone: true,
  imports: [
    RouterLink,
    LucideChevronRight,
    LucideSmartphone,
    LucideCloudUpload,
    LucideShield,
    LucideSparkles,
    LucideShieldExclamationPoint,
    PageHeaderComponent,
    SectionHeaderComponent,
    AppCardComponent,
  ],
  template: `
    <div class="page-shell">
      <app-page-header title="Settings" subtitle="Personalize SmartSMS Organizer" />

      <app-card [elevated]="true">
        <div class="role-row">
          <span class="role-icon"><svg lucideSmartphone [size]="20"></svg></span>
          <div class="role-text">
            <strong>Default SMS App</strong>
            <span class="muted-note">RoleManager integration arrives in Phase 4</span>
          </div>
          <span class="status-tag">Preview</span>
        </div>
      </app-card>

      <app-section-header title="Appearance" />
      <app-card>
        <div class="sub-label">Theme Mode</div>
        <div class="segmented">
          @for (mode of themeModes; track mode) {
            <button type="button" class="seg-btn" [class.active]="theme.mode() === mode" (click)="theme.setMode(mode)">
              {{ mode }}
            </button>
          }
        </div>
        <div class="sub-label gap-top">Accent Color</div>
        <div class="segmented">
          @for (accent of accents; track accent) {
            <button type="button" class="seg-btn" [class.active]="theme.accent() === accent" (click)="theme.setAccent(accent)">
              {{ accent }}
            </button>
          }
        </div>
        <div class="sub-label gap-top">Text Size</div>
        <div class="segmented">
          @for (scale of fontScales; track scale) {
            <button type="button" class="seg-btn" [class.active]="theme.fontScale() === scale" (click)="theme.setFontScale(scale)">
              {{ scale.toUpperCase() }}
            </button>
          }
        </div>
      </app-card>

      <app-section-header title="SIM Preferences" />
      <app-card>
        <div class="sub-label">Default Outgoing SIM</div>
        <div class="segmented">
          <button type="button" class="seg-btn" [class.active]="store.defaultSimSlot() === 0" (click)="store.defaultSimSlot.set(0)">SIM 1</button>
          <button type="button" class="seg-btn" [class.active]="store.defaultSimSlot() === 1" (click)="store.defaultSimSlot.set(1)">SIM 2</button>
        </div>
      </app-card>

      <app-section-header title="Data, Privacy & Rules" />
      <app-card [padded]="false">
        <nav class="menu-list" aria-label="Settings sections">
          <a routerLink="/backup">
            <svg lucideCloudUpload [size]="18"></svg>
            <span>Backup &amp; Restore</span>
            <svg lucideChevronRight [size]="18" class="chev"></svg>
          </a>
          <a routerLink="/settings/privacy">
            <svg lucideShield [size]="18"></svg>
            <span>Privacy &amp; Security</span>
            <svg lucideChevronRight [size]="18" class="chev"></svg>
          </a>
          <a routerLink="/settings/rules">
            <svg lucideSparkles [size]="18"></svg>
            <span>Classification Rules</span>
            <svg lucideChevronRight [size]="18" class="chev"></svg>
          </a>
          <a routerLink="/spam">
            <svg lucideShieldExclamationPoint [size]="18"></svg>
            <span>Spam &amp; Blocked Senders</span>
            <svg lucideChevronRight [size]="18" class="chev"></svg>
          </a>
        </nav>
      </app-card>
    </div>
  `,
  styles: `
    .role-row { display: flex; align-items: center; gap: 12px; }
    .role-icon { width: 42px; height: 42px; border-radius: 12px; display: grid; place-items: center; background: var(--accent-soft); color: var(--accent); flex-shrink: 0; }
    .role-text { flex: 1; display: flex; flex-direction: column; font-size: var(--text-sm); }
    .status-tag { padding: 3px 9px; border-radius: var(--radius-pill); background: var(--bg-surface-muted); color: var(--text-secondary); font-size: 11px; font-weight: 700; }
    .sub-label { font-size: var(--text-xs); font-weight: 700; color: var(--text-muted); margin-bottom: 8px; }
    .gap-top { margin-top: 14px; }
    .segmented { display: grid; grid-template-columns: repeat(auto-fit, minmax(60px, 1fr)); gap: 8px; }
    .seg-btn { min-height: 40px; border-radius: var(--radius-sm); border: 1px solid var(--border-subtle); background: var(--bg-surface-muted); color: var(--text-secondary); font-size: var(--text-xs); font-weight: 700; text-transform: capitalize; cursor: pointer; }
    .seg-btn.active { background: var(--accent); border-color: var(--accent); color: var(--accent-contrast); }
    .menu-list a { display: flex; align-items: center; gap: 12px; min-height: 54px; padding: 0 16px; color: var(--text-primary); text-decoration: none; font-size: var(--text-sm); font-weight: 600; border-bottom: 1px solid var(--border-subtle); }
    .menu-list a:last-child { border-bottom: none; }
    .menu-list span { flex: 1; }
    .chev { color: var(--text-muted); }
  `,
})
export class SettingsPageComponent {
  readonly theme = inject(ThemeService);
  readonly store = inject(SyntheticDataService);
  readonly themeModes: readonly ThemeMode[] = ['light', 'dark', 'system'];
  readonly accents: readonly AccentColor[] = ['blue', 'emerald', 'violet', 'amber'];
  readonly fontScales: readonly FontScale[] = ['sm', 'md', 'lg', 'xl'];
}
