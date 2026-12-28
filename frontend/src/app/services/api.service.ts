import { HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, catchError, throwError } from 'rxjs';
import {
  AuthResponse,
  Category,
  ConnectStatus,
  CreateOrderPayload,
  Order,
  PaymentConfig,
  PaymentIntentResponse,
  Product,
  SavedCard,
  SetupIntentResponse,
  Store,
  User,
  WalletTopupConfirmResponse,
  WalletTopupIntentResponse,
} from '../models';

export const BACKEND_OFFLINE_MESSAGE =
  'Não foi possível ligar ao servidor Mambos. Confirma que o backend está a correr em http://localhost:4000.';

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);
  private readonly base = '/api';

  readonly backendOnline = signal(true);
  readonly lastError = signal<string | null>(null);
  readonly offline = computed(() => !this.backendOnline());

  private currentToken(): string | null {
    try {
      return localStorage.getItem('mambos.token');
    } catch {
      return null;
    }
  }

  /** Métodos de autenticação disponíveis no servidor (password, OTP por SMS, Google). */
  authProviders(): Observable<{ password: boolean; otp: boolean; google: boolean }> {
    return this.http.get<{ password: boolean; otp: boolean; google: boolean }>(`${this.base}/auth/providers`);
  }

  private isOffline(err: HttpErrorResponse): boolean {
    if (err.status === 0) return true;
    if (![502, 503, 504].includes(err.status)) return false;
    // Um 503 com corpo JSON (ex.: Stripe não configurado) é um erro de API, não queda do servidor.
    const body = err.error;
    return !body || typeof body === 'string';
  }

  private handle<T>(obs: Observable<T>): Observable<T> {
    return obs.pipe(
      catchError((err: HttpErrorResponse) => {
        if (this.isOffline(err)) this.backendOnline.set(false);
        const message = this.errorMessage(err);
        this.lastError.set(message);
        return throwError(() => new Error(message));
      }),
    );
  }

  errorMessage(err: unknown): string {
    if (err instanceof HttpErrorResponse) {
      const body = err.error as Record<string, unknown> | null;
      if (body && typeof body === 'object') {
        const msg = body['message'] ?? body['error'] ?? body['detail'];
        if (typeof msg === 'string' && msg.trim()) return msg;
        if (Array.isArray(msg)) return msg.join(', ');
      }
      if (this.isOffline(err)) return BACKEND_OFFLINE_MESSAGE;
      return `Erro do servidor (${err.status}). Tenta novamente.`;
    }
    if (err instanceof Error) return err.message;
    return 'Ocorreu um erro inesperado. Tenta novamente.';
  }

  private authHeaders(token?: string | null): HttpHeaders {
    const resolved = token === undefined ? this.currentToken() : token;
    return resolved ? new HttpHeaders({ Authorization: `Bearer ${resolved}` }) : new HttpHeaders();
  }

  // ---- Health / catalog ----
  health(): Observable<unknown> {
    return this.handle(this.http.get(`${this.base}/health`));
  }

  categories(): Observable<Category[] | unknown> {
    return this.handle(this.http.get(`${this.base}/categories`));
  }

  stores(params: { category?: string; q?: string; address?: string } = {}): Observable<unknown> {
    return this.handle(this.http.get(`${this.base}/stores`, { params: this.cleanParams(params) }));
  }

  store(id: string): Observable<unknown> {
    return this.handle(this.http.get(`${this.base}/stores/${encodeURIComponent(id)}`));
  }

  products(params: { storeId?: string; q?: string } = {}): Observable<unknown> {
    return this.handle(this.http.get(`${this.base}/products`, { params: this.cleanParams(params) }));
  }

  private cleanParams(params: Record<string, string | undefined>): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && String(value).trim() !== '') out[key] = String(value);
    }
    return out;
  }

  // ---- Payments ----
  paymentConfig(): Observable<PaymentConfig> {
    return this.handle(this.http.get<PaymentConfig>(`${this.base}/payments/config`));
  }

  createStripeIntent(
    orderCode: string,
    options: { savedPaymentMethodId?: string; token?: string | null } = {},
  ): Observable<PaymentIntentResponse> {
    const body: { orderCode: string; savedPaymentMethodId?: string } = { orderCode };
    if (options.savedPaymentMethodId) body.savedPaymentMethodId = options.savedPaymentMethodId;
    return this.handle(
      this.http.post<PaymentIntentResponse>(`${this.base}/payments/stripe/intent`, body, {
        headers: this.authHeaders(options.token),
      }),
    );
  }

  stripeCards(token?: string | null): Observable<{ cards: SavedCard[] }> {
    return this.handle(
      this.http.get<{ cards: SavedCard[] }>(`${this.base}/payments/stripe/cards`, { headers: this.authHeaders(token) }),
    );
  }

  createStripeCardSetupIntent(token?: string | null): Observable<SetupIntentResponse> {
    return this.handle(
      this.http.post<SetupIntentResponse>(`${this.base}/payments/stripe/cards/setup-intent`, {}, {
        headers: this.authHeaders(token),
      }),
    );
  }

  deleteStripeCard(id: string, token?: string | null): Observable<{ ok: boolean; cards: SavedCard[] }> {
    return this.handle(
      this.http.delete<{ ok: boolean; cards: SavedCard[] }>(
        `${this.base}/payments/stripe/cards/${encodeURIComponent(id)}`,
        { headers: this.authHeaders(token) },
      ),
    );
  }

  createWalletTopupIntent(
    body: { amount: number; savedPaymentMethodId?: string },
    token?: string | null,
  ): Observable<WalletTopupIntentResponse> {
    return this.handle(
      this.http.post<WalletTopupIntentResponse>(`${this.base}/payments/stripe/wallet/topup-intent`, body, {
        headers: this.authHeaders(token),
      }),
    );
  }

  confirmWalletTopup(paymentIntentId: string, token?: string | null): Observable<WalletTopupConfirmResponse> {
    return this.handle(
      this.http.post<WalletTopupConfirmResponse>(
        `${this.base}/payments/stripe/wallet/topup-confirm`,
        { paymentIntentId },
        { headers: this.authHeaders(token) },
      ),
    );
  }

  stripeConnectOnboard(token?: string | null): Observable<{ url: string }> {
    return this.handle(
      this.http.post<{ url: string }>(`${this.base}/stripe/connect/onboard`, {}, { headers: this.authHeaders(token) }),
    );
  }

  stripeConnectStatus(token?: string | null): Observable<ConnectStatus> {
    return this.handle(
      this.http.get<ConnectStatus>(`${this.base}/stripe/connect/status`, { headers: this.authHeaders(token) }),
    );
  }

  // ---- Auth & conta ----
  requestOtp(phone: string): Observable<unknown> {
    return this.handle(this.http.post(`${this.base}/auth/request-otp`, { phone }));
  }

  verifyOtp(phone: string, code: string): Observable<AuthResponse> {
    return this.handle(this.http.post<AuthResponse>(`${this.base}/auth/verify-otp`, { phone, code }));
  }

  register(body: { name: string; email: string; password: string; phone?: string }): Observable<AuthResponse> {
    return this.handle(this.http.post<AuthResponse>(`${this.base}/auth/register`, body));
  }

  login(body: { phone?: string; email?: string; password: string }): Observable<AuthResponse> {
    return this.handle(this.http.post<AuthResponse>(`${this.base}/auth/login`, body));
  }

  me(token?: string | null): Observable<User | { user: User }> {
    return this.handle(this.http.get<User | { user: User }>(`${this.base}/auth/me`, { headers: this.authHeaders(token) }));
  }

  updateProfile(body: { name?: string; email?: string; password?: string }, token?: string | null): Observable<{ user: User }> {
    return this.handle(this.http.patch<{ user: User }>(`${this.base}/auth/me`, body, { headers: this.authHeaders(token) }));
  }

  addresses(token?: string | null): Observable<unknown> {
    return this.handle(this.http.get(`${this.base}/auth/addresses`, { headers: this.authHeaders(token) }));
  }

  addAddress(body: { label?: string; address: string; isDefault?: boolean }, token?: string | null): Observable<unknown> {
    return this.handle(this.http.post(`${this.base}/auth/addresses`, body, { headers: this.authHeaders(token) }));
  }

  deleteAddress(id: string, token?: string | null): Observable<unknown> {
    return this.handle(this.http.delete(`${this.base}/auth/addresses/${encodeURIComponent(id)}`, { headers: this.authHeaders(token) }));
  }

  walletTransactions(token?: string | null): Observable<unknown> {
    return this.handle(this.http.get(`${this.base}/auth/wallet/transactions`, { headers: this.authHeaders(token) }));
  }

  google(idToken: string): Observable<AuthResponse> {
    return this.handle(this.http.post<AuthResponse>(`${this.base}/auth/google`, { idToken }));
  }

  // ---- Orders ----
  createOrder(payload: CreateOrderPayload, token?: string | null): Observable<{ order?: Order } | Order> {
    return this.handle(
      this.http.post<{ order?: Order } | Order>(`${this.base}/orders`, payload, {
        headers: this.authHeaders(token),
      }),
    );
  }

  myOrders(token?: string | null): Observable<unknown> {
    return this.handle(this.http.get(`${this.base}/orders/mine`, { headers: this.authHeaders(token) }));
  }

  storeOrders(status?: string, token?: string | null): Observable<unknown> {
    return this.handle(this.http.get(`${this.base}/orders/store`, {
      headers: this.authHeaders(token),
      params: status && status !== 'todos' ? { status } : undefined,
    }));
  }

  order(code: string, token?: string | null, phone?: string | null): Observable<unknown> {
    return this.handle(
      this.http.get(`${this.base}/orders/${encodeURIComponent(code)}`, {
        headers: this.authHeaders(token),
        params: phone ? { phone } : undefined,
      }),
    );
  }

  cancelOrder(code: string, token?: string | null): Observable<Order> {
    return this.handle(this.http.post<Order>(`${this.base}/orders/${encodeURIComponent(code)}/cancel`, {}, {
      headers: this.authHeaders(token),
    }));
  }

  updateOrderStatus(code: string, status: string, token?: string | null): Observable<Order> {
    return this.handle(this.http.patch<Order>(`${this.base}/orders/${encodeURIComponent(code)}/status`, { status }, {
      headers: this.authHeaders(token),
    }));
  }

  refundOrder(code: string, token?: string | null): Observable<unknown> {
    return this.handle(this.http.post(`${this.base}/orders/${encodeURIComponent(code)}/refund`, {}, {
      headers: this.authHeaders(token),
    }));
  }

  // ---- Admin / Parceiro ----
  adminOverview(): Observable<any> {
    return this.handle(this.http.get(`${this.base}/admin/overview`, { headers: this.authHeaders() }));
  }

  adminOrders(status?: string): Observable<any[]> {
    return this.handle(this.http.get<any[]>(`${this.base}/admin/orders`, {
      headers: this.authHeaders(),
      params: status && status !== 'todos' ? { status } : undefined,
    }));
  }

  adminPayments(): Observable<any[]> {
    return this.handle(this.http.get<any[]>(`${this.base}/admin/payments`, { headers: this.authHeaders() }));
  }

  adminUsers(): Observable<any[]> {
    return this.handle(this.http.get<any[]>(`${this.base}/admin/users`, { headers: this.authHeaders() }));
  }

  adminWebhookEvents(): Observable<any[]> {
    return this.handle(this.http.get<any[]>(`${this.base}/admin/webhook-events`, { headers: this.authHeaders() }));
  }

  adminStores(): Observable<any[]> {
    return this.handle(this.http.get<any[]>(`${this.base}/admin/stores`, { headers: this.authHeaders() }));
  }

  adminProducts(): Observable<any[]> {
    return this.handle(this.http.get<any[]>(`${this.base}/admin/products`, { headers: this.authHeaders() }));
  }

  adminCreateStore(body: any): Observable<any> {
    return this.handle(this.http.post(`${this.base}/admin/stores`, body, { headers: this.authHeaders() }));
  }

  adminUpdateStore(id: string, body: any): Observable<any> {
    return this.handle(this.http.patch(`${this.base}/admin/stores/${encodeURIComponent(id)}`, body, { headers: this.authHeaders() }));
  }

  adminDeleteStore(id: string): Observable<any> {
    return this.handle(this.http.delete(`${this.base}/admin/stores/${encodeURIComponent(id)}`, { headers: this.authHeaders() }));
  }

  adminCreateProduct(body: any): Observable<any> {
    return this.handle(this.http.post(`${this.base}/admin/products`, body, { headers: this.authHeaders() }));
  }

  adminUpdateProduct(id: string, body: any): Observable<any> {
    return this.handle(this.http.patch(`${this.base}/admin/products/${encodeURIComponent(id)}`, body, { headers: this.authHeaders() }));
  }

  adminDeleteProduct(id: string): Observable<any> {
    return this.handle(this.http.delete(`${this.base}/admin/products/${encodeURIComponent(id)}`, { headers: this.authHeaders() }));
  }

  adminSetUserRole(id: string, role: string, storeId?: string | null): Observable<{ user: User }> {
    return this.handle(this.http.patch<{ user: User }>(`${this.base}/admin/users/${encodeURIComponent(id)}/role`, {
      role, storeId: storeId || undefined,
    }, { headers: this.authHeaders() }));
  }

  adminAdjustWallet(id: string, amount: number, reason?: string): Observable<unknown> {
    return this.handle(this.http.post(`${this.base}/admin/users/${encodeURIComponent(id)}/wallet`, {
      amount, reason,
    }, { headers: this.authHeaders() }));
  }
}

export type { Order, Product, Store };
