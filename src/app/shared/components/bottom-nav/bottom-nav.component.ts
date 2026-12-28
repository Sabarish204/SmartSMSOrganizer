import { Component, input } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import {
  LucideChartColumn,
  LucideDynamicIcon,
  LucideHouse,
  LucideIcon,
  LucideInbox,
  LucideLayoutGrid,
  LucideSettings,
} from '@lucide/angular';

interface NavTab {
  path: string;
  label: string;
  icon: LucideIcon;
}

@Component({
  selector: 'app-bottom-nav',
  standalone: true,
  imports: [RouterLink, RouterLinkActive, LucideDynamicIcon],
  template: `
    <nav class="bottom-nav" aria-label="Primary navigation">
      @for (tab of tabs; track tab.path) {
        <a
          class="nav-item"
          [routerLink]="tab.path"
          routerLinkActive="active"
          [routerLinkActiveOptions]="{ exact: tab.path === '/home' }"
        >
          <span class="pill" aria-hidden="true">
            <svg [lucideIcon]="tab.icon" [size]="20" [strokeWidth]="2"></svg>
            @if (tab.path === '/inbox' && unreadCount() > 0) {
              <span class="tab-badge">{{ unreadCount() > 99 ? '99+' : unreadCount() }}</span>
            }
          </span>
          <span class="label">{{ tab.label }}</span>
        </a>
      }
      @if (unreadCount() > 0) {
        <span class="sr-only">{{ unreadCount() }} unread messages</span>
      }
    </nav>
  `,
  styles: `
    .bottom-nav {
      position: fixed;
      inset-inline: 0;
      bottom: 0;
      z-index: 40;
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      align-items: center;
      height: calc(var(--bottom-nav-height) + var(--safe-bottom));
      padding: var(--space-1) var(--space-2) var(--safe-bottom);
      background: var(--bg-nav);
      backdrop-filter: blur(18px);
      -webkit-backdrop-filter: blur(18px);
      border-top: 1px solid var(--border-subtle);
    }
    .nav-item {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 3px;
      min-height: var(--touch-target-min);
      text-decoration: none;
      color: var(--text-muted);
      font-size: var(--text-xs);
      font-weight: 500;
      transition: color var(--duration-fast) var(--ease-standard);
    }
    .pill {
      position: relative;
      display: grid;
      place-items: center;
      width: 48px;
      height: 28px;
      border-radius: var(--radius-pill);
      transition: background-color var(--duration-fast) var(--ease-standard),
        transform var(--duration-fast) var(--ease-standard);
    }
    .tab-badge {
      position: absolute;
      top: -2px;
      right: 6px;
      min-width: 16px;
      height: 16px;
      padding: 0 4px;
      border-radius: var(--radius-pill);
      background: var(--accent);
      color: var(--accent-contrast);
      font-size: 10px;
      font-weight: 700;
      display: grid;
      place-items: center;
      line-height: 1;
    }
    .nav-item.active {
      color: var(--accent);
      font-weight: 600;
    }
    .nav-item.active .pill {
      background: var(--accent-soft);
      transform: translateY(-1px);
    }
  `,
})
export class BottomNavComponent {
  readonly unreadCount = input(0);

  readonly tabs: readonly NavTab[] = [
    { path: '/home', label: 'Home', icon: LucideHouse },
    { path: '/inbox', label: 'Inbox', icon: LucideInbox },
    { path: '/categories', label: 'Categories', icon: LucideLayoutGrid },
    { path: '/insights', label: 'Insights', icon: LucideChartColumn },
    { path: '/settings', label: 'Settings', icon: LucideSettings },
  ];
}
