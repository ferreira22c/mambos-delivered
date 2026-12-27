import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Product, Store } from '../models';
import { CartService } from '../services/cart.service';
import { CatalogService } from '../services/catalog.service';
import { LocationService } from '../services/location.service';
import { ToastService } from '../services/toast.service';
import { UiService } from '../services/ui.service';
import { formatKz } from '../utils';

@Component({
  selector: 'app-store-page',
  standalone: true,
  imports: [RouterLink],
  template: `
    <main class="page-wrap narrow">
      <a class="back-link" routerLink="/">← Voltar às lojas</a>

      @if (loading()) {
        <div class="loading-state"><div class="spinner"></div><span>A carregar a loja...</span></div>
      } @else if (error(); as err) {
        <div class="page-card empty-state compact">
          😕 {{ err }}
          <div style="margin-top:14px"><a class="secondary-btn" routerLink="/">Voltar</a></div>
        </div>
      } @else if (store(); as s) {
        <div class="store-sheet" style="max-height:none">
          <div class="sheet-cover" [style.background]="s.color || 'linear-gradient(135deg,#f59e0b,#d97706)'">
            <a class="icon-close light" routerLink="/" aria-label="Voltar">✕</a>
            <div class="sheet-cover-content">
              <span class="sheet-emoji" aria-hidden="true">{{ s.emoji || '🛍️' }}</span>
              <div>
                <h2>{{ s.name }}</h2>
                <p>★ {{ s.rating ?? '4,7' }} · 🛵 {{ s.eta || '20–40 min' }} · Entrega {{ fmt(s.deliveryFee ?? s.fee) }} · {{ location.address() }}</p>
              </div>
            </div>
          </div>
          <div class="sheet-body">
            <div class="section-head">
              <h2>Menu</h2>
              <span class="section-sub">{{ products().length }} artigos</span>
            </div>
            @if (products().length) {
              <div class="product-list">
                @for (p of products(); track p.id) {
                  <div class="product-card">
                    <div class="product-top">
                      <span class="product-emoji" aria-hidden="true">{{ p.emoji || '🍽️' }}</span>
                      <span class="price">{{ fmt(p.price) }}</span>
                    </div>
                    <div class="product-name">{{ p.name }}</div>
                    <div class="product-desc">{{ p.description || p.desc || '' }}</div>
                    <div class="product-foot">
                      <span class="muted inline" style="font-size:11px">
                        {{ cart.qtyOf(p.id) ? 'No carrinho: ' + cart.qtyOf(p.id) : 'Adicionar' }}
                      </span>
                      <div class="qty-ctrl">
                        <button type="button" aria-label="Diminuir" (click)="changeQty(p, -1)">−</button>
                        <span>{{ cart.qtyOf(p.id) }}</span>
                        <button class="add" type="button" aria-label="Adicionar" (click)="changeQty(p, 1)">+</button>
                      </div>
                    </div>
                  </div>
                }
              </div>
            } @else {
              <div class="empty-state compact">Esta loja ainda não tem artigos disponíveis.</div>
            }

            @if (!cart.isEmpty()) {
              <div style="margin-top:22px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
                <span>{{ cart.count() }} artigo(s) · <b>{{ fmt(cart.total()) }}</b></span>
                <button class="primary-btn" type="button" (click)="ui.openCart()">Ver carrinho →</button>
              </div>
            }
          </div>
        </div>
      }
    </main>
  `,
})
export class StorePage {
  private readonly route = inject(ActivatedRoute);
  private readonly catalog = inject(CatalogService);
  readonly cart = inject(CartService);
  readonly location = inject(LocationService);
  readonly ui = inject(UiService);
  private readonly toast = inject(ToastService);

  readonly store = signal<Store | null>(null);
  readonly products = signal<Product[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly fmt = formatKz;

  constructor() {
    this.route.paramMap.subscribe((params) => {
      const id = params.get('id');
      if (id) this.load(id);
    });
  }

  private async load(id: string): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await this.catalog.getStore(id);
      this.store.set(res.store);
      this.products.set(res.products);
    } catch (err) {
      this.error.set(this.catalog.error() || this.apiErrorMessage(err));
    } finally {
      this.loading.set(false);
    }
  }

  private apiErrorMessage(err: unknown): string {
    return err instanceof Error ? err.message : 'Não foi possível carregar a loja.';
  }

  changeQty(product: Product, delta: number): void {
    const s = this.store();
    if (!s) return;
    const before = this.cart.storeId();
    if (delta > 0) {
      if (before && before !== s.id && !this.cart.isEmpty()) {
        this.toast.show('Iniciámos um novo carrinho para esta loja.');
      }
      this.cart.add(s, product);
      this.toast.show(`➕ ${product.name} adicionado ao carrinho`);
    } else {
      this.cart.changeQty(product.id, -1);
    }
  }
}
