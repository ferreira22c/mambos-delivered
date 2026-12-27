import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { Order } from '../models';
import { ApiService } from '../services/api.service';
import { AuthService } from '../services/auth.service';
import { formatKz, paymentLabel, statusLabel, unwrapObject } from '../utils';

@Component({
  selector: 'app-order-confirmation-page',
  standalone: true,
  imports: [RouterLink],
  template: `
    <main class="page-wrap narrow">
      <div class="page-card">
        <div class="order-done">
          <div class="done-icon">🎉</div>
          <h3>Encomenda registada!</h3>
          <p class="muted inline">Os teus mambos já estão a caminho de {{ order()?.address || 'Luanda' }}.</p>
          <div class="code-box">{{ code() }}</div>
          @if (order()?.paymentStatus || order()?.status) {
            <span class="status-badge" [class.pending]="isPending()" [class.failed]="isFailed()">
              {{ statusLabel(order()?.paymentStatus || order()?.status) }}
            </span>
          }
        </div>

        @if (loading()) {
          <div class="loading-state" style="padding:24px"><div class="spinner"></div><span>A consultar a encomenda...</span></div>
        } @else if (order(); as o) {
          <div class="info-grid">
            <div class="info-box"><small>Total</small><b>{{ fmt(o.total ?? calcTotal(o)) }}</b></div>
            <div class="info-box"><small>Pagamento</small><b>{{ paymentLabel(o.paymentMethod) }}</b></div>
            <div class="info-box"><small>Morada</small><b>{{ o.address || '—' }}</b></div>
            <div class="info-box"><small>Telefone</small><b>{{ o.phone || '—' }}</b></div>
          </div>

          @if (o.handoff || o.message) {
            <div style="margin-top:16px;padding:14px;background:#fff9ed;border-radius:12px;font-size:13px">
              📲 {{ o.handoff || o.message }}
            </div>
          }

          @if (o.items?.length) {
            <h4 style="margin:20px 0 6px">Artigos</h4>
            @for (item of o.items; track $index) {
              <div class="order-item">
                <span>{{ item.emoji || '🍽️' }} {{ item.name || item.productId }} × {{ item.qty }}</span>
                <b>{{ fmt(item.lineTotal ?? (item.price || item.unitPrice || 0) * item.qty) }}</b>
              </div>
            }
          }

          @if (error()) {
            <p class="muted inline" style="margin-top:14px">⚠️ {{ error() }}</p>
          }
        } @else if (error()) {
          <p class="muted inline" style="text-align:center">⚠️ {{ error() }}</p>
          @if (!auth.isAuthenticated()) {
            <div style="display:grid;gap:8px;margin-top:14px">
              <label class="field inline-field">
                <span>Confirmar com o telefone da encomenda</span>
                <input type="tel" [value]="verifyPhone()" (input)="verifyPhone.set($any($event.target).value)"
                  placeholder="+244 923 000 000">
              </label>
              <button class="secondary-btn" type="button" (click)="reload(verifyPhone())">Verificar telefone</button>
            </div>
          }
        }

        <div style="display:grid;gap:8px;margin-top:22px">
          <button class="primary-btn" type="button" (click)="reload('')">🔄 Atualizar estado</button>
          <a class="secondary-btn" routerLink="/encomendas" style="text-align:center">Ver as minhas encomendas</a>
          <a class="secondary-btn" routerLink="/" style="text-align:center">Voltar às lojas</a>
        </div>
      </div>
    </main>
  `,
})
export class OrderConfirmationPage {
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);

  readonly code = signal('');
  readonly verifyPhone = signal('');
  readonly order = signal<Order | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly fmt = formatKz;
  readonly statusLabel = statusLabel;
  readonly paymentLabel = paymentLabel;

  constructor() {
    this.route.paramMap.subscribe((p) => {
      const code = p.get('code') || '';
      this.code.set(code);
      if (code) this.reload();
    });
  }

  async reload(phoneOverride?: string): Promise<void> {
    const code = this.code();
    if (!code) return;
    this.loading.set(true);
    this.error.set(null);
    try {
      const guestPhone = this.auth.isAuthenticated()
        ? null
        : ((typeof phoneOverride === 'string' && phoneOverride.trim()) || localStorage.getItem('mambos_last_phone'));
      const res = await firstValueFrom(this.api.order(code, this.auth.token(), guestPhone));
      this.order.set(unwrapObject<Order>(res, 'order'));
    } catch (err) {
      this.error.set(this.api.errorMessage(err));
    } finally {
      this.loading.set(false);
    }
  }

  isPending(): boolean {
    const s = (this.order()?.paymentStatus || this.order()?.status || '').toLowerCase();
    return /pending|aguard|multicaixa|created/.test(s);
  }

  isFailed(): boolean {
    const s = (this.order()?.paymentStatus || this.order()?.status || '').toLowerCase();
    return /fail|cancel|reject/.test(s);
  }

  calcTotal(o: Order): number {
    return (o.subtotal || 0) + (o.deliveryFee || 0) - (o.discount || 0);
  }
}
