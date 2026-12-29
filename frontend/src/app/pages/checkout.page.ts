import { Component, computed, effect, inject, signal, viewChild } from '@angular/core';
import { ElementRef } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import type { Stripe, StripeCardElement } from '@stripe/stripe-js';
// "/pure" carrega Stripe.js apenas quando uma chave publicável está configurada.
import { loadStripe } from '@stripe/stripe-js/pure';
import { PaymentConfig, PaymentMethod, PaymentIntentResponse, SavedCard } from '../models';
import { ApiService } from '../services/api.service';
import { AuthService } from '../services/auth.service';
import { CartService } from '../services/cart.service';
import { LocationService } from '../services/location.service';
import { ToastService } from '../services/toast.service';
import { UiService } from '../services/ui.service';
import { cardBrandLabel, cardExpiry, formatKz, stripeErrorMessage, unwrapArray, unwrapObject } from '../utils';

@Component({
  selector: 'app-checkout-page',
  standalone: true,
  imports: [FormsModule, RouterLink],
  template: `
    <main class="page-wrap narrow">
      <a class="back-link" routerLink="/">← Voltar às lojas</a>
      <h1 class="page-title">Finalizar encomenda</h1>

      @if (cart.isEmpty() && !orderCode()) {
        <div class="page-card empty-state compact">
          🛒 O teu carrinho está vazio.<br>
          <a class="primary-btn" routerLink="/" style="display:inline-block;margin-top:14px">Explorar lojas</a>
        </div>
      } @else {
        <div class="page-card">
          <div class="sum-line"><span>Entregar em</span><b>{{ address() }}</b></div>
          <div class="sum-line"><span>Loja</span><b>{{ cart.storeName() }}</b></div>
          <div class="sum-line"><span>Subtotal</span><b>{{ fmt(cart.subtotal()) }}</b></div>
          <div class="sum-line"><span>Entrega</span><b>{{ fmt(cart.deliveryFee()) }}</b></div>
          @if (discount() > 0) {
            <div class="sum-line"><span>Desconto MAMBOS15</span><b class="ok-text">−{{ fmt(discount()) }}</b></div>
          }
          <div class="sum-line total"><span>Total a pagar</span><span>{{ fmt(total()) }}</span></div>

          <label class="field inline-field" style="margin-bottom:8px">
            <span>Morada de entrega</span>
            <input type="text" [value]="address()" (input)="address.set($any($event.target).value)"
              placeholder="Bairro, rua, número..." autocomplete="street-address">
          </label>
          @if (savedAddresses().length) {
            <div class="location-chips" style="margin:0 0 14px">
              @for (a of savedAddresses(); track a.id) {
                <button type="button" [class.active]="address() === a.address" (click)="address.set(a.address)">
                  📍 {{ a.label }}: {{ a.address }}
                </button>
              }
            </div>
          }
          <label class="field inline-field" style="margin-bottom:14px">
            <span>Nome (para o recibo do cartão)</span>
            <input type="text" [value]="name()" (input)="name.set($any($event.target).value)"
              placeholder="{{ auth.user()?.name || 'O teu nome' }}" autocomplete="name">
          </label>
          <label class="field inline-field" style="margin-bottom:14px">
            <span>Telefone / WhatsApp</span>
            <input type="tel" [value]="phone()" (input)="phone.set($any($event.target).value)"
              placeholder="+244 923 000 000" autocomplete="tel">
          </label>
          <label class="field inline-field" style="margin-bottom:16px">
            <span>Notas para o estafeta (opcional)</span>
            <input type="text" [value]="notes()" (input)="notes.set($any($event.target).value)"
              placeholder="Ex.: portão azul, 2º andar">
          </label>

          <div class="field inline-field" style="margin-bottom:8px">
            <span>Método de pagamento</span>
          </div>
          <div class="pay-methods">
            <label class="pay-option" [class.selected]="method() === 'multicaixa'">
              <input type="radio" name="pay" value="multicaixa" [checked]="method() === 'multicaixa'"
                (change)="setMethod('multicaixa')">
              🏧 Multicaixa Express <span class="pay-note">Ao confirmar no telemóvel</span>
            </label>
            <label class="pay-option" [class.selected]="method() === 'stripe'"
              [style.opacity]="stripeAvailable() ? 1 : .55">
              <input type="radio" name="pay" value="stripe" [checked]="method() === 'stripe'"
                [disabled]="!stripeAvailable()" (change)="setMethod('stripe')">
              💳 Cartão (Stripe) <span class="pay-note">{{ stripeAvailable() ? 'Visa / Mastercard' : 'Indisponível' }}</span>
            </label>
            <label class="pay-option" [class.selected]="method() === 'wallet'">
              <input type="radio" name="pay" value="wallet" [checked]="method() === 'wallet'"
                (change)="setMethod('wallet')">
              👛 Carteira Mambos <span class="pay-note">{{ fmt(auth.walletBalance()) }}</span>
            </label>
            <label class="pay-option" [class.selected]="method() === 'cash'">
              <input type="radio" name="pay" value="cash" [checked]="method() === 'cash'"
                (change)="setMethod('cash')">
              💵 Dinheiro na entrega <span class="pay-note">À porta</span>
            </label>
          </div>

          @if (method() === 'stripe') {
            @if (savedCards().length) {
              <div class="field inline-field" style="margin-bottom:8px">
                <span>Cartões guardados na tua conta</span>
              </div>
              <div class="pay-methods" style="margin-top:0">
                @for (c of savedCards(); track c.id) {
                  <label class="pay-option" [class.selected]="selectedCardId() === c.id">
                    <input type="radio" name="saved-card" [value]="c.id"
                      [checked]="selectedCardId() === c.id" (change)="selectSavedCard(c.id)">
                    💳 {{ brandLabel(c.brand) }} •••• {{ c.last4 }}
                    <span class="pay-note">Validade {{ expiry(c) }}</span>
                  </label>
                }
                <label class="pay-option" [class.selected]="usingNewCard()">
                  <input type="radio" name="saved-card" value=""
                    [checked]="usingNewCard()" (change)="selectSavedCard('')">
                  ➕ Pagar com um cartão novo
                </label>
              </div>
            }
            @if (usingNewCard()) {
              <div class="card-fields">
                <div #stripeCardEl class="stripe-element-box"
                  [class.focused]="cardFocused()" aria-label="Dados do cartão (Stripe Elements)"></div>
                @if (cardError()) { <p class="stripe-error">{{ cardError() }}</p> }
                <p class="secure-note">🔒 Os dados do cartão são introduzidos diretamente no iframe seguro do Stripe e nunca passam pelo servidor Mambos.</p>
                @if (!stripeReady()) {
                  <p class="muted inline" style="margin-top:6px">A carregar Stripe Elements...</p>
                }
                @if (auth.isAuthenticated()) {
                  <p class="secure-note" style="margin-top:2px">
                    Para pagar mais rápido da próxima vez, podes
                    <a routerLink="/perfil" style="text-decoration:underline">guardar um cartão na tua conta</a>.
                  </p>
                }
              </div>
            } @else if (selectedCard(); as sc) {
              <div class="card-fields">
                <p class="secure-note" style="font-size:12px">
                  🔒 Vais pagar com o cartão guardado {{ brandLabel(sc.brand) }} •••• {{ sc.last4 }}.
                  O banco pode pedir confirmação (3D Secure) se for necessário.
                </p>
                <p class="secure-note" style="margin-top:4px">
                  Podes gerir os teus cartões em <a routerLink="/perfil" style="text-decoration:underline">A minha conta</a>.
                </p>
              </div>
            }
          }

          @if (method() === 'wallet' && !auth.isAuthenticated()) {
            <div class="backend-banner" style="border-radius:10px;margin-bottom:14px">
              Inicia sessão para usar a Carteira Mambos.
              <button type="button" (click)="ui.openAuth()">Entrar</button>
            </div>
          }

          @if (method() === 'multicaixa' && handoffMessage()) {
            <p class="muted inline" style="margin-bottom:14px;padding:10px;background:#fff9ed;border-radius:10px">
              📲 {{ handoffMessage() }}
            </p>
          }

          <label class="field inline-field" style="margin-bottom:14px">
            <span>Código promocional (opcional)</span>
            <input type="text" [value]="promoCode()" (input)="onPromo($event)" placeholder="MAMBOS15" autocomplete="off">
          </label>
          @if (promoCode().trim()) {
            <p class="muted inline" style="margin:-8px 0 14px" [class.ok-text]="promoValid()">
              {{ promoValid() ? '🎁 Código MAMBOS15 aplicado (15% OFF em Kz 2 000+)' : 'Código inválido ou abaixo de Kz 2 000 (experimenta MAMBOS15)' }}
            </p>
          }

          @if (error()) {
            <p class="error-text" style="margin:0 0 14px">{{ error() }}</p>
          }
          @if (stripeStatus()) {
            <p class="muted inline" style="margin:0 0 14px">🔐 {{ stripeStatus() }}</p>
          }

          <button class="primary-btn" type="button" style="width:100%" [disabled]="busy()"
            (click)="placeOrder()">
            {{ busy() ? 'A processar...' : 'Confirmar encomenda · ' + fmt(total()) }}
          </button>

          @if (orderCode() && busy() === false && !confirmed()) {
            <button class="secondary-btn" type="button" style="width:100%;margin-top:8px" (click)="retryStripePayment()">
              🔄 Tentar pagamento novamente
            </button>
          }
        </div>
      }
    </main>
  `,
})
export class CheckoutPage {
  private readonly api = inject(ApiService);
  readonly auth = inject(AuthService);
  readonly cart = inject(CartService);
  readonly location = inject(LocationService);
  readonly ui = inject(UiService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  private readonly stripeCardEl = viewChild<ElementRef<HTMLDivElement>>('stripeCardEl');

  readonly address = signal(this.location.address());
  readonly name = signal(this.auth.user()?.name || '');
  readonly phone = signal(this.auth.user()?.phone || '');
  readonly savedAddresses = signal<{ id: string; label: string; address: string }[]>([]);
  readonly savedCards = signal<SavedCard[]>([]);
  readonly selectedCardId = signal<string>('');
  readonly notes = signal('');
  readonly promoCode = signal('');
  readonly method = signal<PaymentMethod>('multicaixa');
  readonly paymentConfig = signal<PaymentConfig | null>(null);
  readonly stripe = signal<Stripe | null>(null);
  readonly cardElement = signal<StripeCardElement | null>(null);
  readonly cardFocused = signal(false);
  readonly cardError = signal<string | null>(null);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly stripeStatus = signal<string | null>(null);
  readonly handoffMessage = signal<string | null>(null);
  readonly orderCode = signal<string | null>(null);
  readonly confirmed = signal(false);

  private clientSecret: string | null = null;
  private mountedOn: HTMLElement | null = null;
  private elements: ReturnType<Stripe['elements']> | null = null;
  private loadedForToken: string | null = null;
  private cardChoiceTouched = false;
  readonly fmt = formatKz;
  readonly brandLabel = cardBrandLabel;
  readonly expiry = (card: SavedCard) => cardExpiry(card.expMonth, card.expYear);

  readonly stripeAvailable = computed(() => {
    const cfg = this.paymentConfig();
    return !!cfg?.stripeEnabled && !!cfg?.publishableKey;
  });
  readonly stripeReady = computed(() => !!this.stripe() && !!this.cardElement());
  readonly usingNewCard = computed(() => !this.selectedCardId());
  readonly selectedCard = computed(() =>
    this.savedCards().find((c) => c.id === this.selectedCardId()) || null,
  );
  readonly promoValid = computed(() => this.promoCode().trim().toUpperCase() === 'MAMBOS15' && this.cart.subtotal() >= 2000);
  readonly discount = computed(() =>
    this.promoValid() ? Math.round(this.cart.subtotal() * 0.15) : 0,
  );
  readonly total = computed(() => Math.max(0, this.cart.total() - this.discount()));

  constructor() {
    // Carrega moradas e cartões guardados quando há sessão (inclui login feito no modal).
    effect(() => {
      const token = this.auth.token();
      if (!token) {
        this.loadedForToken = null;
        this.savedCards.set([]);
        this.selectedCardId.set('');
        this.savedAddresses.set([]);
        this.cardChoiceTouched = false;
        return;
      }
      if (this.loadedForToken === token) return;
      this.loadedForToken = token;
      firstValueFrom(this.api.addresses())
        .then((res) => this.savedAddresses.set(unwrapArray(res, 'addresses')))
        .catch(() => {});
      void this.loadSavedCards(token);
    });
    if (!this.cart.isEmpty()) this.loadPaymentConfig();
    effect(() => {
      const needsNewCard = this.method() === 'stripe' && this.usingNewCard();
      const stripe = this.stripe();
      const container = this.stripeCardEl()?.nativeElement;
      if (!needsNewCard || !stripe || !container) {
        this.unmountCardElement();
        return;
      }
      setTimeout(() => {
        if (this.method() === 'stripe' && this.usingNewCard()) this.mountCardElement();
      }, 0);
    });
  }

  private async loadSavedCards(token: string): Promise<void> {
    try {
      const res = await firstValueFrom(this.api.stripeCards(token));
      if (this.auth.token() !== token) return;
      const cards = unwrapArray<SavedCard>(res, 'cards');
      this.savedCards.set(cards);
      if (!this.cardChoiceTouched) {
        this.selectedCardId.set(cards[0]?.id || '');
      } else if (this.selectedCardId() && !cards.some((c) => c.id === this.selectedCardId())) {
        this.selectedCardId.set(cards[0]?.id || '');
        this.clientSecret = null;
      }
    } catch {
      // Sem Stripe configurado ou cartões indisponíveis: o checkout continua com cartão novo.
    }
  }

  selectSavedCard(id: string): void {
    this.cardChoiceTouched = true;
    if (this.selectedCardId() === id) return;
    this.selectedCardId.set(id);
    // O PaymentIntent é criado com/sem Customer conforme o cartão escolhido; força um novo na próxima tentativa.
    this.clientSecret = null;
    this.error.set(null);
    this.stripeStatus.set(null);
  }

  private async loadPaymentConfig(): Promise<Stripe | null> {
    try {
      const cfg = await firstValueFrom(this.api.paymentConfig());
      this.paymentConfig.set(cfg);
      if (!cfg?.stripeEnabled || !cfg?.publishableKey) {
        if (this.method() === 'stripe') this.method.set('cash');
        return null;
      }
      if (this.method() === 'multicaixa') this.method.set('stripe');
      if (!this.stripe()) {
        const stripe = await loadStripe(cfg.publishableKey);
        this.stripe.set(stripe);
        return stripe;
      }
      return this.stripe();
    } catch (err) {
      const msg = this.api.errorMessage(err);
      this.error.set(/Failed to load Stripe|Stripe\.js/i.test(msg)
        ? 'Não foi possível carregar o Stripe.js. Verifica a tua ligação e tenta novamente.'
        : msg);
      return null;
    }
  }

  private unmountCardElement(): void {
    try { this.cardElement()?.destroy(); } catch { /* ignore */ }
    this.cardElement.set(null);
    this.elements = null;
    this.mountedOn = null;
    this.cardFocused.set(false);
    this.cardError.set(null);
  }

  private mountCardElement(): void {
    const stripe = this.stripe();
    const container = this.stripeCardEl()?.nativeElement;
    if (!stripe || !container) return;
    if (this.mountedOn === container && this.cardElement()) return;
    this.unmountCardElement();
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
    card.on('change', (event) => {
      this.cardError.set(event.error ? stripeErrorMessage(event.error, event.error.message) : null);
    });
    card.on('focus', () => this.cardFocused.set(true));
    card.on('blur', () => this.cardFocused.set(false));
    this.mountedOn = container;
    this.cardElement.set(card);
  }

  setMethod(method: PaymentMethod): void {
    if (method === this.method()) return;
    if (method === 'stripe' && !this.stripeAvailable()) {
      this.loadPaymentConfig();
    }
    this.method.set(method);
    this.error.set(null);
    this.stripeStatus.set(null);
    this.handoffMessage.set(null);
    if (!this.confirmed() && this.orderCode()) {
      // A encomenda foi criada com o método anterior; ao trocar de método, criar uma nova.
      this.orderCode.set(null);
      this.clientSecret = null;
    }
  }

  onPromo(event: Event): void {
    this.promoCode.set((event.target as HTMLInputElement).value.toUpperCase());
  }

  async placeOrder(): Promise<void> {
    if (this.cart.isEmpty() && !this.orderCode()) return;
    if (!this.address().trim() || !this.phone().trim()) {
      this.error.set('Preenche a morada e o telefone/WhatsApp para continuar.');
      return;
    }
    if (this.method() === 'wallet' && !this.auth.isAuthenticated()) {
      this.ui.openAuth();
      return;
    }
    if (this.promoCode().trim() && !this.promoValid()) {
      this.error.set('Código promocional inválido (experimenta MAMBOS15 em compras acima de Kz 2 000).');
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    this.stripeStatus.set(null);
    try {
      let code: string | null = this.orderCode();
      if (!code) {
        const res = await firstValueFrom(this.api.createOrder(
          {
            storeId: this.cart.storeId()!,
            items: this.cart.items().map((i) => ({ productId: i.productId, qty: i.qty })),
            address: this.address().trim(),
            phone: this.phone().trim(),
            notes: this.notes().trim() || undefined,
            paymentMethod: this.method(),
            promoCode: this.promoValid() ? 'MAMBOS15' : undefined,
          },
          this.auth.token(),
        ));
        const order = unwrapObject<{ code?: string; handoff?: string; message?: string }>(res, 'order');
        code = order?.code || null;
        if (!code) throw new Error('O servidor não devolveu o código da encomenda.');
        // Permite ao convidado consultar a encomenda na página de confirmação sem iniciar sessão.
        localStorage.setItem('mambos_last_phone', this.phone().trim());
        this.orderCode.set(code);
        if (order?.handoff || order?.message) this.handoffMessage.set(order.handoff || order.message || null);
      }

      if (this.method() === 'stripe') {
        await this.confirmStripe(code);
      }

      this.confirmed.set(true);
      this.cart.clear();
      if (this.method() === 'wallet') await this.auth.refreshMe().catch(() => {});
      this.toast.success('🎉 Encomenda confirmada!');
      await this.router.navigate(['/encomenda', code]);
    } catch (err) {
      this.error.set(this.api.errorMessage(err));
      this.toast.error(this.api.errorMessage(err));
    } finally {
      this.busy.set(false);
    }
  }

  private async confirmStripe(orderCode: string): Promise<void> {
    let stripe = this.stripe();
    if (!stripe || !this.stripeAvailable()) {
      stripe = await this.loadPaymentConfig();
    }
    if (!stripe) throw new Error('Stripe não está configurado neste servidor.');
    const savedCardId = this.selectedCardId() || null;
    if (!this.clientSecret) {
      const intent: PaymentIntentResponse = await firstValueFrom(
        this.api.createStripeIntent(orderCode, {
          ...(savedCardId ? { savedPaymentMethodId: savedCardId } : {}),
          token: this.auth.token(),
        }),
      );
      if (!intent?.clientSecret) throw new Error('Não foi possível iniciar o pagamento com cartão.');
      this.clientSecret = intent.clientSecret;
    }

    if (savedCardId) {
      this.stripeStatus.set('A confirmar o pagamento com o cartão guardado...');
      const result = await stripe.confirmCardPayment(this.clientSecret, { payment_method: savedCardId });
      this.finishStripeConfirmation(result);
      return;
    }

    if (!this.cardElement()) {
      this.mountCardElement();
    }
    const card = this.cardElement();
    if (!card) throw new Error('O campo de cartão seguro ainda não está pronto. Tenta novamente.');

    this.stripeStatus.set('A confirmar o pagamento com o Stripe...');
    const result = await stripe.confirmCardPayment(this.clientSecret, {
      payment_method: {
        card,
        billing_details: {
          name: this.name().trim() || this.auth.user()?.name || undefined,
          email: this.auth.user()?.email || undefined,
          phone: this.phone().trim(),
        },
      },
    });
    this.finishStripeConfirmation(result);
  }

  private finishStripeConfirmation(result: Awaited<ReturnType<Stripe['confirmCardPayment']>>): void {
    if (result.error) {
      this.stripeStatus.set(null);
      throw new Error(stripeErrorMessage(result.error, 'O pagamento com cartão falhou. Tenta novamente.'));
    }
    const status = result.paymentIntent?.status;
    if (status === 'requires_action') {
      this.stripeStatus.set('Completa a autenticação do teu banco para finalizar o pagamento.');
      throw new Error('É necessária autenticação adicional do banco (3D Secure).');
    }
    if (status !== 'succeeded') {
      this.stripeStatus.set(null);
      throw new Error(`Estado do pagamento: ${status || 'desconhecido'}. Tenta novamente.`);
    }
    this.stripeStatus.set(null);
  }

  async retryStripePayment(): Promise<void> {
    const code = this.orderCode();
    if (!code) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.confirmStripe(code);
      this.confirmed.set(true);
      this.cart.clear();
      this.toast.success('🎉 Pagamento confirmado!');
      await this.router.navigate(['/encomenda', code]);
    } catch (err) {
      this.error.set(this.api.errorMessage(err));
    } finally {
      this.busy.set(false);
    }
  }
}
