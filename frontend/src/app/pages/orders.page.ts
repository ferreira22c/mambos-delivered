import { DatePipe } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Order, Product, Store } from '../models';
import { ApiService } from '../services/api.service';
import { AuthService } from '../services/auth.service';
import { CartService } from '../services/cart.service';
import { ToastService } from '../services/toast.service';
import { UiService } from '../services/ui.service';
import { formatKz, paymentLabel, statusLabel, unwrapArray, unwrapObject } from '../utils';

@Component({
  selector: 'app-orders-page',
  standalone: true,
  imports: [RouterLink, DatePipe],
  template: `
    <main class="page-wrap narrow">
      <a class="back-link" routerLink="/">← Voltar às lojas</a>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
        <h1 class="page-title">As minhas encomendas</h1>
        @if (auth.isAuthenticated()) {
          <button class="secondary-btn" type="button" style="padding:8px 12px;font-size:12px" (click)="load()">🔄 Actualizar</button>
        }
      </div>

      @if (!auth.isAuthenticated()) {
        <div class="page-card empty-state compact">
          🔒 Inicia sessão para ver o histórico das tuas encomendas.
          <div style="margin-top:14px"><button class="primary-btn" type="button" (click)="ui.openAuth()">Entrar</button></div>
        </div>
      } @else {
        @if (loading()) {
          <div class="loading-state"><div class="spinner"></div><span>A carregar encomendas...</span></div>
        } @else if (error()) {
          <div class="page-card empty-state compact">
            😕 {{ error() }}
            <div style="margin-top:14px"><button class="secondary-btn" type="button" (click)="load()">Tentar novamente</button></div>
          </div>
        } @else {
          @for (o of orders(); track o.code) {
            <div class="page-card">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
                <a [routerLink]="['/encomenda', o.code]"><b>{{ o.code }}</b></a>
                <span class="status-badge" [class.pending]="isPending(o)" [class.failed]="isFailed(o)">
                  {{ statusLabel(o.status || o.paymentStatus) }}
                </span>
              </div>
              <div class="sum-line" style="margin-top:10px;margin-bottom:0">
                <span>{{ o.createdAt ? (o.createdAt | date: 'dd/MM/yyyy HH:mm') : '' }} · {{ paymentLabel(o.paymentMethod) }}</span>
                <b>{{ fmt(o.total ?? 0) }}</b>
              </div>
              @if (o.address) { <div class="section-sub" style="margin-top:6px">📍 {{ o.address }}</div> }
              <div class="panel-actions" style="margin-top:14px">
                <a class="secondary-btn" [routerLink]="['/encomenda', o.code]">Ver detalhe</a>
                @if (o.items?.length) {
                  <button class="secondary-btn" type="button" [disabled]="busyCode() === o.code" (click)="reorder(o)">
                    🔁 Repetir pedido
                  </button>
                }
                @if (canCancel(o)) {
                  <button class="secondary-btn" type="button" [disabled]="busyCode() === o.code" (click)="cancel(o)">
                    ✖️ Cancelar
                  </button>
                }
              </div>
            </div>
          } @empty {
            <div class="page-card empty-state compact">
              📦 Ainda não fizeste nenhuma encomenda.<br>
              <a class="primary-btn" routerLink="/" style="display:inline-block;margin-top:14px">Explorar lojas</a>
            </div>
          }
        }
      }
    </main>
  `,
})
export class OrdersPage {
  private readonly api = inject(ApiService);
  readonly auth = inject(AuthService);
  readonly ui = inject(UiService);
  private readonly cart = inject(CartService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  readonly orders = signal<Order[]>([]);
  readonly loading = signal(false);
  readonly busyCode = signal<string | null>(null);
  readonly error = signal<string | null>(null);
  readonly fmt = formatKz;
  readonly statusLabel = statusLabel;
  readonly paymentLabel = paymentLabel;

  constructor() {
    if (this.auth.isAuthenticated()) this.load();
  }

  async load(): Promise<void> {
    const token = this.auth.token();
    if (!token) return;
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await firstValueFrom(this.api.myOrders(token));
      this.orders.set(unwrapArray<Order>(res, 'orders'));
    } catch (err) {
      this.error.set(this.api.errorMessage(err));
    } finally {
      this.loading.set(false);
    }
  }

  isPending(o: Order): boolean {
    return /pending|aguard|created/.test((o.paymentStatus || o.status || '').toLowerCase());
  }

  isFailed(o: Order): boolean {
    return /fail|cancel|reject|refund/.test((o.paymentStatus || o.status || '').toLowerCase());
  }

  canCancel(o: Order): boolean {
    return ['pending', 'confirmed'].includes((o.status || '').toLowerCase())
      && o.paymentStatus !== 'paid';
  }

  async cancel(o: Order): Promise<void> {
    if (!confirm(`Cancelar a encomenda ${o.code}?`)) return;
    this.busyCode.set(o.code);
    try {
      await firstValueFrom(this.api.cancelOrder(o.code));
      this.toast.success('Encomenda cancelada.');
      await this.load();
    } catch (err) {
      this.toast.error(this.api.errorMessage(err));
    } finally {
      this.busyCode.set(null);
    }
  }

  async reorder(o: Order): Promise<void> {
    if (!o.storeId || !o.items?.length) return;
    this.busyCode.set(o.code);
    try {
      const res = await firstValueFrom(this.api.store(o.storeId));
      const store = unwrapObject<Store>(res, 'store');
      const products = unwrapArray<Product>(res, 'products');
      const byId = new Map(products.map((p) => [p.id, p]));
      this.cart.clear();
      let added = 0;
      for (const item of o.items) {
        const product = item.productId ? byId.get(item.productId) : undefined;
        if (!product) continue;
        for (let i = 0; i < item.qty; i++) this.cart.add(store, product);
        added += item.qty;
      }
      if (added === 0) {
        this.toast.error('Os artigos desta encomenda já não estão disponíveis.');
        return;
      }
      this.toast.success('Artigos adicionados ao carrinho!');
      await this.router.navigate(['/checkout']);
    } catch (err) {
      this.toast.error(this.api.errorMessage(err));
    } finally {
      this.busyCode.set(null);
    }
  }
}
