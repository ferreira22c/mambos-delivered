import { Injectable, computed, signal } from '@angular/core';
import { NEIGHBORHOODS, normalizeAddress } from '../utils';

const ADDRESS_KEY = 'mambos.address';

@Injectable({ providedIn: 'root' })
export class LocationService {
  private readonly _address = signal<string>(this.load());
  readonly address = this._address.asReadonly();
  readonly neighborhoods = NEIGHBORHOODS;
  readonly suggestions = computed(() => {
    const q = this.query().trim().toLowerCase();
    return this.neighborhoods.filter((n) => n.toLowerCase().includes(q)).slice(0, 6);
  });
  readonly query = signal('');

  private load(): string {
    try {
      return localStorage.getItem(ADDRESS_KEY) || 'Luanda, Angola';
    } catch {
      return 'Luanda, Angola';
    }
  }

  setAddress(value: string): void {
    const addr = normalizeAddress(value);
    this._address.set(addr);
    this.query.set('');
    try {
      localStorage.setItem(ADDRESS_KEY, addr);
    } catch {
      // ignore
    }
  }

  setQuery(value: string): void {
    this.query.set(value);
  }
}
