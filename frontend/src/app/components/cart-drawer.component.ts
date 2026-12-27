import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { CartService } from '../services/cart.service';
import { UiService } from '../services/ui.service';
import { formatKz } from '../utils';

@Component({
  selector: 'app-cart-drawer',
  standalone: true,
  host: { '(document:keydown.escape)': 'ui.closeCart()' },
  template: `
    @if (ui.cartOpen()) {
      <div class="overlay cart-overlay" (click)="onBackdrop($event)">
        <aside class="cart-drawer" role="dialog" aria-modal="true" aria-label="O teu carrinho">
          <div class="modal-head">
            <h3>O teu carrinho</h3>
            <button class="icon-close" type="button" aria-label="Fechar" (click)="ui.closeCart()">✕</button>
          </div>

          <div class="cart-items">
            @if (cart.isEmpty()) {
              <div class="empty-state compact" style="margin-top:24px">
                🛒 O teu carrinho está vazio.<br>Explora as lojas e enche-o de mambos!
              </div>
            } @else {
              @for (item of cart.items(); track item.productId) {
                <div class="cart-row">
                  <span class="emoji" aria-hidden="true">{{ item.emoji }}</span>
                  <div class="info">
                    <b>{{ item.name }}</b>
                    <small>{{ fmt(item.price) }} × {{ item.qty }}</small>
                  </div>
                  <strong>{{ fmt(item.price * item.qty) }}</strong>
                  <div class="qty-ctrl">
                    <button type="button" aria-label="Diminuir" (click)="cart.changeQty(item.productId, -1)">−</button>
                    <span>{{ item.qty }}</span>
                    <button class="add" type="button" aria-label="Aumentar" (click)="cart.changeQty(item.productId, 1)">+</button>
                  </div>
                </div>
              }
            }
          </div>

          @if (!cart.isEmpty()) {
            <div class="cart-summary">
              <div class="sum-line"><span>Subtotal</span><b>{{ fmt(cart.subtotal()) }}</b></div>
              <div class="sum-line"><span>Entrega ({{ cart.storeName() }})</span><b>{{ fmt(cart.deliveryFee()) }}</b></div>
              <div class="sum-line total"><span>Total</span><span>{{ fmt(cart.total()) }}</span></div>
              <button class="primary-btn" type="button" (click)="goCheckout()">Finalizar pedido →</button>
              <p class="secure-note" style="margin-top:10px;justify-content:center">🎁 Usa <b>MAMBOS15</b> no checkout para 15% OFF</p>
            </div>
          }
        </aside>
      </div>
    }
  `,
})
export class CartDrawerComponent {
  readonly cart = inject(CartService);
  readonly ui = inject(UiService);
  private readonly router = inject(Router);
  readonly fmt = formatKz;

  onBackdrop(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.ui.closeCart();
  }

  goCheckout(): void {
    this.ui.closeCart();
    this.router.navigate(['/checkout']);
  }
}
