import { Component, input } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import {
  LucideBell,
  LucideCreditCard,
  LucideDynamicIcon,
  LucideIcon,
  LucideMessageSquareText,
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
          [routerLinkActiveOptions]="{ exact: tab.path === '/messages' }"
        >
          <span class="icon-wrap" aria-hidden="true">
            <svg [lucideIcon]="tab.icon" [size]="22" [strokeWidth]="1.9"></svg>
            @if (tab.path === '/messages' && unreadCount() > 0) {
              <span class="tab-badge">{{ unreadCount() > 99 ? '99+' : unreadCount() }}</span>
            }
          </span>
          <span class="label">{{ tab.label }}</span>
          <span class="active-bar" aria-hidden="true"></span>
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
      grid-template-columns: repeat(3, 1fr);
      align-items: center;
      height: calc(var(--bottom-nav-height) + var(--safe-bottom));
      padding: 6px var(--space-2) var(--safe-bottom);
      background: var(--bg-nav);
      border-top: 1px solid var(--divider);
    }
    .nav-item {
      position: relative;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 4px;
      height: 100%;
      min-height: var(--touch-target-min);
      text-decoration: none;
      color: var(--text-primary);
      opacity: 0.72;
      font-size: 12px;
      font-weight: 500;
      transition: color var(--duration-fast) var(--ease-standard),
        opacity var(--duration-fast) var(--ease-standard);
    }
    .icon-wrap {
      position: relative;
      display: grid;
      place-items: center;
      width: 32px;
      height: 26px;
    }
    .tab-badge {
      position: absolute;
      top: -4px;
      right: -8px;
      min-width: 16px;
      height: 16px;
      padding: 0 4px;
      border-radius: var(--radius-pill);
      background: var(--accent);
      color: #ffffff;
      font-size: 9px;
      font-weight: 700;
      display: grid;
      place-items: center;
      line-height: 1;
    }
    .active-bar {
      width: 16px;
      height: 2px;
      border-radius: 2px;
      background: transparent;
      margin-top: 1px;
    }
    .nav-item.active {
      color: var(--accent);
      opacity: 1;
      font-weight: 600;
    }
    .nav-item.active .active-bar {
      background: var(--accent);
    }
  `,
})
export class BottomNavComponent {
  readonly unreadCount = input(0);

  readonly tabs: readonly NavTab[] = [
    { path: '/messages', label: 'Messages', icon: LucideMessageSquareText },
    { path: '/reminders', label: 'Reminders', icon: LucideBell },
    { path: '/finance', label: 'Finance', icon: LucideCreditCard },
  ];
}
