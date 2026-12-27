import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CatalogService } from '../services/catalog.service';
import { LocationService } from '../services/location.service';
import { formatKz } from '../utils';

@Component({
  selector: 'app-store-grid',
  standalone: true,
  imports: [RouterLink],
  template: `
    <section class="section" id="storesSection">
      <div class="section-head">
        <h2>Lojas perto de ti</h2>
        <span class="section-sub">{{ count() }} {{ count() === 1 ? 'loja disponível' : 'lojas disponíveis' }} · {{ location.address() }}</span>
      </div>

      @if (catalog.error() && catalog.usingFallback()) {
        <div class="backend-banner" style="border-radius:12px;margin-bottom:14px;">
          ⚠️ {{ catalog.error() }} — a mostrar catálogo de demonstração.
        </div>
      }

      @if (catalog.loading()) {
        <div class="skeleton-grid" aria-label="A carregar lojas">
          @for (n of [1, 2, 3, 4]; track n) { <div class="skeleton-card"></div> }
        </div>
      } @else {
        <div class="store-grid">
          @for (store of catalog.stores(); track store.id) {
            <a class="store-card" [routerLink]="['/loja', store.id]">
              <div class="store-cover" [style.background]="store.color || 'linear-gradient(135deg,#f59e0b,#d97706)'">
                @if (store.tag) { <span class="store-tag">{{ store.tag }}</span> }
                <span aria-hidden="true">{{ store.emoji || '🛍️' }}</span>
              </div>
              <div class="store-info">
                <div class="store-name">{{ store.name }}</div>
                <div class="store-meta">
                  <span><span class="star">★</span> <b>{{ store.rating ?? '4,7' }}</b></span>
                  <span>🛵 <b>{{ store.eta || '20–40 min' }}</b></span>
                  <span>Entrega <b>{{ fmt(store.deliveryFee ?? store.fee) }}</b></span>
                </div>
              </div>
            </a>
          } @empty {
            <div class="empty-state">😕 Não encontrámos lojas para essa pesquisa. Tenta outro termo ou categoria.</div>
          }
        </div>
      }
    </section>
  `,
})
export class StoreGridComponent {
  readonly catalog = inject(CatalogService);
  readonly location = inject(LocationService);
  readonly count = computed(() => this.catalog.stores().length);
  readonly fmt = formatKz;
}
