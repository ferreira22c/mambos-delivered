import { Component, effect, inject, signal } from '@angular/core';
import { AiSuggestion, CatalogService } from '../services/catalog.service';
import { CartService } from '../services/cart.service';
import { ToastService } from '../services/toast.service';
import { UiService } from '../services/ui.service';
import { formatKz } from '../utils';

@Component({
  selector: 'app-ai-modal',
  standalone: true,
  host: { '(document:keydown.escape)': 'ui.closeAi()' },
  template: `
    @if (ui.aiOpen()) {
      <div class="overlay" (click)="onBackdrop($event)">
        <div class="modal" role="dialog" aria-modal="true" aria-labelledby="aiTitle">
          <div class="modal-head">
            <h3 id="aiTitle">✨ Pedir com IA</h3>
            <button class="icon-close" type="button" aria-label="Fechar" (click)="ui.closeAi()">✕</button>
          </div>
          <p class="muted">Com base no catálogo de hoje e na hora do dia, eis uma sugestão para ti:</p>
          @if (suggestion(); as s) {
            <div style="margin:0 22px 16px;border:1px solid var(--line);border-radius:14px;padding:16px;display:flex;gap:14px;align-items:center">
              <span style="font-size:44px">{{ s.product.emoji || '🍽️' }}</span>
              <div style="flex:1">
                <b>{{ s.product.name }}</b>
                <div class="section-sub" style="font-size:12px">{{ s.store.name }} · {{ s.store.eta || '20–40 min' }}</div>
                <div class="price" style="margin-top:4px">{{ fmt(s.product.price) }}</div>
              </div>
            </div>
            <div class="modal-actions" style="display:grid;gap:8px">
              <button class="primary-btn" type="button" (click)="add(s)">➕ Adicionar ao carrinho</button>
              <button class="secondary-btn" type="button" style="width:100%" (click)="refresh()">🔄 Outra sugestão</button>
            </div>
          } @else {
            <div class="empty-state compact" style="margin:0 22px 18px">Ainda não há artigos disponíveis para sugerir.</div>
          }
        </div>
      </div>
    }
  `,
})
export class AiModalComponent {
  readonly ui = inject(UiService);
  private readonly catalog = inject(CatalogService);
  private readonly cart = inject(CartService);
  private readonly toast = inject(ToastService);
  readonly fmt = formatKz;
  readonly suggestion = signal<AiSuggestion | null>(null);

  constructor() {
    effect(() => {
      if (this.ui.aiOpen()) this.refresh();
    });
  }

  refresh(): void {
    this.suggestion.set(this.catalog.aiSuggestion());
  }

  add(s: AiSuggestion): void {
    const otherStore = !this.cart.isEmpty() && this.cart.storeId() !== s.store.id;
    this.cart.add(s.store, s.product);
    this.ui.closeAi();
    this.toast.success(
      `${s.product.emoji || '➕'} ${s.product.name} adicionado ao carrinho` +
        (otherStore ? ' (iniciámos um novo carrinho para esta loja)' : ''),
    );
    this.ui.openCart();
  }

  onBackdrop(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.ui.closeAi();
  }
}
