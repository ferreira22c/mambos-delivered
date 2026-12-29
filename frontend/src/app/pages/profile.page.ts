import { DatePipe } from '@angular/common';
import { Component, ElementRef, effect, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import type { Stripe, StripeCardElement } from '@stripe/stripe-js';
// "/pure" carrega Stripe.js apenas quando uma chave publicável está configurada.
import { loadStripe } from '@stripe/stripe-js/pure';
import { ConnectStatus, PaymentConfig, SavedCard, WalletTopupConfirmResponse } from '../models';
import { ApiService } from '../services/api.service';
import { AuthService } from '../services/auth.service';
import { LocationService } from '../services/location.service';
import { ToastService } from '../services/toast.service';
import { UiService } from '../services/ui.service';
import { cardBrandLabel, cardExpiry, formatKz, stripeErrorMessage, unwrapArray } from '../utils';

interface SavedAddress {
  id: string;
  label: string;
  address: string;
  isDefault: boolean;
  createdAt?: string;
}

interface WalletTx {
  amount: number;
  balanceAfter: number;
  reason: string;
  orderCode?: string | null;
  createdAt: string;
}

@Component({
  selector: 'app-profile-page',
  standalone: true,
  imports: [RouterLink, DatePipe],
  template: `
    <main class="page-wrap">
      <a class="back-link" routerLink="/">← Voltar às lojas</a>
      <h1 class="page-title">A minha conta</h1>

      @if (!auth.isAuthenticated()) {
        <div class="page-card empty-state compact">
          🔒 Inicia sessão para ver a tua carteira, moradas e encomendas.
          <div style="margin-top:14px"><button class="primary-btn" type="button" (click)="ui.openAuth()">Entrar / Registar</button></div>
        </div>
      } @else {
        <div class="panel-grid">
          <div class="page-card" style="margin:0">
            <h3 style="margin:0 0 12px">Dados pessoais</h3>
            <div class="sum-line"><span>Telemóvel</span><b>{{ auth.user()?.phone || '—' }}</b></div>
            <div class="sum-line"><span>Papel</span><b>{{ roleLabel() }}</b></div>
            <label class="field inline-field" style="margin-bottom:10px">
              <span>Nome</span>
              <input type="text" [value]="editName()" (input)="editName.set($any($event.target).value)" autocomplete="name">
            </label>
            <label class="field inline-field" style="margin-bottom:10px">
              <span>Email</span>
              <input type="email" [value]="editEmail()" (input)="editEmail.set($any($event.target).value)" autocomplete="email">
            </label>
            <label class="field inline-field" style="margin-bottom:12px">
              <span>Nova palavra-passe (opcional)</span>
              <input type="password" [value]="editPassword()" (input)="editPassword.set($any($event.target).value)"
                placeholder="Mínimo 6 caracteres" autocomplete="new-password">
            </label>
            @if (profileError()) { <p class="error-text" style="margin:0 0 10px">{{ profileError() }}</p> }
            <button class="primary-btn" type="button" [disabled]="profileBusy()" (click)="saveProfile()">
              {{ profileBusy() ? 'A guardar...' : 'Guardar alterações' }}
            </button>
          </div>

          <div>
            <div class="wallet-balance">
              <div><small>Carteira Mambos</small><b>{{ fmt(auth.walletBalance()) }}</b></div>
              <span style="font-size:32px">👛</span>
            </div>
            <div class="page-card" style="margin-top:12px">
              @if (!topupOpen()) {
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
                  <div>
                    <h3 style="margin:0">Adicionar dinheiro</h3>
                    <p class="muted inline" style="margin-top:4px">Carrega a carteira com cartão Visa ou Mastercard.</p>
                  </div>
                  @if (cardsAvailable()) {
                    <button class="primary-btn" type="button" style="padding:8px 12px;font-size:12px"
                      [disabled]="topupBusy()" (click)="openTopup()">＋ Adicionar dinheiro</button>
                  } @else {
                    <span class="muted" style="font-size:12px">Pagamento com cartão indisponível.</span>
                  }
                </div>
              } @else {
                <h3 style="margin:0 0 4px">Adicionar dinheiro</h3>
                <p class="muted inline" style="margin-bottom:10px">Escolhe o valor (entre Kz 500 e Kz 500 000). O saldo é creditado assim que o pagamento for confirmado.</p>
                <div class="location-chips" style="margin:0 0 10px">
                  @for (v of topupPresets; track v) {
                    <button type="button" [class.active]="topupAmount() === v" [disabled]="topupBusy()"
                      (click)="topupAmount.set(v)">{{ fmt(v) }}</button>
                  }
                </div>
                <label class="field inline-field" style="margin-bottom:10px">
                  <span>Outro valor (Kz)</span>
                  <input type="number" min="500" max="500000" step="100" [value]="topupAmount()"
                    [disabled]="topupBusy()" (input)="onTopupAmountInput($event)">
                </label>
                @if (cards().length) {
                  <div class="pay-methods" style="margin:0 0 10px">
                    @for (c of cards(); track c.id) {
                      <label class="pay-option" [class.selected]="topupCardId() === c.id">
                        <input type="radio" name="topup-card" [checked]="topupCardId() === c.id"
                          [disabled]="topupBusy()" (change)="selectTopupCard(c.id)">
                        💳 {{ brandLabel(c.brand) }} •••• {{ c.last4 }}
                        <span class="pay-note">Validade {{ expiry(c) }}</span>
                      </label>
                    }
                    <label class="pay-option" [class.selected]="!topupCardId()">
                      <input type="radio" name="topup-card" [checked]="!topupCardId()"
                        [disabled]="topupBusy()" (change)="selectTopupCard('')">
                      ➕ Pagar com um cartão novo
                    </label>
                  </div>
                }
                @if (!topupCardId()) {
                  <div class="card-fields" style="margin-bottom:10px">
                    <div #topupCardEl class="stripe-element-box" [class.focused]="topupFocused()"
                      aria-label="Dados do cartão para carregar a carteira (Stripe Elements)"></div>
                    <p class="secure-note">🔒 Os dados do cartão são introduzidos diretamente no iframe seguro do Stripe e nunca passam pelo servidor Mambos. O banco pode pedir confirmação (3D Secure).</p>
                  </div>
                }
                @if (topupError()) { <p class="error-text" style="margin:0 0 8px">{{ topupError() }}</p> }
                @if (topupNotice()) { <p class="muted inline" style="margin:0 0 8px">{{ topupNotice() }}</p> }
                <div class="panel-actions">
                  <button class="primary-btn" type="button" [disabled]="topupBusy() || (!topupCardId() && !topupCardElement())" (click)="payTopup()">
                    {{ topupBusy() ? 'A processar pagamento...' : 'Pagar ' + fmt(topupAmount()) }}
                  </button>
                  <button class="secondary-btn" type="button" [disabled]="topupBusy()" (click)="closeTopup()">Cancelar</button>
                </div>
                @if (pendingTopupId()) {
                  <button class="secondary-btn" type="button" style="margin-top:8px" [disabled]="topupBusy()" (click)="checkPendingTopup()">
                    Já paguei · confirmar saldo
                  </button>
                }
              }
            </div>
            <div class="page-card" style="margin-top:12px">
              <h3 style="margin:0 0 6px">Movimentos</h3>
              @if (txError()) { <p class="error-text" style="margin:8px 0 0">{{ txError() }}</p> }
              @if (transactions().length) {
                @for (tx of transactions(); track $index) {
                  <div class="sum-line" style="margin:10px 0 0;padding-bottom:8px;border-bottom:1px solid var(--line)">
                    <span>
                      <b [class.ok-text]="tx.amount > 0" [style.color]="tx.amount < 0 ? 'var(--accent)' : ''">
                        {{ tx.amount > 0 ? '+' : '−' }} {{ fmt(Math.abs(tx.amount)) }}
                      </b>
                      <br><small class="muted">{{ tx.reason || 'Movimento' }}
                        @if (tx.orderCode) { · {{ tx.orderCode }} }
                        @if (tx.createdAt) { · {{ tx.createdAt | date: 'dd/MM HH:mm' }} }
                      </small>
                    </span>
                    <span class="muted">Saldo {{ fmt(tx.balanceAfter) }}</span>
                  </div>
                }
              } @else {
                <p class="muted inline" style="margin-top:10px">Ainda não há movimentos na carteira.</p>
              }
            </div>
          </div>
        </div>

        <div class="page-card panel-section">
          <h3 style="margin:0 0 6px">Moradas guardadas</h3>
          <p class="muted inline" style="margin-bottom:14px">Usa uma morada guardada no checkout sem a voltar a escrever.</p>
          <div class="panel-form" style="margin-bottom:14px">
            <label class="field inline-field">
              <span>Etiqueta</span>
              <input type="text" [value]="addrLabel()" (input)="addrLabel.set($any($event.target).value)" placeholder="Casa, Trabalho...">
            </label>
            <label class="field inline-field" style="grid-column:span 2">
              <span>Morada</span>
              <input type="text" [value]="addrLine()" (input)="addrLine.set($any($event.target).value)" placeholder="Maianga, Rua 21 de Janeiro">
            </label>
            <button class="primary-btn" type="button" [disabled]="addrBusy()" (click)="addAddress()">＋ Adicionar</button>
          </div>
          @if (addrError()) { <p class="error-text" style="margin:0 0 10px">{{ addrError() }}</p> }
          @for (a of addresses(); track a.id) {
            <div class="panel-row" style="grid-template-columns:1fr auto;align-items:center">
              <div>
                <b>{{ a.label }}</b> @if (a.isDefault) { <span class="status-badge">Principal</span> }
                <div class="section-sub">{{ a.address }}</div>
              </div>
              <div class="panel-actions">
                <button class="secondary-btn" type="button" (click)="useAddress(a)">Usar</button>
                <button class="secondary-btn" type="button" (click)="removeAddress(a.id)">Eliminar</button>
              </div>
            </div>
          } @empty {
            <p class="muted inline">Nenhuma morada guardada ainda.</p>
          }
        </div>

        <div class="page-card panel-section">
          <div class="panel-row-head">
            <div>
              <h3 style="margin:0 0 4px">Cartões guardados</h3>
              <p class="muted inline">Vincula um cartão à tua conta para pagar mais rápido nas próximas encomendas.</p>
            </div>
            @if (cardsAvailable() && !addingCard()) {
              <button class="primary-btn" type="button" style="padding:8px 12px;font-size:12px"
                [disabled]="cardsLoading() || cardBusy()" (click)="openAddCard()">
                ＋ Adicionar cartão
              </button>
            }
          </div>

          @if (cardsError()) { <p class="error-text" style="margin:10px 0 0">{{ cardsError() }}</p> }

          @if (!cardsAvailable()) {
            <p class="muted inline" style="margin-top:10px">Pagamento com cartão indisponível neste servidor.</p>
          } @else {
            <div style="margin-top:12px">
              @if (cardsLoading()) {
                <p class="muted inline">A carregar cartões...</p>
              } @else {
                @for (c of cards(); track c.id) {
                  <div class="panel-row" style="grid-template-columns:1fr auto;align-items:center;margin-bottom:8px">
                    <div>
                      <b>💳 {{ brandLabel(c.brand) }} •••• {{ c.last4 }}</b>
                      <div class="section-sub">Validade {{ expiry(c) }} @if (c.funding === 'debit') { · Débito }</div>
                    </div>
                    <button class="secondary-btn" type="button" [disabled]="cardBusy()" (click)="removeCard(c)">Remover</button>
                  </div>
                } @empty {
                  @if (!addingCard()) {
                    <p class="muted inline">Ainda não tens cartões guardados. Adiciona um cartão Visa ou Mastercard.</p>
                  }
                }
              }
            </div>

            @if (addingCard()) {
              <div class="card-fields" style="margin-top:12px">
                <b style="font-size:13px">Novo cartão</b>
                <div #cardSetupEl class="stripe-element-box" [class.focused]="cardFocused()"
                  aria-label="Dados do cartão para guardar (Stripe Elements)"></div>
                @if (cardError()) { <p class="stripe-error">{{ cardError() }}</p> }
                <p class="secure-note">🔒 Os dados do cartão são introduzidos diretamente no iframe seguro do Stripe e nunca passam pelo servidor Mambos. O banco pode pedir confirmação (3D Secure) ao guardar.</p>
                <div class="panel-actions" style="margin-top:6px">
                  <button class="primary-btn" type="button" [disabled]="cardBusy() || !cardElement()" (click)="saveCard()">
                    {{ cardBusy() ? 'A guardar...' : 'Guardar cartão' }}
                  </button>
                  <button class="secondary-btn" type="button" [disabled]="cardBusy()" (click)="closeAddCard()">Cancelar</button>
                </div>
              </div>
            }
          }
        </div>

        <div class="page-card panel-section">
          <h3 style="margin:0 0 6px">Acesso rápido</h3>
          <div class="panel-actions" style="margin-top:12px">
            <a class="secondary-btn" routerLink="/encomendas">📦 Ver encomendas</a>
            @if (isPartnerOrAdmin()) { <a class="primary-btn" routerLink="/parceiro">🏪 Área do Parceiro</a> }
            @if (isAdmin()) { <a class="primary-btn" routerLink="/admin">🛠️ Painel Admin</a> }
            <button class="secondary-btn" type="button" (click)="auth.logout()">Terminar sessão</button>
          </div>
        </div>

        <div class="page-card panel-section">
          <h3 style="margin:0 0 6px">Tornar parceiro</h3>
          <p class="muted inline" style="margin-bottom:14px">
            Liga a tua loja ao Stripe Connect para receber pagamentos por cartão diretamente na tua conta.
          </p>
          @if (connectStatus(); as cs) {
            <p class="muted inline" style="margin-bottom:12px">
              Estado: <b>{{ cs.connected || cs.onboarded ? 'Conta ligada ✅' : 'Ainda não ligada' }}</b>
              @if (cs.payoutsEnabled) { · Pagamentos ativos }
            </p>
          }
          @if (connectError()) { <p class="error-text" style="margin:0 0 12px">{{ connectError() }}</p> }
          <button class="primary-btn" type="button" [disabled]="connectBusy()" (click)="onboard()">
            {{ connectBusy() ? 'A preparar...' : '🚀 Tornar parceiro / Ligar Stripe Connect' }}
          </button>
        </div>
      }
    </main>
  `,
})
export class ProfilePage {
  private readonly api = inject(ApiService);
  readonly auth = inject(AuthService);
  readonly ui = inject(UiService);
  readonly location = inject(LocationService);
  private readonly toast = inject(ToastService);

  readonly fmt = formatKz;
  readonly Math = Math;

  readonly editName = signal('');
  readonly editEmail = signal('');
  readonly editPassword = signal('');
  readonly profileBusy = signal(false);
  readonly profileError = signal<string | null>(null);

  readonly transactions = signal<WalletTx[]>([]);
  readonly txError = signal<string | null>(null);
  readonly topupPresets = [2000, 5000, 10000, 20000, 50000];
  readonly topupOpen = signal(false);
  readonly topupAmount = signal(5000);
  readonly topupCardId = signal('');
  readonly topupBusy = signal(false);
  readonly topupError = signal<string | null>(null);
  readonly topupNotice = signal<string | null>(null);
  readonly topupFocused = signal(false);
  readonly topupCardElement = signal<StripeCardElement | null>(null);
  readonly pendingTopupId = signal<string | null>(null);
  private readonly topupCardEl = viewChild<ElementRef<HTMLDivElement>>('topupCardEl');
  private topupElements: ReturnType<Stripe['elements']> | null = null;
  private topupMountedOn: HTMLElement | null = null;

  readonly addresses = signal<SavedAddress[]>([]);
  readonly addrLabel = signal('Casa');
  readonly addrLine = signal('');
  readonly addrBusy = signal(false);
  readonly addrError = signal<string | null>(null);

  readonly connectStatus = signal<ConnectStatus | null>(null);
  readonly connectBusy = signal(false);
  readonly connectError = signal<string | null>(null);

  private readonly cardSetupEl = viewChild<ElementRef<HTMLDivElement>>('cardSetupEl');
  readonly cards = signal<SavedCard[]>([]);
  readonly cardsLoading = signal(true);
  readonly brandLabel = cardBrandLabel;
  readonly expiry = (card: SavedCard) => cardExpiry(card.expMonth, card.expYear);
  readonly cardsAvailable = signal(true);
  readonly addingCard = signal(false);
  readonly cardBusy = signal(false);
  readonly cardFocused = signal(false);
  readonly cardError = signal<string | null>(null);
  readonly cardsError = signal<string | null>(null);
  readonly paymentConfig = signal<PaymentConfig | null>(null);
  readonly stripe = signal<Stripe | null>(null);
  readonly cardElement = signal<StripeCardElement | null>(null);
  private elements: ReturnType<Stripe['elements']> | null = null;
  private mountedOn: HTMLElement | null = null;
  private stripeLoading: Promise<Stripe | null> | null = null;
  private loadedForToken: string | null = null;

  constructor() {
    effect(() => {
      const user = this.auth.user();
      if (user) {
        this.editName.set(user.name || '');
        this.editEmail.set(user.email || '');
      }
    });
    // Carrega os dados da conta quando há sessão (inclui login feito no modal sem recarregar a página).
    effect(() => {
      const token = this.auth.token();
      if (!token) {
        this.loadedForToken = null;
        this.cards.set([]);
        return;
      }
      if (this.loadedForToken === token) return;
      this.loadedForToken = token;
      this.addrLine.set(this.location.address());
      void this.auth.refreshMe().catch(() => {});
      void this.loadAccountData();
      const role = this.auth.user()?.role;
      if (role === 'partner' || role === 'admin') void this.loadStatus();
    });
    // Monta o Stripe Card Element apenas quando o formulário "Adicionar cartão" está aberto.
    effect(() => {
      const open = this.addingCard();
      const stripe = this.stripe();
      const container = this.cardSetupEl()?.nativeElement;
      if (!open || !stripe || !container) return;
      setTimeout(() => {
        if (this.addingCard()) this.mountCardElement();
      }, 0);
    });
    // Monta o Stripe Card Element da recarga quando o formulário está aberto e o cartão novo está selecionado.
    effect(() => {
      const open = this.topupOpen();
      const cardId = this.topupCardId();
      const stripe = this.stripe();
      const container = this.topupCardEl()?.nativeElement;
      if (!open || cardId || !stripe || !container) return;
      setTimeout(() => {
        if (this.topupOpen() && !this.topupCardId()) this.mountTopupCardElement();
      }, 0);
    });
  }

  readonly isPartnerOrAdmin = () => ['partner', 'admin'].includes(this.auth.user()?.role || '');
  readonly isAdmin = () => this.auth.user()?.role === 'admin';
  readonly roleLabel = () => {
    const role = this.auth.user()?.role;
    return role === 'admin' ? 'Administrador' : role === 'partner' ? 'Parceiro' : 'Cliente';
  };

  private async loadAccountData(): Promise<void> {
    await Promise.allSettled([this.loadTransactions(), this.loadAddresses(), this.loadCards()]);
  }

  async loadCards(): Promise<void> {
    this.cardsLoading.set(true);
    this.cardsError.set(null);
    try {
      const cfg = this.paymentConfig() || await firstValueFrom(this.api.paymentConfig());
      this.paymentConfig.set(cfg);
      if (!cfg?.stripeEnabled) {
        this.cardsAvailable.set(false);
        this.cards.set([]);
        return;
      }
      this.cardsAvailable.set(true);
      const res = await firstValueFrom(this.api.stripeCards(this.auth.token()));
      this.cards.set(unwrapArray<SavedCard>(res, 'cards'));
    } catch (err) {
      const msg = this.api.errorMessage(err);
      if (/Stripe não configurado/i.test(msg)) {
        this.cardsAvailable.set(false);
        this.cards.set([]);
      } else {
        this.cardsError.set(msg);
      }
    } finally {
      this.cardsLoading.set(false);
    }
  }

  private async ensureStripe(): Promise<Stripe | null> {
    if (this.stripe()) return this.stripe();
    if (this.stripeLoading) return this.stripeLoading;
    this.stripeLoading = (async () => {
      try {
        const cfg = this.paymentConfig() || await firstValueFrom(this.api.paymentConfig());
        this.paymentConfig.set(cfg);
        if (!cfg?.stripeEnabled || !cfg?.publishableKey) {
          this.cardsAvailable.set(false);
          this.cardsError.set('Pagamento com cartão indisponível neste servidor.');
          return null;
        }
        const stripe = await loadStripe(cfg.publishableKey);
        if (!stripe) {
          this.cardsError.set('Não foi possível carregar o Stripe.js.');
          return null;
        }
        this.stripe.set(stripe);
        return stripe;
      } catch {
        this.cardsError.set('Não foi possível carregar o Stripe.js. Verifica a tua ligação e tenta novamente.');
        return null;
      } finally {
        this.stripeLoading = null;
      }
    })();
    return this.stripeLoading;
  }

  private mountCardElement(): void {
    const stripe = this.stripe();
    const container = this.cardSetupEl()?.nativeElement;
    if (!stripe || !container) return;
    if (this.mountedOn === container && this.cardElement()) return;
    this.destroyCardElement();
    this.elements = stripe.elements({ locale: 'pt' });
    const card = this.elements.create('card', {
      style: {
        base: {
          color: '#1b1d21',
          fontFamily: '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
          fontSize: '15px',
          '::placeholder': { color: '#9aa0aa' },
        },
        invalid: { color: '#e5484d' },
      },
    });
    card.mount(container);
    card.on('change', (event) => this.cardError.set(event.error?.message || null));
    card.on('focus', () => this.cardFocused.set(true));
    card.on('blur', () => this.cardFocused.set(false));
    this.mountedOn = container;
    this.cardElement.set(card);
  }

  private destroyCardElement(): void {
    try { this.cardElement()?.destroy(); } catch { /* ignore */ }
    this.cardElement.set(null);
    this.elements = null;
    this.mountedOn = null;
    this.cardFocused.set(false);
  }

  async openAddCard(): Promise<void> {
    this.cardsError.set(null);
    this.cardError.set(null);
    const stripe = await this.ensureStripe();
    if (!stripe) return;
    this.addingCard.set(true);
  }

  closeAddCard(): void {
    this.destroyCardElement();
    this.addingCard.set(false);
    this.cardError.set(null);
  }

  async saveCard(): Promise<void> {
    const stripe = this.stripe();
    const card = this.cardElement();
    const token = this.auth.token();
    if (!stripe || !card || !token) {
      this.cardError.set('O campo do cartão ainda não está pronto. Tenta novamente.');
      return;
    }
    this.cardBusy.set(true);
    this.cardError.set(null);
    this.cardsError.set(null);
    try {
      const setup = await firstValueFrom(this.api.createStripeCardSetupIntent(token));
      if (!setup?.clientSecret) throw new Error('O servidor não devolveu o clientSecret do SetupIntent.');
      const user = this.auth.user();
      const result = await stripe.confirmCardSetup(setup.clientSecret, {
        payment_method: {
          card,
          billing_details: {
            name: user?.name || undefined,
            email: user?.email || undefined,
            phone: user?.phone || undefined,
          },
        },
      });
      if (result.error) {
        this.cardError.set(stripeErrorMessage(result.error, 'Não foi possível guardar o cartão. Tenta novamente.'));
        return;
      }
      const status = result.setupIntent?.status;
      if (status === 'requires_action') {
        this.cardError.set('Completa a autenticação do banco para guardar o cartão.');
        return;
      }
      if (status !== 'succeeded') {
        this.cardError.set(`Estado inesperado ao guardar o cartão: ${status || 'desconhecido'}.`);
        return;
      }
      this.closeAddCard();
      await this.loadCards();
      this.toast.success('Cartão guardado na tua conta!');
    } catch (err) {
      this.cardError.set(this.api.errorMessage(err));
    } finally {
      this.cardBusy.set(false);
    }
  }

  async removeCard(card: SavedCard): Promise<void> {
    if (typeof window !== 'undefined' &&
        !window.confirm(`Remover o cartão ${this.brandLabel(card.brand)} •••• ${card.last4} da tua conta?`)) {
      return;
    }
    this.cardBusy.set(true);
    this.cardsError.set(null);
    try {
      const res = await firstValueFrom(this.api.deleteStripeCard(card.id, this.auth.token()));
      this.cards.set(unwrapArray<SavedCard>(res, 'cards'));
      this.toast.show('Cartão removido.');
    } catch (err) {
      this.cardsError.set(this.api.errorMessage(err));
    } finally {
      this.cardBusy.set(false);
    }
  }

  async saveProfile(): Promise<void> {
    this.profileBusy.set(true);
    this.profileError.set(null);
    try {
      const body: { name: string; email: string; password?: string } = {
        name: this.editName().trim(),
        email: this.editEmail().trim(),
      };
      if (this.editPassword().trim()) body.password = this.editPassword().trim();
      const res = await firstValueFrom(this.api.updateProfile(body));
      this.editPassword.set('');
      localStorage.setItem('mambos.user', JSON.stringify(res.user));
      await this.auth.refreshMe();
      this.toast.success('Dados actualizados com sucesso!');
    } catch (err) {
      this.profileError.set(this.api.errorMessage(err));
    } finally {
      this.profileBusy.set(false);
    }
  }

  async loadTransactions(): Promise<void> {
    try {
      const res = await firstValueFrom(this.api.walletTransactions());
      this.transactions.set(unwrapArray<WalletTx>(res, 'transactions'));
    } catch (err) {
      this.txError.set(this.api.errorMessage(err));
    }
  }

  private mountTopupCardElement(): void {
    const stripe = this.stripe();
    const container = this.topupCardEl()?.nativeElement;
    if (!stripe || !container) return;
    if (this.topupMountedOn === container && this.topupCardElement()) return;
    this.destroyTopupCardElement();
    this.topupElements = stripe.elements({ locale: 'pt' });
    const card = this.topupElements.create('card', {
      style: {
        base: {
          color: '#1b1d21',
          fontFamily: '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
          fontSize: '15px',
          '::placeholder': { color: '#9aa0aa' },
        },
        invalid: { color: '#e5484d' },
      },
    });
    card.mount(container);
    card.on('change', (event) => {
      if (event.error) this.topupError.set(stripeErrorMessage(event.error, event.error.message));
    });
    card.on('focus', () => this.topupFocused.set(true));
    card.on('blur', () => this.topupFocused.set(false));
    this.topupMountedOn = container;
    this.topupCardElement.set(card);
  }

  private destroyTopupCardElement(): void {
    try { this.topupCardElement()?.destroy(); } catch { /* ignore */ }
    this.topupCardElement.set(null);
    this.topupElements = null;
    this.topupMountedOn = null;
    this.topupFocused.set(false);
  }

  async openTopup(): Promise<void> {
    this.topupError.set(null);
    this.topupNotice.set(null);
    const stripe = await this.ensureStripe();
    if (!stripe) {
      const msg = this.cardsError() || 'Pagamento com cartão indisponível neste servidor.';
      this.topupError.set(msg);
      this.toast.error(msg);
      return;
    }
    this.pendingTopupId.set(null);
    this.topupCardId.set(this.cards()[0]?.id || '');
    this.topupOpen.set(true);
  }

  closeTopup(): void {
    this.destroyTopupCardElement();
    this.topupOpen.set(false);
    this.topupError.set(null);
    this.topupNotice.set(null);
    this.pendingTopupId.set(null);
    this.topupCardId.set('');
  }

  selectTopupCard(id: string): void {
    if (id) this.destroyTopupCardElement();
    this.topupCardId.set(id);
    this.topupError.set(null);
    this.topupNotice.set(null);
  }

  onTopupAmountInput(event: Event): void {
    const value = Number.parseInt((event.target as HTMLInputElement).value, 10);
    this.topupAmount.set(Number.isFinite(value) ? value : 0);
  }

  private finishTopup(message: string): void {
    this.closeTopup();
    this.toast.success(message);
  }

  async payTopup(): Promise<void> {
    const stripe = this.stripe();
    const token = this.auth.token();
    const amount = Number(this.topupAmount());
    const savedCardId = this.topupCardId();
    this.topupError.set(null);
    this.topupNotice.set(null);
    if (!stripe || !token) {
      this.topupError.set('Inicia sessão para adicionar dinheiro à carteira.');
      return;
    }
    if (!Number.isInteger(amount) || amount < 500 || amount > 500000) {
      this.topupError.set('Escolhe um valor inteiro entre Kz 500 e Kz 500 000.');
      return;
    }
    if (!savedCardId && !this.topupCardElement()) {
      this.topupError.set('O campo do cartão ainda não está pronto. Tenta novamente.');
      return;
    }
    this.topupBusy.set(true);
    try {
      const intent = await firstValueFrom(this.api.createWalletTopupIntent(
        { amount, ...(savedCardId ? { savedPaymentMethodId: savedCardId } : {}) }, token,
      ));
      if (!intent?.clientSecret) throw new Error('O servidor não devolveu o clientSecret do pagamento.');
      const user = this.auth.user();
      const result = savedCardId
        ? await stripe.confirmCardPayment(intent.clientSecret, { payment_method: savedCardId })
        : await stripe.confirmCardPayment(intent.clientSecret, {
            payment_method: {
              card: this.topupCardElement()!,
              billing_details: {
                name: user?.name || undefined,
                email: user?.email || undefined,
                phone: user?.phone || undefined,
              },
            },
          });
      if (result.error) {
        this.topupError.set(stripeErrorMessage(result.error, 'Não foi possível concluir o pagamento. Tenta novamente com outro cartão.'));
        return;
      }
      const paymentIntentId = result.paymentIntent?.id || intent.paymentIntentId;
      const status = result.paymentIntent?.status;
      if (status === 'succeeded' && paymentIntentId) {
        const confirmed = await firstValueFrom(this.api.confirmWalletTopup(paymentIntentId, token));
        await this.auth.refreshMe();
        await this.loadTransactions();
        if (confirmed?.ok) {
          this.finishTopup(`Carteira carregada com ${formatKz(confirmed.amountKz || amount)}!`);
        } else {
          this.pendingTopupId.set(paymentIntentId);
          this.topupNotice.set('O pagamento foi recebido e está a ser processado. O saldo aparece em breve.');
        }
        return;
      }
      if ((status === 'processing' || status === 'requires_action') && paymentIntentId) {
        this.pendingTopupId.set(paymentIntentId);
        this.topupNotice.set(status === 'requires_action'
          ? 'Completa a autenticação do banco para finalizar o pagamento.'
          : 'Pagamento em processamento. O saldo será creditado automaticamente assim que o banco confirmar.');
        return;
      }
      this.topupError.set(`O pagamento não foi concluído (estado: ${status || 'desconhecido'}). Tenta novamente com outro cartão.`);
    } catch (err) {
      this.topupError.set(this.api.errorMessage(err));
    } finally {
      this.topupBusy.set(false);
    }
  }

  async checkPendingTopup(): Promise<void> {
    const token = this.auth.token();
    const paymentIntentId = this.pendingTopupId();
    if (!token || !paymentIntentId) return;
    this.topupBusy.set(true);
    this.topupError.set(null);
    try {
      const confirmed: WalletTopupConfirmResponse = await firstValueFrom(
        this.api.confirmWalletTopup(paymentIntentId, token),
      );
      await this.auth.refreshMe();
      await this.loadTransactions();
      if (confirmed?.ok) {
        this.finishTopup(`Carteira carregada com ${formatKz(confirmed.amountKz || this.topupAmount())}!`);
      } else {
        this.topupNotice.set('O pagamento ainda está a ser processado pelo banco. Tenta novamente dentro de momentos.');
      }
    } catch (err) {
      this.topupError.set(this.api.errorMessage(err));
    } finally {
      this.topupBusy.set(false);
    }
  }

  async loadAddresses(): Promise<void> {
    try {
      const res = await firstValueFrom(this.api.addresses());
      this.addresses.set(unwrapArray<SavedAddress>(res, 'addresses'));
    } catch (err) {
      this.addrError.set(this.api.errorMessage(err));
    }
  }

  async addAddress(): Promise<void> {
    this.addrBusy.set(true);
    this.addrError.set(null);
    try {
      const res = await firstValueFrom(this.api.addAddress({
        label: this.addrLabel().trim() || 'Casa',
        address: this.addrLine().trim(),
        isDefault: this.addresses().length === 0,
      }));
      this.addresses.set(unwrapArray<SavedAddress>(res, 'addresses'));
      this.toast.success('Morada guardada.');
    } catch (err) {
      this.addrError.set(this.api.errorMessage(err));
    } finally {
      this.addrBusy.set(false);
    }
  }

  async removeAddress(id: string): Promise<void> {
    this.addrError.set(null);
    try {
      const res = await firstValueFrom(this.api.deleteAddress(id));
      this.addresses.set(unwrapArray<SavedAddress>(res, 'addresses'));
      this.toast.show('Morada removida.');
    } catch (err) {
      this.addrError.set(this.api.errorMessage(err));
    }
  }

  useAddress(a: SavedAddress): void {
    this.location.setAddress(a.address);
    this.toast.success(`Entrega definida para: ${a.address}`);
  }

  private async loadStatus(): Promise<void> {
    const token = this.auth.token();
    if (!token) return;
    try {
      const cfg = await firstValueFrom(this.api.paymentConfig());
      if (!cfg?.stripeEnabled) return;
      this.connectStatus.set(await firstValueFrom(this.api.stripeConnectStatus(token)));
    } catch {
      // status endpoint may not be configured yet — non-blocking
    }
  }

  async onboard(): Promise<void> {
    const token = this.auth.token();
    if (!token) {
      this.ui.openAuth();
      return;
    }
    this.connectBusy.set(true);
    this.connectError.set(null);
    try {
      const res = await firstValueFrom(this.api.stripeConnectOnboard(token));
      if (!res?.url) throw new Error('O servidor não devolveu o link de onboarding.');
      window.location.href = res.url;
    } catch (err) {
      const msg = this.api.errorMessage(err);
      this.connectError.set(msg);
      this.toast.error(msg);
    } finally {
      this.connectBusy.set(false);
    }
  }
}
