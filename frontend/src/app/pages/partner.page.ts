import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink, ActivatedRoute } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ApiService } from '../services/api.service';
import { AuthService } from '../services/auth.service';
import { ToastService } from '../services/toast.service';
import { UiService } from '../services/ui.service';
import { formatKz, paymentLabel, statusLabel, unwrapArray } from '../utils';

const FLOW = ['pending', 'confirmed', 'preparing', 'out_for_delivery', 'delivered'];

const STATUS_OPTIONS = [
  { value: 'todos', label: 'Todos' },
  { value: 'pending', label: 'Pendente' },
  { value: 'confirmed', label: 'Confirmada' },
  { value: 'preparing', label: 'Em preparação' },
  { value: 'out_for_delivery', label: 'A caminho' },
  { value: 'delivered', label: 'Entregue' },
  { value: 'cancelled', label: 'Cancelada' },
  { value: 'refunded', label: 'Reembolsada' },
];

const SELECT_STYLE = 'border:1px solid var(--line);border-radius:10px;padding:8px 10px;background:#fff';

@Component({
  selector: 'app-partner-page',
  standalone: true,
  imports: [RouterLink, DatePipe],
  template: `
    <main class="page-wrap">
      <a class="back-link" routerLink="/">← Voltar às lojas</a>

      @if (!isPartner()) {
        <div class="page-card empty-state compact">
          <div style="font-size:42px">🔒</div>
          <h1 class="page-title" style="margin:8px 0 6px">Apenas parceiros</h1>
          <p class="muted inline">
            Esta área é reservada a lojas parceiras. Inicia sessão com a conta da tua loja para gerir encomendas e catálogo.
          </p>
          <div style="margin-top:16px;display:flex;gap:10px;justify-content:center;flex-wrap:wrap">
            <button class="primary-btn" type="button" (click)="ui.openAuth()">Entrar / Registar</button>
            <a class="secondary-btn" routerLink="/perfil" style="display:inline-block">Ir para o perfil</a>
          </div>
        </div>
      } @else {
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:14px;flex-wrap:wrap">
          <div>
            <h1 class="page-title" style="margin-bottom:2px">Área do Parceiro</h1>
            <p class="section-sub">🏪 {{ storeName() }} @if (storeId()) { · {{ storeId() }} }</p>
          </div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
            @if (connect(); as cs) {
              <span class="status-badge" [class.pending]="!connectOk(cs)">{{ connectText(cs) }}</span>
            }
            <button class="primary-btn" type="button" [disabled]="connectBusy()" (click)="onboard()">
              {{ connectBusy() ? 'A preparar...' : 'Ligar / Gerir Stripe Connect' }}
            </button>
            <button class="secondary-btn" type="button" [disabled]="loading()" (click)="load()">⟳ Atualizar</button>
          </div>
        </div>

        @if (error()) {
          <div class="backend-banner" style="border:1px solid #ffccc7;border-radius:12px;margin:16px 0;text-align:left">
            ⚠️ {{ error() }}
            <button type="button" (click)="load()">Tentar novamente</button>
          </div>
        }

        @if (loading()) {
          <div class="loading-state"><div class="spinner"></div><span>A carregar dados da loja...</span></div>
        } @else {
          <div class="info-grid" style="margin-top:18px">
            <div class="info-box"><small>Encomendas</small><b>{{ overview()?.totalOrders ?? 0 }}</b></div>
            <div class="info-box"><small>Receita</small><b>{{ fmt(overview()?.revenueKz) }}</b></div>
            <div class="info-box"><small>Activas</small><b>{{ overview()?.activeOrders ?? 0 }}</b></div>
            <div class="info-box"><small>Entregues</small><b>{{ overview()?.deliveredOrders ?? 0 }}</b></div>
          </div>

          <!-- Encomendas da loja -->
          <section class="page-card" style="margin-top:18px">
            <div class="section-head" style="margin-bottom:10px;align-items:center">
              <div>
                <h2 style="margin:0;font-size:20px">Encomendas da loja</h2>
                <span class="section-sub">Confirma, prepara e entrega os pedidos dos clientes</span>
              </div>
              <label style="display:flex;align-items:center;gap:8px;font-size:13px">
                Estado
                <select [value]="statusFilter()" (change)="onFilter($event)" [style]="selectStyle">
                  @for (s of statusOptions; track s.value) {
                    <option [value]="s.value">{{ s.label }}</option>
                  }
                </select>
              </label>
            </div>

            @for (o of orders(); track o.code) {
              <div style="border:1px solid var(--line);border-radius:14px;padding:14px;margin-top:10px">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
                  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                    <b>{{ o.code }}</b>
                    <span class="status-badge" [class.pending]="isPending(o.status)" [class.failed]="isBad(o.status)">
                      {{ statusText(o.status) }}
                    </span>
                  </div>
                  <b>{{ fmt(o.total) }}</b>
                </div>
                <div class="section-sub" style="margin-top:6px">
                  {{ o.createdAt ? (o.createdAt | date: 'dd/MM/yyyy HH:mm') : '—' }}
                  · {{ paymentLabel(o.paymentMethod) }}
                  @if (o.paymentStatus) { · {{ statusLabel(o.paymentStatus) }} }
                </div>
                @if (o.address || o.phone) {
                  <div class="section-sub" style="margin-top:4px">
                    📍 {{ o.address || '—' }} @if (o.phone) { · ☎️ {{ o.phone }} }
                  </div>
                }
                <div style="margin-top:8px">
                  @for (it of o.items || []; track $index) {
                    <div class="order-item">
                      <span>{{ it.emoji || '🍽️' }} {{ it.name || it.productId || 'Item' }} × {{ it.qty }}</span>
                      <span>{{ fmt(it.lineTotal ?? ((it.unitPrice ?? it.price ?? 0) * it.qty)) }}</span>
                    </div>
                  } @empty {
                    <div class="section-sub">Sem itens registados</div>
                  }
                </div>
                <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:10px">
                  @if (nextStatus(o.status); as next) {
                    <button class="primary-btn" type="button" [disabled]="busy()" (click)="advance(o, next)">
                      Avançar estado → {{ statusText(next) }}
                    </button>
                  }
                  <select [value]="orderDraft(o.code, o.status)" (change)="setOrderDraft(o.code, $event)" [style]="selectStyle" aria-label="Estado da encomenda">
                    @for (s of orderStatusOptions; track s.value) {
                      <option [value]="s.value">{{ s.label }}</option>
                    }
                  </select>
                  <button class="secondary-btn" type="button" [disabled]="busy()" (click)="saveOrderStatus(o.code)">Guardar estado</button>
                  @if (!isRefunded(o)) {
                    <button class="secondary-btn" type="button" [disabled]="busy()" (click)="refund(o)">Reembolsar</button>
                  }
                </div>
              </div>
            } @empty {
              <div class="empty-state compact">📦 Sem encomendas para este filtro.</div>
            }
          </section>

          <!-- Catálogo da loja -->
          <section class="page-card" style="margin-top:18px">
            <h2 style="margin:0;font-size:20px">Catálogo da loja</h2>
            <p class="section-sub">Actualiza disponibilidade e preços, ou adiciona novos produtos</p>

            @for (p of products(); track p.id) {
              <div class="order-item" style="align-items:center;flex-wrap:wrap">
                <div style="display:flex;align-items:center;gap:10px;flex:1;min-width:180px">
                  <span style="font-size:26px">{{ p.emoji || '🍽️' }}</span>
                  <div>
                    <b>{{ p.name }}</b>
                    <span class="status-badge" [class.pending]="!p.available" style="margin-left:8px">
                      {{ p.available ? 'Disponível' : 'Esgotado' }}
                    </span>
                    @if (p.desc) { <div class="section-sub">{{ p.desc }}</div> }
                  </div>
                </div>
                <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
                  <input
                    type="number" min="1"
                    [value]="priceDraft(p)"
                    (input)="setPriceDraft(p.id, $event)"
                    aria-label="Preço em Kz"
                    [style]="selectStyle + ';width:110px'"
                  />
                  <button class="secondary-btn" type="button" [disabled]="busy()" (click)="savePrice(p)">Guardar preço</button>
                  <button class="secondary-btn" type="button" [disabled]="busy()" (click)="toggleProduct(p)">
                    {{ p.available ? 'Ocultar' : 'Disponibilizar' }}
                  </button>
                  <button class="secondary-btn" type="button" [disabled]="busy()" (click)="deleteProduct(p)">Eliminar</button>
                </div>
              </div>
            } @empty {
              <div class="empty-state compact">🍽️ Ainda não há produtos nesta loja.</div>
            }

            <form (submit)="addProduct($event)" style="margin-top:16px;border-top:1px solid var(--line);padding-top:16px">
              <h3 style="margin:0 0 10px;font-size:16px">Adicionar produto</h3>
              <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px">
                <label class="field inline-field"><span>Nome</span>
                  <input [value]="newProduct.name" (input)="newProduct.name = val($event)" required />
                </label>
                <label class="field inline-field"><span>Descrição</span>
                  <input [value]="newProduct.desc" (input)="newProduct.desc = val($event)" />
                </label>
                <label class="field inline-field"><span>Preço (Kz)</span>
                  <input type="number" min="1" [value]="newProduct.price" (input)="newProduct.price = val($event)" required />
                </label>
                <label class="field inline-field"><span>Emoji</span>
                  <input [value]="newProduct.emoji" (input)="newProduct.emoji = val($event)" maxlength="8" />
                </label>
              </div>
              <button class="primary-btn" type="submit" [disabled]="busy()" style="margin-top:12px">Adicionar produto</button>
            </form>
          </section>

          <!-- Dados da loja -->
          <section class="page-card" style="margin-top:18px">
            <h2 style="margin:0;font-size:20px">Dados da loja</h2>
            <p class="section-sub">Tempo estimado, taxa de entrega, etiqueta e morada</p>
            <form (submit)="saveStore($event)">
              <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px">
                <label class="field inline-field"><span>ETA</span>
                  <input [value]="storeForm.eta" (input)="storeForm.eta = val($event)" placeholder="20–30 min" />
                </label>
                <label class="field inline-field"><span>Taxa de entrega (Kz)</span>
                  <input type="number" min="0" [value]="storeForm.fee" (input)="storeForm.fee = val($event)" />
                </label>
                <label class="field inline-field"><span>Etiqueta</span>
                  <input [value]="storeForm.tag" (input)="storeForm.tag = val($event)" placeholder="Popular" />
                </label>
                <label class="field inline-field"><span>Morada</span>
                  <input [value]="storeForm.address" (input)="storeForm.address = val($event)" placeholder="Maianga, Luanda" />
                </label>
              </div>
              <button class="primary-btn" type="submit" [disabled]="busy() || !storeId()" style="margin-top:12px">Guardar dados da loja</button>
            </form>
          </section>

          <!-- Pagamentos -->
          <section class="page-card" style="margin-top:18px">
            <h2 style="margin:0;font-size:20px">Pagamentos</h2>
            <p class="section-sub">Movimentos registados para a tua loja</p>
            @for (p of payments(); track p.id) {
              <div class="sum-line" style="padding:8px 0;border-bottom:1px solid var(--line);margin:0;align-items:center">
                <span>
                  <b>{{ p.orderCode || '—' }}</b> · {{ paymentLabel(p.method) }}
                  <span class="status-badge" [class.pending]="isPending(p.status)" [class.failed]="isBad(p.status)" style="margin-left:6px">
                    {{ statusText(p.status) }}
                  </span>
                  <br />
                  <small class="section-sub">{{ p.createdAt ? (p.createdAt | date: 'dd/MM/yyyy HH:mm') : '' }}</small>
                </span>
                <b>{{ fmt(p.amount) }}</b>
              </div>
            } @empty {
              <div class="empty-state compact">💳 Sem pagamentos registados.</div>
            }
          </section>
        }
      }
    </main>
  `,
})
export class PartnerPage {
  private readonly api = inject(ApiService);
  readonly auth = inject(AuthService);
  readonly ui = inject(UiService);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);

  readonly statusOptions = STATUS_OPTIONS;
  readonly orderStatusOptions = STATUS_OPTIONS.filter((s) => s.value !== 'todos');
  readonly selectStyle = SELECT_STYLE;
  readonly fmt = formatKz;
  readonly statusLabel = statusLabel;
  readonly paymentLabel = paymentLabel;

  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly connectBusy = signal(false);
  readonly error = signal<string | null>(null);
  readonly statusFilter = signal('todos');
  readonly overview = signal<any>(null);
  readonly orders = signal<any[]>([]);
  readonly products = signal<any[]>([]);
  readonly stores = signal<any[]>([]);
  readonly payments = signal<any[]>([]);
  readonly connect = signal<any>(null);

  readonly orderDrafts = signal<Record<string, string>>({});
  readonly priceDrafts = signal<Record<string, string>>({});

  newProduct = { name: '', desc: '', price: '', emoji: '🍽️' };
  storeForm = { eta: '', fee: '', tag: '', address: '' };

  readonly storeId = computed(() =>
    this.userStoreId() || this.overview()?.storeId || this.stores()[0]?.id || '',
  );
  readonly storeName = computed(() =>
    this.stores()[0]?.name || this.overview()?.storeName || this.userStoreId() || 'A tua loja',
  );

  constructor() {
    if (this.isPartner()) {
      this.load();
      this.loadConnect();
      const connect = this.route.snapshot.queryParamMap.get('connect');
      if (connect === 'complete') {
        this.toast.success('Onboarding Stripe Connect concluído. A actualizar o estado da conta…');
        this.loadConnect();
      } else if (connect === 'refresh') {
        this.toast.show('Onboarding Stripe Connect incompleto. Retoma o processo para terminar.', 'info', 4800);
      }
    }
  }

  isPartner(): boolean {
    const role = (this.auth.user() as any)?.role;
    return role === 'partner' || role === 'admin';
  }

  userStoreId(): string {
    return String((this.auth.user() as any)?.storeId || '');
  }

  private fail(err: unknown): void {
    const msg = this.api.errorMessage(err);
    this.error.set(msg);
    this.toast.error(msg);
  }

  private async run(action: () => Promise<unknown>, success?: string): Promise<boolean> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await action();
      if (success) this.toast.success(success);
      await this.load();
      return true;
    } catch (err) {
      this.fail(err);
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  private syncForms(): void {
    const store = this.stores()[0];
    if (store) {
      this.storeForm = {
        eta: String(store.eta ?? ''),
        fee: String(store.fee ?? ''),
        tag: String(store.tag ?? ''),
        address: String(store.address ?? ''),
      };
    }
    const priceDrafts: Record<string, string> = {};
    for (const p of this.products()) priceDrafts[p.id] = String(p.price ?? '');
    this.priceDrafts.set(priceDrafts);
  }

  async load(): Promise<void> {
    if (!this.isPartner()) return;
    this.loading.set(true);
    this.error.set(null);
    try {
      const [overview, orders, products, stores, payments] = await Promise.all([
        firstValueFrom(this.api.adminOverview()),
        firstValueFrom(
          this.api.adminOrders(this.statusFilter() === 'todos' ? undefined : this.statusFilter()),
        ),
        firstValueFrom(this.api.adminProducts()),
        firstValueFrom(this.api.adminStores()),
        firstValueFrom(this.api.adminPayments()),
      ]);
      this.overview.set(overview || {});
      this.orders.set(unwrapArray<any>(orders, 'orders'));
      this.products.set(unwrapArray<any>(products, 'products'));
      this.stores.set(unwrapArray<any>(stores, 'stores'));
      this.payments.set(unwrapArray<any>(payments, 'payments'));
      this.syncForms();
    } catch (err) {
      this.fail(err);
    } finally {
      this.loading.set(false);
    }
  }

  private async loadConnect(): Promise<void> {
    // Stripe Connect pode não estar configurado — não bloqueia o resto do painel.
    try {
      const cfg = await firstValueFrom(this.api.paymentConfig());
      if (!cfg?.stripeEnabled) {
        this.connect.set(null);
        return;
      }
      this.connect.set(await firstValueFrom(this.api.stripeConnectStatus()));
    } catch {
      this.connect.set(null);
    }
  }

  connectOk(cs: any): boolean {
    const status = String(cs?.status || '').toLowerCase();
    return status === 'active' || Boolean(cs?.connected || cs?.onboarded || cs?.chargesEnabled);
  }

  connectText(cs: any): string {
    const status = String(cs?.status || '').toLowerCase();
    if (this.connectOk(cs)) return 'Stripe ligado ✅';
    if (status === 'pending') return 'Onboarding pendente';
    if (status === 'not_connected') return 'Stripe não ligado';
    return 'Estado Connect desconhecido';
  }

  async onboard(): Promise<void> {
    this.connectBusy.set(true);
    this.error.set(null);
    try {
      const res = await firstValueFrom(this.api.stripeConnectOnboard());
      if (!res?.url) throw new Error('O servidor não devolveu o link de onboarding.');
      window.location.href = res.url;
    } catch (err) {
      this.fail(err);
    } finally {
      this.connectBusy.set(false);
    }
  }

  statusText(status?: string): string {
    return String(status || '').toLowerCase() === 'out_for_delivery'
      ? 'A caminho'
      : statusLabel(status);
  }

  isPending(status?: string): boolean {
    return /pending|aguard|created/.test(String(status || '').toLowerCase());
  }

  isBad(status?: string): boolean {
    return /fail|cancel|reject|refund/.test(String(status || '').toLowerCase());
  }

  isRefunded(o: any): boolean {
    return /refund/.test(String(o?.status || o?.paymentStatus || '').toLowerCase());
  }

  nextStatus(status?: string): string | null {
    const i = FLOW.indexOf(String(status || '').toLowerCase());
    return i >= 0 && i < FLOW.length - 1 ? FLOW[i + 1] : null;
  }

  val(ev: Event): string {
    return (ev.target as HTMLInputElement).value;
  }

  onFilter(ev: Event): void {
    this.statusFilter.set(this.val(ev) || 'todos');
    this.load();
  }

  orderDraft(code: string, fallback?: string): string {
    return this.orderDrafts()[code] || String(fallback || 'pending');
  }

  setOrderDraft(code: string, ev: Event): void {
    const value = this.val(ev);
    this.orderDrafts.update((d) => ({ ...d, [code]: value }));
  }

  advance(o: any, next: string): void {
    this.setOrderStatus(o.code, next);
  }

  saveOrderStatus(code: string): void {
    this.setOrderStatus(code, this.orderDraft(code));
  }

  private setOrderStatus(code: string, status: string): void {
    this.run(
      () => firstValueFrom(this.api.updateOrderStatus(code, status)),
      `Encomenda ${code} actualizada para ${this.statusText(status)}.`,
    );
  }

  refund(o: any): void {
    if (!confirm(`Reembolsar a encomenda ${o.code}? Esta ação não pode ser anulada.`)) return;
    this.run(
      () => firstValueFrom(this.api.refundOrder(o.code)),
      `Encomenda ${o.code} reembolsada.`,
    );
  }

  priceDraft(p: any): string {
    return this.priceDrafts()[p.id] ?? String(p.price ?? '');
  }

  setPriceDraft(id: string, ev: Event): void {
    const value = this.val(ev);
    this.priceDrafts.update((d) => ({ ...d, [id]: value }));
  }

  savePrice(p: any): void {
    const price = Number(this.priceDraft(p));
    if (!Number.isFinite(price) || price < 1) {
      this.toast.error('Indica um preço válido em Kz.');
      return;
    }
    this.run(
      () => firstValueFrom(this.api.adminUpdateProduct(p.id, { price: Math.round(price) })),
      'Preço guardado.',
    );
  }

  toggleProduct(p: any): void {
    this.run(
      () => firstValueFrom(this.api.adminUpdateProduct(p.id, { available: !p.available })),
      p.available ? 'Produto ocultado.' : 'Produto disponibilizado.',
    );
  }

  deleteProduct(p: any): void {
    if (!confirm(`Eliminar o produto "${p.name}" do catálogo?`)) return;
    this.run(
      () => firstValueFrom(this.api.adminDeleteProduct(p.id)),
      'Produto eliminado.',
    );
  }

  async addProduct(ev: Event): Promise<void> {
    ev.preventDefault();
    const name = this.newProduct.name.trim();
    const price = Number(this.newProduct.price);
    if (!name || !Number.isFinite(price) || price < 1) {
      this.toast.error('Indica o nome e um preço válido em Kz.');
      return;
    }
    const body: Record<string, unknown> = {
      name,
      desc: this.newProduct.desc.trim(),
      price: Math.round(price),
      emoji: this.newProduct.emoji.trim() || '🍽️',
    };
    if (this.userStoreId()) body['storeId'] = this.userStoreId();
    const ok = await this.run(
      () => firstValueFrom(this.api.adminCreateProduct(body)),
      'Produto adicionado.',
    );
    if (ok) this.newProduct = { name: '', desc: '', price: '', emoji: '🍽️' };
  }

  async saveStore(ev: Event): Promise<void> {
    ev.preventDefault();
    const id = this.storeId();
    if (!id) {
      this.toast.error('Não foi possível identificar a tua loja.');
      return;
    }
    const fee = Number(this.storeForm.fee);
    await this.run(
      () => firstValueFrom(this.api.adminUpdateStore(id, {
        eta: this.storeForm.eta.trim(),
        fee: Number.isFinite(fee) ? Math.round(fee) : 0,
        tag: this.storeForm.tag.trim(),
        address: this.storeForm.address.trim(),
      })),
      'Dados da loja guardados.',
    );
  }
}
