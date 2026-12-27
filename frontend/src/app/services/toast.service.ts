import { Injectable, signal } from '@angular/core';

export type ToastKind = 'info' | 'success' | 'error';

@Injectable({ providedIn: 'root' })
export class ToastService {
  private timer: ReturnType<typeof setTimeout> | null = null;
  readonly message = signal<string | null>(null);
  readonly kind = signal<ToastKind>('info');

  show(message: string, kind: ToastKind = 'info', durationMs = 3200): void {
    this.message.set(message);
    this.kind.set(kind);
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.message.set(null), durationMs);
  }

  success(message: string): void { this.show(message, 'success'); }
  error(message: string): void { this.show(message, 'error', 4800); }
}
