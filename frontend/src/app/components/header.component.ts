import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { AuthService } from '../services/auth.service';
import { CartService } from '../services/cart.service';
import { CatalogService } from '../services/catalog.service';
import { LocationService } from '../services/location.service';
import { UiService } from '../services/ui.service';

@Component({
  selector: 'app-header',
  standalone: true,
  imports: [RouterLink, RouterLinkActive],
  host: { '(document:click)': 'onDocumentClick($event)' },
  template: `
    <header class="topbar">
      <div class="topbar-inner">
        <button class="brand" type="button" aria-label="Mambos Delivered — início" (click)="goHome()">
          <span class="brand-mark" aria-hidden="true">M</span>
          <span class="brand-text">Mambos<strong>Delivered</strong></span>
        </button>

        <div class="address-wrap" #addressWrap>
          <button class="address-btn" type="button" title="Alterar morada"
            [attr.aria-expanded]="addressOpen()" (click)="toggleAddress()">
            <span class="pin" aria-hidden="true">📍</span>
            <span class="address-label">
              <small>Entregar em</small>
              <b>{{ location.address() }}</b>
            </span>
            <span class="chev" aria-hidden="true">▾</span>
          </button>

          @if (addressOpen()) {
            <div class="autocomplete" role="listbox" aria-label="Bairros de Luanda">
              <div class="autocomplete-head">
                <input type="text" [value]="location.query()" (input)="onQuery($event)"
                  placeholder="Escreve o teu bairro..." autocomplete="off"
                  (keydown.enter)="confirmTyped()" (keydown.escape)="addressOpen.set(false)">
              </div>
              @for (item of location.suggestions(); track item) {
                <button type="button" role="option" (click)="selectAddress(item)">📍 {{ item }}</button>
              } @empty {
                <button type="button" (click)="confirmTyped()">📍 Usar "{{ location.query() || 'Luanda' }}"</button>
              }
              <button type="button" (click)="openLocationModal()">🗺️ Escolher na lista de bairros</button>
            </div>
          }
        </div>

        <label class="search-box">
          <span aria-hidden="true">🔎</span>
          <input type="search" [value]="catalog.currentQuery()" (input)="onSearch($event)"
            placeholder="Procurar lojas ou produtos..." autocomplete="off" aria-label="Procurar lojas ou produtos">
        </label>

        <div class="top-actions">
          <button class="ghost-btn cta-ai" type="button" title="Sugestão inteligente" (click)="ui.openAi()">
            ✨ Pedir com IA
          </button>
          <button class="cart-btn" type="button" aria-label="Abrir carrinho" (click)="ui.openCart()">
            🛒 <span class="cart-count">{{ cart.count() }}</span>
          </button>
          @if (auth.isAuthenticated()) {
            <a class="profile-btn" routerLink="/perfil" title="A minha conta">
              <span class="profile-dot"></span> {{ auth.user()?.name || 'Conta' }}
            </a>
          } @else {
            <button class="profile-btn" type="button" (click)="ui.openAuth()">👤 Entrar</button>
          }
        </div>
      </div>

      <nav class="role-nav" aria-label="Áreas da aplicação">
        <div class="role-nav-inner">
          <a routerLink="/" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: true }">🍽️ Cliente</a>
          <a routerLink="/encomendas" routerLinkActive="active">📦 Encomendas</a>
          <a routerLink="/perfil" routerLinkActive="active">👤 Conta &amp; Carteira</a>
          @if (isPartnerOrAdmin()) {
            <a routerLink="/parceiro" routerLinkActive="active">🏪 Área do Parceiro</a>
          }
          @if (isAdmin()) {
            <a routerLink="/admin" routerLinkActive="active">🛠️ Painel Admin</a>
          }
          <span class="role-nav-spacer"></span>
          <span class="role-tag">{{ roleLabel() }}</span>
        </div>
      </nav>
    </header>
  `,
})
export class HeaderComponent {
  readonly ui = inject(UiService);
  readonly cart = inject(CartService);
  readonly location = inject(LocationService);
  readonly catalog = inject(CatalogService);
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly addressOpen = signal(false);
  private readonly addressWrap = viewChild<ElementRef<HTMLDivElement>>('addressWrap');
  readonly isPartnerOrAdmin = computed(() => ['partner', 'admin'].includes(this.auth.user()?.role || ''));
  readonly isAdmin = computed(() => this.auth.user()?.role === 'admin');
  readonly roleLabel = computed(() => {
    const role = this.auth.user()?.role;
    if (role === 'admin') return 'Administrador';
    if (role === 'partner') return 'Parceiro';
    if (role === 'customer') return 'Cliente';
    return 'Visitante';
  });

  onDocumentClick(event: MouseEvent): void {
    if (!this.addressOpen()) return;
    const el = this.addressWrap()?.nativeElement;
    if (el && !el.contains(event.target as Node)) this.addressOpen.set(false);
  }

  goHome(): void {
    this.addressOpen.set(false);
    this.router.navigate(['/']);
  }

  toggleAddress(): void {
    this.addressOpen.update((v) => !v);
    if (this.addressOpen()) this.location.setQuery('');
  }

  onQuery(event: Event): void {
    this.location.setQuery((event.target as HTMLInputElement).value);
  }

  selectAddress(addr: string): void {
    this.location.setAddress(addr);
    this.addressOpen.set(false);
    this.catalog.loadCatalog({ category: this.catalog.currentCategory(), q: this.catalog.currentQuery() });
  }

  confirmTyped(): void {
    this.selectAddress(this.location.query());
  }

  openLocationModal(): void {
    this.addressOpen.set(false);
    this.ui.openLocation();
  }

  onSearch(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.catalog.currentQuery.set(value);
    this.ui.searchQuery.set(value);
    if (this.router.url !== '/') this.router.navigate(['/']);
  }
}
