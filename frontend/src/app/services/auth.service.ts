import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';
import { AuthResponse, User } from '../models';
import { unwrapObject } from '../utils';
import { ApiService } from './api.service';
import { ToastService } from './toast.service';

const TOKEN_KEY = 'mambos.token';
const USER_KEY = 'mambos.user';

interface GoogleAccounts {
  id: {
    initialize(config: { client_id: string; callback: (response: { credential?: string }) => void }): void;
    renderButton(parent: HTMLElement, options: Record<string, unknown>): void;
    prompt?: (options?: Record<string, unknown>) => void;
  };
}
declare global {
  interface Window {
    google?: { accounts: GoogleAccounts };
    MAMBOS_CONFIG?: { googleClientId?: string };
  }
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);

  private readonly _token = signal<string | null>(this.loadToken());
  private readonly _user = signal<User | null>(this.loadUser());
  readonly token = this._token.asReadonly();
  readonly user = this._user.asReadonly();
  readonly isAuthenticated = computed(() => !!this._token());
  readonly walletBalance = computed(() => {
    const u = this._user();
    return Number(u?.walletBalance ?? u?.balance ?? 0);
  });
  readonly googleClientId = this.resolveGoogleClientId();
  readonly googleEnabled = computed(() => !!this.googleClientId);

  constructor() {
    if (this._token()) {
      this.refreshMe().catch(() => this.logout());
    }
  }

  private resolveGoogleClientId(): string {
    const runtime = typeof window !== 'undefined'
      ? (window.MAMBOS_CONFIG?.googleClientId ||
          document.querySelector('meta[name="google-client-id"]')?.getAttribute('content'))
      : null;
    return (runtime || environment.googleClientId || '').trim();
  }

  private loadToken(): string | null {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  }

  private loadUser(): User | null {
    try {
      const raw = localStorage.getItem(USER_KEY);
      return raw ? (JSON.parse(raw) as User) : null;
    } catch {
      return null;
    }
  }

  private setSession(res: AuthResponse): void {
    if (!res?.token) throw new Error('Resposta de autenticação inválida.');
    this._token.set(res.token);
    this._user.set(res.user || {});
    try {
      localStorage.setItem(TOKEN_KEY, res.token);
      localStorage.setItem(USER_KEY, JSON.stringify(res.user || {}));
    } catch {
      // ignore
    }
  }

  async refreshMe(): Promise<void> {
    const token = this._token();
    if (!token) return;
    const res = await firstValueFrom(this.api.me(token));
    const user = unwrapObject<User>(res, 'user');
    this._user.set(user);
    try {
      localStorage.setItem(USER_KEY, JSON.stringify(user));
    } catch {
      // ignore
    }
  }

  async requestOtp(phone: string): Promise<void> {
    await firstValueFrom(this.api.requestOtp(phone));
  }

  async verifyOtp(phone: string, code: string): Promise<void> {
    const res = await firstValueFrom(this.api.verifyOtp(phone, code));
    this.setSession(res);
    this.toast.success('Sessão iniciada com sucesso!');
  }

  async login(body: { phone?: string; email?: string; password: string }): Promise<void> {
    const res = await firstValueFrom(this.api.login(body));
    this.setSession(res);
    this.toast.success('Bem-vindo de volta!');
  }

  async register(body: { name: string; email: string; password: string; phone?: string }): Promise<void> {
    const res = await firstValueFrom(this.api.register(body));
    this.setSession(res);
    this.toast.success('Conta criada com sucesso!');
  }

  async google(idToken: string): Promise<void> {
    const res = await firstValueFrom(this.api.google(idToken));
    this.setSession(res);
    this.toast.success('Sessão iniciada com Google!');
  }

  private loadGoogleScript(): Promise<void> {
    if (typeof window === 'undefined') return Promise.reject(new Error('Browser indisponível'));
    if (window.google?.accounts?.id) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const existing = document.querySelector<HTMLScriptElement>('script[data-gis="1"]');
      if (existing) {
        existing.addEventListener('load', () => resolve());
        existing.addEventListener('error', () => reject(new Error('Falha ao carregar Google Sign-In')));
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.dataset['gis'] = '1';
      script.onload = () => resolve();
      script.onerror = () => reject(new Error('Falha ao carregar Google Sign-In'));
      document.head.appendChild(script);
    });
  }

  /** Renders the official Google Identity Services button into `container`. */
  async renderGoogleButton(
    container: HTMLElement,
    onCredential: (idToken: string) => void,
  ): Promise<void> {
    const clientId = this.googleClientId;
    if (!clientId) return;
    await this.loadGoogleScript();
    const accounts = window.google?.accounts?.id;
    if (!accounts) throw new Error('Google Sign-In indisponível');
    accounts.initialize({
      client_id: clientId,
      callback: (response) => {
        if (response.credential) onCredential(response.credential);
      },
    });
    accounts.renderButton(container, {
      theme: 'outline',
      size: 'large',
      width: Math.max(220, Math.min(container.clientWidth || 260, 320)),
      text: 'continue_with',
      shape: 'rectangular',
    });
  }

  logout(): void {
    this._token.set(null);
    this._user.set(null);
    try {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
    } catch {
      // ignore
    }
    this.toast.show('Sessão terminada.');
  }
}
