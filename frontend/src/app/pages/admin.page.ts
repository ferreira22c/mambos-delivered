import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ApiService } from '../services/api.service';
import { AuthService } from '../services/auth.service';
import { ToastService } from '../services/toast.service';
import { UiService } from '../services/ui.service';
import { formatKz, paymentLabel, statusLabel, unwrapArray } from '../utils';

const CATEGORIES = ['restaurantes', 'supermercados', 'farmacia', 'bebidas', 'eletronicos', 'roupas'];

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

const ROLES = [
  { value: 'customer', label: 'Cliente' },
  { value: 'partner', label: 'Parceiro' },
  { value: 'admin', label: 'Administrador' },
];

const SELECT_STYLE = 'border:1px solid var(--line);border-radius:10px;padding:8px 10px;background:#fff';
const INPUT_STYLE = 'border:1px solid var(--line);border-radius:10px;padding:9px 11px;background:#fff;width:100%';
const TH_STYLE = 'text-align:left;font-size:11px;text-transform:uppercase;letter-spacing:.5px;color:var(--muted);padding:8px 10px;border-bottom:1px solid var(--line)';
const TD_STYLE = 'padding:9px 10px;border-bottom:1px solid var(--line);font-size:13px;vertical-align:middle';

@Component({
  selector: 'app-admin-page',
  standalone: true,
  imports: [RouterLink, DatePipe],
  template: `
    <main class="page-wrap">
      <a class="back-link" routerLink="/">← Voltar às lojas</a>

      @if (auth.user()?.role !== 'admin') {
        <div class="page-card empty-state compact">
          <div style="font-size:42px">🔒</div>
          <h1 class="page-title" style="margin:8px 0 6px">Acesso restrito</h1>
          <p class="muted inline">Apenas administradores podem aceder ao painel de gestão do Mambos.</p>
          <div style="margin-top:16px;display:flex;gap:10px;justify-content:center;flex-wrap:wrap">
            <button class="primary-btn" type="button" (click)="ui.openAuth()">Entrar / Registar</button>
            <a class="secondary-btn" routerLink="/" style="display:inline-block">Voltar à página inicial</a>
          </div>
        </div>
      } @else {
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:14px;flex-wrap:wrap">
          <div>
            <h1 class="page-title" style="margin-bottom:2px">Painel Administrativo</h1>
            <p class="section-sub">⚙️ Gestão de encomendas, lojas, catálogo, utilizadores e pagamentos</p>
          </div>
          <button class="secondary-btn" type="button" [disabled]="loading()" (click)="load()">⟳ Atualizar</button>
        </div>

        @if (error()) {
          <div class="backend-banner" style="border:1px solid #ffccc7;border-radius:12px;margin:16px 0;text-align:left">
            ⚠️ {{ error() }}
            <button type="button" (click)="load()">Tentar novamente</button>
          </div>
        }

        @if (loading()) {
          <div class="loading-state"><div class="spinner"></div><span>A carregar painel...</span></div>
        } @else {
          <div class="info-grid" style="margin-top:18px">
            <div class="info-box"><small>Encomendas</small><b>{{ overview()?.totalOrders ?? 0 }}</b></div>
            <div class="info-box"><small>Receita</small><b>{{ fmt(overview()?.revenueKz) }}</b></div>
            <div class="info-box"><small>Activas</small><b>{{ overview()?.activeOrders ?? 0 }}</b></div>
            <div class="info-box"><small>Entregues</small><b>{{ overview()?.deliveredOrders ?? 0 }}</b></div>
            <div class="info-box"><small>Lojas</small><b>{{ overview()?.stores ?? stores().length }}</b></div>
            <div class="info-box"><small>Produtos</small><b>{{ overview()?.products ?? products().length }}</b></div>
            <div class="info-box"><small>Utilizadores</small><b>{{ overview()?.users ?? users().length }}</b></div>
          </div>

          <div class="tabs" style="margin:20px 0 16px">
            <button type="button" [class.active]="tab() === 'orders'" (click)="tab.set('orders')">Encomendas</button>
            <button type="button" [class.active]="tab() === 'catalog'" (click)="tab.set('catalog')">Lojas &amp; Produtos</button>
            <button type="button" [class.active]="tab() === 'users'" (click)="tab.set('users')">Utilizadores &amp; Carteiras</button>
            <button type="button" [class.active]="tab() === 'payments'" (click)="tab.set('payments')">Pagamentos &amp; Webhooks</button>
          </div>

          @if (tab() === 'orders') {
            <section class="page-card">
              <div class="section-head" style="margin-bottom:10px;align-items:center">
                <div>
                  <h2 style="margin:0;font-size:20px">Encomendas</h2>
                  <span class="section-sub">Actualiza estados ou processa reembolsos</span>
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
                    · Loja: <b>{{ o.storeId || '—' }}</b>
                    @if (o.paymentStatus) { · {{ statusLabel(o.paymentStatus) }} }
                  </div>
                  <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:10px">
                    <select [value]="orderDraft(o.code, o.status)" (change)="setOrderDraft(o.code, $event)" [style]="selectStyle" aria-label="Estado da encomenda">
                      @for (s of orderStatusOptions; track s.value) {
                        <option [value]="s.value">{{ s.label }}</option>
                      }
                    </select>
                    <button class="primary-btn" type="button" [disabled]="busy()" (click)="saveOrderStatus(o.code)">Guardar estado</button>
                    @if (!isRefunded(o)) {
                      <button class="secondary-btn" type="button" [disabled]="busy()" (click)="refund(o)">Reembolsar</button>
                    }
                  </div>
                </div>
              } @empty {
                <div class="empty-state compact">📦 Sem encomendas para este filtro.</div>
              }
            </section>
          }

          @if (tab() === 'catalog') {
            <section class="page-card">
              <h2 style="margin:0;font-size:20px">Lojas</h2>
              <p class="section-sub">Cria lojas, ajusta taxa e ETA, ou remove lojas</p>

              @for (s of stores(); track s.id) {
                <div class="order-item" style="align-items:center;flex-wrap:wrap">
                  <div style="flex:1;min-width:180px">
                    <b>{{ s.emoji || '🏪' }} {{ s.name }}</b>
                    <div class="section-sub">{{ s.id }} · {{ s.category }} @if (s.tag) { · {{ s.tag }} }</div>
                  </div>
                  <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
                    <input type="number" min="0" [value]="storeFeeDraft(s)" (input)="setStoreFeeDraft(s.id, $event)" aria-label="Taxa em Kz" [style]="selectStyle + ';width:100px'" />
                    <input [value]="storeEtaDraft(s)" (input)="setStoreEtaDraft(s.id, $event)" aria-label="ETA" [style]="selectStyle + ';width:120px'" />
                    <button class="secondary-btn" type="button" [disabled]="busy()" (click)="saveStore(s)">Guardar loja</button>
                    <button class="secondary-btn" type="button" [disabled]="busy()" (click)="deleteStore(s)">Eliminar</button>
                  </div>
                </div>
              } @empty {
                <div class="empty-state compact">🏪 Ainda não existem lojas.</div>
              }

              <form (submit)="createStore($event)" style="margin-top:16px;border-top:1px solid var(--line);padding-top:16px">
                <h3 style="margin:0 0 10px;font-size:16px">Nova loja</h3>
                <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px">
                  <label class="field inline-field"><span>Nome</span>
                    <input [value]="newStore.name" (input)="newStore.name = val($event)" required />
                  </label>
                  <label class="field inline-field"><span>Categoria</span>
                    <select [value]="newStore.category" (change)="newStore.category = val($event)">
                      @for (c of categories; track c) { <option [value]="c">{{ c }}</option> }
                    </select>
                  </label>
                  <label class="field inline-field"><span>Taxa (Kz)</span>
                    <input type="number" min="0" [value]="newStore.fee" (input)="newStore.fee = val($event)" />
                  </label>
                  <label class="field inline-field"><span>ETA</span>
                    <input [value]="newStore.eta" (input)="newStore.eta = val($event)" placeholder="20–30 min" />
                  </label>
                  <label class="field inline-field"><span>Etiqueta</span>
                    <input [value]="newStore.tag" (input)="newStore.tag = val($event)" />
                  </label>
                  <label class="field inline-field"><span>Emoji</span>
                    <input [value]="newStore.emoji" (input)="newStore.emoji = val($event)" maxlength="8" />
                  </label>
                </div>
                <button class="primary-btn" type="submit" [disabled]="busy()" style="margin-top:12px">Criar loja</button>
              </form>
            </section>

            <section class="page-card" style="margin-top:18px">
              <h2 style="margin:0;font-size:20px">Produtos</h2>
              <p class="section-sub">Disponibilidade, preços e novos itens por loja</p>

              @for (p of products(); track p.id) {
                <div class="order-item" style="align-items:center;flex-wrap:wrap">
                  <div style="flex:1;min-width:180px">
                    <b>{{ p.emoji || '🍽️' }} {{ p.name }}</b>
                    <span class="status-badge" [class.pending]="!p.available" style="margin-left:8px">
                      {{ p.available ? 'Disponível' : 'Esgotado' }}
                    </span>
                    <div class="section-sub">{{ p.storeId }} @if (p.desc) { · {{ p.desc }} }</div>
                  </div>
                  <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
                    <input type="number" min="1" [value]="priceDraft(p)" (input)="setPriceDraft(p.id, $event)" aria-label="Preço em Kz" [style]="selectStyle + ';width:110px'" />
                    <button class="secondary-btn" type="button" [disabled]="busy()" (click)="savePrice(p)">Guardar preço</button>
                    <button class="secondary-btn" type="button" [disabled]="busy()" (click)="toggleProduct(p)">
                      {{ p.available ? 'Ocultar' : 'Disponibilizar' }}
                    </button>
                    <button class="secondary-btn" type="button" [disabled]="busy()" (click)="deleteProduct(p)">Eliminar</button>
                  </div>
                </div>
              } @empty {
                <div class="empty-state compact">🍽️ Sem produtos registados.</div>
              }

              <form (submit)="createProduct($event)" style="margin-top:16px;border-top:1px solid var(--line);padding-top:16px">
                <h3 style="margin:0 0 10px;font-size:16px">Novo produto</h3>
                <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px">
                  <label class="field inline-field"><span>Loja</span>
                    <select [value]="newProduct.storeId" (change)="newProduct.storeId = val($event)" required>
                      <option value="">Selecionar loja</option>
                      @for (s of stores(); track s.id) { <option [value]="s.id">{{ s.name }}</option> }
                    </select>
                  </label>
                  <label class="field inline-field"><span>Nome</span>
                    <input [value]="newProduct.name" (input)="newProduct.name = val($event)" required />
                  </label>
                  <label class="field inline-field"><span>Preço (Kz)</span>
                    <input type="number" min="1" [value]="newProduct.price" (input)="newProduct.price = val($event)" required />
                  </label>
                  <label class="field inline-field"><span>Descrição</span>
                    <input [value]="newProduct.desc" (input)="newProduct.desc = val($event)" />
                  </label>
                  <label class="field inline-field"><span>Emoji</span>
                    <input [value]="newProduct.emoji" (input)="newProduct.emoji = val($event)" maxlength="8" />
                  </label>
                </div>
                <button class="primary-btn" type="submit" [disabled]="busy() || !stores().length" style="margin-top:12px">Criar produto</button>
              </form>
            </section>
          }

          @if (tab() === 'users') {
            <section class="page-card">
              <h2 style="margin:0;font-size:20px">Utilizadores &amp; Carteiras</h2>
              <p class="section-sub">Define papéis e ajusta saldos manualmente</p>

              @for (u of users(); track u.id) {
                <div style="border:1px solid var(--line);border-radius:14px;padding:14px;margin-top:10px">
                  <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap">
                    <div>
                      <b>{{ u.name || 'Sem nome' }}</b>
                      <span class="status-badge" [class.pending]="u.role === 'pending'" style="margin-left:8px">{{ u.role || '—' }}</span>
                      <div class="section-sub" style="margin-top:4px">
                        {{ u.phone || '—' }} @if (u.email) { · {{ u.email }} } @if (u.storeId) { · Loja: {{ u.storeId }} }
                      </div>
                    </div>
                    <div class="info-box" style="margin:0;padding:10px 14px">
                      <small>Carteira</small><b>{{ fmt(u.walletBalance ?? u.balance) }}</b>
                    </div>
                  </div>

                  <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:10px">
                    <select [value]="roleDraft(u)" (change)="setRoleDraft(u.id, $event)" [style]="selectStyle" aria-label="Papel do utilizador">
                      @for (r of roles; track r.value) { <option [value]="r.value">{{ r.label }}</option> }
                    </select>
                    @if (roleDraft(u) === 'partner') {
                      <select [value]="roleStoreDraft(u)" (change)="setRoleStoreDraft(u.id, $event)" [style]="selectStyle" aria-label="Loja do parceiro">
                        <option value="">Selecionar loja</option>
                        @for (s of stores(); track s.id) { <option [value]="s.id">{{ s.name }}</option> }
                      </select>
                    }
                    <button class="secondary-btn" type="button" [disabled]="busy()" (click)="saveRole(u)">Guardar papel</button>
                  </div>

                  <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:10px;border-top:1px dashed var(--line);padding-top:10px">
                    <span class="section-sub">Ajuste de carteira</span>
                    <input type="number" step="1" [value]="walletAmountDraft(u.id)" (input)="setWalletAmountDraft(u.id, $event)" placeholder="+Kz ou -Kz" [style]="selectStyle + ';width:130px'" aria-label="Montante em Kz" />
                    <input [value]="walletReasonDraft(u.id)" (input)="setWalletReasonDraft(u.id, $event)" placeholder="Motivo (opcional)" [style]="selectStyle + ';min-width:160px;flex:1'" aria-label="Motivo do ajuste" />
                    <button class="primary-btn" type="button" [disabled]="busy()" (click)="adjustWallet(u)">Aplicar ajuste</button>
                  </div>
                </div>
              } @empty {
                <div class="empty-state compact">👤 Sem utilizadores registados.</div>
              }
            </section>
          }

          @if (tab() === 'payments') {
            <section class="page-card">
              <h2 style="margin:0;font-size:20px">Pagamentos</h2>
              <p class="section-sub">Todos os pagamentos registados na plataforma</p>
              <div style="overflow-x:auto">
                <table style="width:100%;border-collapse:collapse">
                  <thead>
                    <tr>
                      <th [style]="thStyle">Encomenda</th>
                      <th [style]="thStyle">Loja</th>
                      <th [style]="thStyle">Método</th>
                      <th [style]="thStyle">Valor</th>
                      <th [style]="thStyle">Estado</th>
                      <th [style]="thStyle">Data</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (p of payments(); track p.id) {
                      <tr>
                        <td [style]="tdStyle"><b>{{ p.orderCode || '—' }}</b></td>
                        <td [style]="tdStyle">{{ p.storeId || '—' }}</td>
                        <td [style]="tdStyle">{{ paymentLabel(p.method) }}</td>
                        <td [style]="tdStyle"><b>{{ fmt(p.amount) }}</b></td>
                        <td [style]="tdStyle">
                          <span class="status-badge" [class.pending]="isPending(p.status)" [class.failed]="isBad(p.status)">{{ statusText(p.status) }}</span>
                        </td>
                        <td [style]="tdStyle">{{ p.createdAt ? (p.createdAt | date: 'dd/MM/yyyy HH:mm') : '—' }}</td>
                      </tr>
                    } @empty {
                      <tr><td colspan="6" class="empty-state compact">💳 Sem pagamentos registados.</td></tr>
                    }
                  </tbody>
                </table>
              </div>
            </section>

            <section class="page-card" style="margin-top:18px">
              <h2 style="margin:0;font-size:20px">Webhooks</h2>
              <p class="section-sub">Eventos recebidos dos provedores de pagamento</p>
              <div style="overflow-x:auto">
                <table style="width:100%;border-collapse:collapse">
                  <thead>
                    <tr>
                      <th [style]="thStyle">ID do evento</th>
                      <th [style]="thStyle">Tipo</th>
                      <th [style]="thStyle">Data</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (e of webhookEvents(); track e.event_id || e.eventId || $index) {
                      <tr>
                        <td [style]="tdStyle"><b>{{ e.event_id || e.eventId || '—' }}</b></td>
                        <td [style]="tdStyle">{{ e.type || '—' }}</td>
                        <td [style]="tdStyle">{{ (e.created_at || e.createdAt) ? ((e.created_at || e.createdAt) | date: 'dd/MM/yyyy HH:mm') : '—' }}</td>
                      </tr>
                    } @empty {
                      <tr><td colspan="3" class="empty-state compact">🔔 Sem eventos de webhook registados.</td></tr>
                    }
                  </tbody>
                </table>
              </div>
            </section>
          }
        }
      }
    </main>
  `,
})
export class AdminPage {
  private readonly api = inject(ApiService);
  readonly auth = inject(AuthService);
  readonly ui = inject(UiService);
  private readonly toast = inject(ToastService);

  readonly categories = CATEGORIES;
  readonly statusOptions = STATUS_OPTIONS;
  readonly orderStatusOptions = STATUS_OPTIONS.filter((s) => s.value !== 'todos');
  readonly roles = ROLES;
  readonly selectStyle = SELECT_STYLE;
  readonly thStyle = TH_STYLE;
  readonly tdStyle = TD_STYLE;
  readonly fmt = formatKz;
  readonly statusLabel = statusLabel;
  readonly paymentLabel = paymentLabel;

  readonly tab = signal<'orders' | 'catalog' | 'users' | 'payments'>('orders');
  readonly statusFilter = signal('todos');
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly overview = signal<any>(null);
  readonly orders = signal<any[]>([]);
  readonly stores = signal<any[]>([]);
  readonly products = signal<any[]>([]);
  readonly users = signal<any[]>([]);
  readonly payments = signal<any[]>([]);
  readonly webhookEvents = signal<any[]>([]);

  readonly orderDrafts = signal<Record<string, string>>({});
  readonly priceDrafts = signal<Record<string, string>>({});
  readonly roleDrafts = signal<Record<string, string>>({});
  readonly roleStoreDrafts = signal<Record<string, string>>({});
  readonly walletAmountDrafts = signal<Record<string, string>>({});
  readonly walletReasonDrafts = signal<Record<string, string>>({});
  readonly storeFeeDrafts = signal<Record<string, string>>({});
  readonly storeEtaDrafts = signal<Record<string, string>>({});

  newStore = { name: '', category: 'restaurantes', fee: '500', eta: '20–30 min', tag: '', emoji: '🏪' };
  newProduct = { storeId: '', name: '', price: '', desc: '', emoji: '🍽️' };

  constructor() {
    if (this.auth.user()?.role === 'admin') this.load();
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

  private syncDrafts(): void {
    const prices: Record<string, string> = {};
    for (const p of this.products()) prices[p.id] = String(p.price ?? '');
    this.priceDrafts.set(prices);

    const roles: Record<string, string> = {};
    const roleStores: Record<string, string> = {};
    for (const u of this.users()) {
      roles[u.id] = String(u.role || 'customer');
      roleStores[u.id] = String(u.storeId || this.stores()[0]?.id || '');
    }
    this.roleDrafts.set(roles);
    this.roleStoreDrafts.set(roleStores);

    const fees: Record<string, string> = {};
    const etas: Record<string, string> = {};
    for (const s of this.stores()) {
      fees[s.id] = String(s.fee ?? '');
      etas[s.id] = String(s.eta ?? '');
    }
    this.storeFeeDrafts.set(fees);
    this.storeEtaDrafts.set(etas);

    if (!this.newProduct.storeId && this.stores()[0]) this.newProduct.storeId = this.stores()[0].id;
  }

  async load(): Promise<void> {
    if (this.auth.user()?.role !== 'admin') return;
    this.loading.set(true);
    this.error.set(null);
    try {
      const [overview, orders, stores, products, users, payments, events] = await Promise.all([
        firstValueFrom(this.api.adminOverview()),
        firstValueFrom(
          this.api.adminOrders(this.statusFilter() === 'todos' ? undefined : this.statusFilter()),
        ),
        firstValueFrom(this.api.adminStores()),
        firstValueFrom(this.api.adminProducts()),
        firstValueFrom(this.api.adminUsers()),
        firstValueFrom(this.api.adminPayments()),
        firstValueFrom(this.api.adminWebhookEvents()),
      ]);
      this.overview.set(overview || {});
      this.orders.set(unwrapArray<any>(orders, 'orders'));
      this.stores.set(unwrapArray<any>(stores, 'stores'));
      this.products.set(unwrapArray<any>(products, 'products'));
      this.users.set(unwrapArray<any>(users, 'users'));
      this.payments.set(unwrapArray<any>(payments, 'payments'));
      this.webhookEvents.set(unwrapArray<any>(events, 'events', 'webhookEvents'));
      this.syncDrafts();
    } catch (err) {
      this.fail(err);
    } finally {
      this.loading.set(false);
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

  val(ev: Event): string {
    return (ev.target as HTMLInputElement).value;
  }

  onFilter(ev: Event): void {
    this.statusFilter.set(this.val(ev) || 'todos');
    this.load();
  }

  // ---- Encomendas ----
  orderDraft(code: string, fallback?: string): string {
    return this.orderDrafts()[code] || String(fallback || 'pending');
  }

  setOrderDraft(code: string, ev: Event): void {
    const value = this.val(ev);
    this.orderDrafts.update((d) => ({ ...d, [code]: value }));
  }

  saveOrderStatus(code: string): void {
    const status = this.orderDraft(code);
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

  // ---- Lojas ----
  storeFeeDraft(s: any): string {
    return this.storeFeeDrafts()[s.id] ?? String(s.fee ?? '');
  }

  setStoreFeeDraft(id: string, ev: Event): void {
    const value = this.val(ev);
    this.storeFeeDrafts.update((d) => ({ ...d, [id]: value }));
  }

  storeEtaDraft(s: any): string {
    return this.storeEtaDrafts()[s.id] ?? String(s.eta ?? '');
  }

  setStoreEtaDraft(id: string, ev: Event): void {
    const value = this.val(ev);
    this.storeEtaDrafts.update((d) => ({ ...d, [id]: value }));
  }

  saveStore(s: any): void {
    const fee = Number(this.storeFeeDraft(s));
    if (!Number.isFinite(fee) || fee < 0) {
      this.toast.error('Indica uma taxa válida em Kz.');
      return;
    }
    this.run(
      () => firstValueFrom(this.api.adminUpdateStore(s.id, {
        fee: Math.round(fee),
        eta: this.storeEtaDraft(s).trim(),
      })),
      `Loja ${s.name} actualizada.`,
    );
  }

  deleteStore(s: any): void {
    if (!confirm(`Eliminar a loja "${s.name}" e todos os seus produtos?`)) return;
    this.run(
      () => firstValueFrom(this.api.adminDeleteStore(s.id)),
      'Loja eliminada.',
    );
  }

  async createStore(ev: Event): Promise<void> {
    ev.preventDefault();
    const name = this.newStore.name.trim();
    const fee = Number(this.newStore.fee);
    if (!name || !Number.isFinite(fee) || fee < 0) {
      this.toast.error('Indica o nome da loja e uma taxa válida.');
      return;
    }
    const ok = await this.run(
      () => firstValueFrom(this.api.adminCreateStore({
        name,
        category: this.newStore.category,
        fee: Math.round(fee),
        eta: this.newStore.eta.trim() || '20–30 min',
        tag: this.newStore.tag.trim(),
        emoji: this.newStore.emoji.trim() || '🏪',
      })),
      'Loja criada.',
    );
    if (ok) this.newStore = { name: '', category: 'restaurantes', fee: '500', eta: '20–30 min', tag: '', emoji: '🏪' };
  }

  // ---- Produtos ----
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
    if (!confirm(`Eliminar o produto "${p.name}"?`)) return;
    this.run(
      () => firstValueFrom(this.api.adminDeleteProduct(p.id)),
      'Produto eliminado.',
    );
  }

  async createProduct(ev: Event): Promise<void> {
    ev.preventDefault();
    const name = this.newProduct.name.trim();
    const price = Number(this.newProduct.price);
    const storeId = this.newProduct.storeId;
    if (!storeId || !name || !Number.isFinite(price) || price < 1) {
      this.toast.error('Seleciona a loja e indica nome e preço válidos.');
      return;
    }
    const ok = await this.run(
      () => firstValueFrom(this.api.adminCreateProduct({
        storeId,
        name,
        price: Math.round(price),
        desc: this.newProduct.desc.trim(),
        emoji: this.newProduct.emoji.trim() || '🍽️',
      })),
      'Produto criado.',
    );
    if (ok) this.newProduct = { storeId, name: '', price: '', desc: '', emoji: '🍽️' };
  }

  // ---- Utilizadores e carteiras ----
  roleDraft(u: any): string {
    return this.roleDrafts()[u.id] || String(u.role || 'customer');
  }

  setRoleDraft(id: string, ev: Event): void {
    const value = this.val(ev);
    this.roleDrafts.update((d) => ({ ...d, [id]: value }));
  }

  roleStoreDraft(u: any): string {
    return this.roleStoreDrafts()[u.id] || String(u.storeId || this.stores()[0]?.id || '');
  }

  setRoleStoreDraft(id: string, ev: Event): void {
    const value = this.val(ev);
    this.roleStoreDrafts.update((d) => ({ ...d, [id]: value }));
  }

  saveRole(u: any): void {
    const role = this.roleDraft(u);
    const storeId = role === 'partner' ? (this.roleStoreDraft(u) || null) : null;
    if (role === 'partner' && !storeId) {
      this.toast.error('Seleciona uma loja para o parceiro.');
      return;
    }
    this.run(
      () => firstValueFrom(this.api.adminSetUserRole(u.id, role, storeId)),
      `Papel de ${u.name || u.phone || u.id} actualizado.`,
    );
  }

  walletAmountDraft(id: string): string {
    return this.walletAmountDrafts()[id] || '';
  }

  setWalletAmountDraft(id: string, ev: Event): void {
    const value = this.val(ev);
    this.walletAmountDrafts.update((d) => ({ ...d, [id]: value }));
  }

  walletReasonDraft(id: string): string {
    return this.walletReasonDrafts()[id] || '';
  }

  setWalletReasonDraft(id: string, ev: Event): void {
    const value = this.val(ev);
    this.walletReasonDrafts.update((d) => ({ ...d, [id]: value }));
  }

  async adjustWallet(u: any): Promise<void> {
    const amount = Number(this.walletAmountDraft(u.id));
    if (!Number.isFinite(amount) || amount === 0 || !Number.isInteger(amount)) {
      this.toast.error('Indica um montante inteiro em Kz (positivo ou negativo).');
      return;
    }
    const reason = this.walletReasonDraft(u.id).trim() || undefined;
    const ok = await this.run(
      () => firstValueFrom(this.api.adminAdjustWallet(u.id, amount, reason)),
      `Carteira ajustada em ${formatKz(amount)}.`,
    );
    if (ok) {
      this.walletAmountDrafts.update((d) => ({ ...d, [u.id]: '' }));
      this.walletReasonDrafts.update((d) => ({ ...d, [u.id]: '' }));
    }
  }
}
