import { Injectable, effect, signal } from '@angular/core';

export type ThemeMode = 'light' | 'dark' | 'system';
export type AccentColor = 'blue' | 'emerald' | 'violet' | 'amber';
export type FontScale = 'sm' | 'md' | 'lg' | 'xl';

const THEME_STORAGE_KEY = 'smartsms.pref.theme';
const ACCENT_STORAGE_KEY = 'smartsms.pref.accent';
const FONT_SCALE_STORAGE_KEY = 'smartsms.pref.fontScale';

@Injectable({ providedIn: 'root' })
export class ThemeService {
  readonly mode = signal<ThemeMode>(this.readStored<ThemeMode>(THEME_STORAGE_KEY, 'system', ['light', 'dark', 'system']));
  readonly accent = signal<AccentColor>(
    this.readStored<AccentColor>(ACCENT_STORAGE_KEY, 'blue', ['blue', 'emerald', 'violet', 'amber'])
  );
  readonly fontScale = signal<FontScale>(
    this.readStored<FontScale>(FONT_SCALE_STORAGE_KEY, 'md', ['sm', 'md', 'lg', 'xl'])
  );
  readonly resolvedTheme = signal<'light' | 'dark'>('light');

  private mediaQuery: MediaQueryList | null = null;
  private readonly handleSystemChange = (event: MediaQueryListEvent): void => {
    if (this.mode() === 'system') {
      this.applyResolved(event.matches ? 'dark' : 'light');
    }
  };

  constructor() {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      this.mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
      this.mediaQuery.addEventListener?.('change', this.handleSystemChange);
    }

    effect(() => {
      const mode = this.mode();
      const accent = this.accent();
      const fontScale = this.fontScale();

      this.writeStored(THEME_STORAGE_KEY, mode);
      this.writeStored(ACCENT_STORAGE_KEY, accent);
      this.writeStored(FONT_SCALE_STORAGE_KEY, fontScale);

      const resolved =
        mode === 'system' ? (this.mediaQuery?.matches ? 'dark' : 'light') : mode;
      this.applyResolved(resolved);

      if (typeof document !== 'undefined') {
        document.documentElement.setAttribute('data-accent', accent);
        document.documentElement.setAttribute('data-font-scale', fontScale);
      }
    });
  }

  setMode(mode: ThemeMode): void {
    this.mode.set(mode);
  }

  setAccent(accent: AccentColor): void {
    this.accent.set(accent);
  }

  setFontScale(scale: FontScale): void {
    this.fontScale.set(scale);
  }

  private applyResolved(theme: 'light' | 'dark'): void {
    this.resolvedTheme.set(theme);
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', theme);
    }
  }

  private readStored<T extends string>(key: string, fallback: T, allowed: readonly T[]): T {
    if (typeof localStorage === 'undefined') return fallback;
    try {
      const value = localStorage.getItem(key) as T | null;
      return value && allowed.includes(value) ? value : fallback;
    } catch {
      return fallback;
    }
  }

  private writeStored(key: string, value: string): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(key, value);
    } catch {
      // Ignore storage quota errors in restricted webviews.
    }
  }
}
