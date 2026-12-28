import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { App } from './app';
import { routes } from './app.routes';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter(routes)],
    }).compileComponents();
  });

  it('should create the root app shell', () => {
    const fixture = TestBed.createComponent(App);
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('should render the 5 primary bottom navigation tabs', () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    const labels = Array.from(compiled.querySelectorAll('nav.bottom-nav a .label'));
    expect(labels.length).toBe(5);
    expect(labels.map((el) => el.textContent?.trim())).toEqual([
      'Home',
      'Inbox',
      'Categories',
      'Insights',
      'Settings',
    ]);
    expect(compiled.querySelector('nav.bottom-nav .tab-badge')?.textContent?.trim()).toBe('5');
  });
});
