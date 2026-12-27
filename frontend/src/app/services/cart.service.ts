import { Injectable, computed, signal } from '@angular/core';
import { CartItem, Product, Store } from '../models';

const CART_KEY = 'mambos.cart';

@Injectable({ providedIn: 'root' })
export class CartService {
  private readonly _items = signal<CartItem[]>(this.load());
  readonly items = this._items.asReadonly();

  readonly count = computed(() => this._items().reduce((sum, i) => sum + i.qty, 0));
  readonly subtotal = computed(() => this._items().reduce((sum, i) => sum + i.price * i.qty, 0));
  readonly storeId = computed(() => this._items()[0]?.storeId ?? null);
  readonly storeName = computed(() => this._items()[0]?.storeName ?? '');
  readonly deliveryFee = computed(() => this._items()[0]?.storeFee ?? 0);
  readonly total = computed(() => this.subtotal() + (this.items().length ? this.deliveryFee() : 0));
  readonly isEmpty = computed(() => this._items().length === 0);

  private load(): CartItem[] {
    try {
      const raw = localStorage.getItem(CART_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (i): i is CartItem =>
          !!i && typeof i.productId === 'string' && typeof i.storeId === 'string' && Number(i.qty) > 0,
      ).map((i) => ({ ...i, price: Number(i.price) || 0, qty: Number(i.qty) || 1, storeFee: Number(i.storeFee) || 0 }));
    } catch {
      return [];
    }
  }

  private save(): void {
    try {
      localStorage.setItem(CART_KEY, JSON.stringify(this._items()));
    } catch {
      // storage unavailable (private mode)
    }
  }

  qtyOf(productId: string): number {
    return this._items().find((i) => i.productId === productId)?.qty ?? 0;
  }

  add(store: Store, product: Product): void {
    const items = [...this._items()];
    const storeFee = Number(store.deliveryFee ?? store.fee ?? 0);
    const idx = items.findIndex((i) => i.productId === product.id);
    if (idx >= 0) {
      items[idx] = { ...items[idx], qty: items[idx].qty + 1 };
    } else {
      if (items.length && items[0].storeId !== store.id) {
        // One store per order — start a fresh cart
        items.length = 0;
      }
      items.push({
        productId: product.id,
        storeId: store.id,
        storeName: store.name,
        storeFee,
        name: product.name,
        emoji: product.emoji || '🍽️',
        price: Number(product.price) || 0,
        qty: 1,
      });
    }
    this._items.set(items);
    this.save();
  }

  changeQty(productId: string, delta: number): void {
    const items = [...this._items()];
    const idx = items.findIndex((i) => i.productId === productId);
    if (idx < 0) return;
    const next = items[idx].qty + delta;
    if (next <= 0) items.splice(idx, 1);
    else items[idx] = { ...items[idx], qty: next };
    this._items.set(items);
    this.save();
  }

  remove(productId: string): void {
    this._items.set(this._items().filter((i) => i.productId !== productId));
    this.save();
  }

  clear(): void {
    this._items.set([]);
    this.save();
  }
}
