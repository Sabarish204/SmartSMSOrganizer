import { TestBed } from '@angular/core/testing';
import { ThemeService } from './theme.service';

describe('ThemeService', () => {
  let service: ThemeService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({});
    service = TestBed.inject(ThemeService);
  });

  it('updates data-theme attribute when switching between light and dark', () => {
    service.setMode('dark');
    TestBed.flushEffects();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(service.resolvedTheme()).toBe('dark');

    service.setMode('light');
    TestBed.flushEffects();
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(service.resolvedTheme()).toBe('light');
  });

  it('updates accent color and font scale attributes', () => {
    service.setAccent('emerald');
    service.setFontScale('lg');
    TestBed.flushEffects();

    expect(document.documentElement.getAttribute('data-accent')).toBe('emerald');
    expect(document.documentElement.getAttribute('data-font-scale')).toBe('lg');
  });
});
