import { Injectable, signal } from '@angular/core';

export interface ToastMessage {
  id: number;
  text: string;
  tone: 'info' | 'success' | 'warning';
  actionLabel?: string;
  onAction?: () => void;
}

@Injectable({ providedIn: 'root' })
export class ToastService {
  readonly current = signal<ToastMessage | null>(null);
  private timer: ReturnType<typeof setTimeout> | null = null;

  show(
    text: string,
    tone: ToastMessage['tone'] = 'info',
    durationMs = 2400,
    action?: { label: string; callback: () => void }
  ): void {
    if (this.timer) {
      clearTimeout(this.timer);
    }
    this.current.set({
      id: Date.now(),
      text,
      tone,
      actionLabel: action?.label,
      onAction: action?.callback,
    });
    this.timer = setTimeout(() => {
      this.current.set(null);
      this.timer = null;
    }, durationMs);
  }

  dismiss(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.current.set(null);
  }
}
