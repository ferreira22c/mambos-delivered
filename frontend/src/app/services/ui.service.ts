import { Injectable, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class UiService {
  readonly cartOpen = signal(false);
  readonly locationOpen = signal(false);
  readonly authOpen = signal(false);
  readonly aiOpen = signal(false);
  readonly searchQuery = signal('');

  openCart(): void { this.cartOpen.set(true); }
  closeCart(): void { this.cartOpen.set(false); }
  openLocation(): void { this.locationOpen.set(true); }
  closeLocation(): void { this.locationOpen.set(false); }
  openAuth(): void { this.authOpen.set(true); }
  closeAuth(): void { this.authOpen.set(false); }
  openAi(): void { this.aiOpen.set(true); }
  closeAi(): void { this.aiOpen.set(false); }
}
