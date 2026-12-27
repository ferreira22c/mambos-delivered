import { Component, ElementRef, effect, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../services/api.service';
import { AuthService } from '../services/auth.service';
import { UiService } from '../services/ui.service';

type Tab = 'login' | 'register' | 'otp';

@Component({
  selector: 'app-auth-modal',
  standalone: true,
  imports: [FormsModule],
  host: { '(document:keydown.escape)': 'ui.closeAuth()' },
  template: `
    @if (ui.authOpen()) {
      <div class="overlay" (click)="onBackdrop($event)">
        <div class="modal" role="dialog" aria-modal="true" aria-labelledby="authTitle">
          <div class="modal-head">
            <h3 id="authTitle">Entrar no Mambos</h3>
            <button class="icon-close" type="button" aria-label="Fechar" (click)="ui.closeAuth()">✕</button>
          </div>

          <div class="tabs" role="tablist">
            <button type="button" [class.active]="tab() === 'login'" (click)="switchTab('login')">Entrar</button>
            <button type="button" [class.active]="tab() === 'register'" (click)="switchTab('register')">Registar</button>
            @if (otpEnabled()) {
              <button type="button" [class.active]="tab() === 'otp'" (click)="switchTab('otp')">OTP por telefone</button>
            }
          </div>

          @if (auth.googleEnabled()) {
            <div class="google-btn-wrap">
              <div #googleBtn></div>
            </div>
            <div class="divider">ou continua com a tua conta</div>
          }

          @if (tab() === 'otp' && otpEnabled()) {
            <form (ngSubmit)="submitOtp()">
              <label class="field">
                <span>Telemóvel / WhatsApp</span>
                <input type="tel" name="phone" [value]="phone()" (input)="phone.set($any($event.target).value)"
                  placeholder="+244 923 000 000" autocomplete="tel">
              </label>
              @if (otpSent()) {
                <label class="field">
                  <span>Código de verificação</span>
                  <input type="text" inputmode="numeric" name="code" [value]="code()"
                    (input)="code.set($any($event.target).value)" placeholder="000000" autocomplete="one-time-code">
                </label>
              }
              @if (error()) { <p class="error-text">{{ error() }}</p> }
              <div class="modal-actions">
                @if (!otpSent()) {
                  <button class="primary-btn" type="submit" [disabled]="busy()">
                    {{ busy() ? 'A enviar...' : 'Enviar código' }}
                  </button>
                } @else {
                  <button class="primary-btn" type="submit" [disabled]="busy()">
                    {{ busy() ? 'A verificar...' : 'Verificar e entrar' }}
                  </button>
                  <button class="secondary-btn" type="button" style="width:100%;margin-top:8px"
                    (click)="otpSent.set(false); error.set(null)">Alterar número</button>
                }
              </div>
            </form>
          } @else {
            <form (ngSubmit)="submitCredentials()">
              @if (tab() === 'register') {
                <label class="field">
                  <span>Nome</span>
                  <input type="text" name="name" [value]="name()" (input)="name.set($any($event.target).value)"
                    placeholder="O teu nome" autocomplete="name" required>
                </label>
                <label class="field">
                  <span>Email</span>
                  <input type="email" name="email" [value]="email()"
                    (input)="email.set($any($event.target).value)" placeholder="nome@exemplo.ao" autocomplete="email" required>
                </label>
              } @else {
                <label class="field">
                  <span>Email ou telemóvel</span>
                  <input type="text" name="identifier" [value]="identifier()"
                    (input)="identifier.set($any($event.target).value)" placeholder="nome@exemplo.ao ou +244 923 000 000" autocomplete="username">
                </label>
              }
              <label class="field">
                <span>Palavra-passe</span>
                <input type="password" name="password" [value]="password()"
                  (input)="password.set($any($event.target).value)" placeholder="Mínimo 6 caracteres"
                  [autocomplete]="tab() === 'register' ? 'new-password' : 'current-password'">
              </label>
              @if (error()) { <p class="error-text">{{ error() }}</p> }
              <div class="modal-actions">
                <button class="primary-btn" type="submit" [disabled]="busy()">
                  {{ busy() ? 'A processar...' : (tab() === 'register' ? 'Criar conta' : 'Entrar') }}
                </button>
              </div>
            </form>
          }
        </div>
      </div>
    }
  `,
})
export class AuthModalComponent {
  readonly ui = inject(UiService);
  readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);

  private readonly googleBtn = viewChild<ElementRef<HTMLDivElement>>('googleBtn');

  readonly tab = signal<Tab>('login');
  readonly name = signal('');
  readonly email = signal('');
  readonly identifier = signal('');
  readonly phone = signal('+244 ');
  readonly password = signal('');
  readonly code = signal('');
  readonly otpSent = signal(false);
  readonly otpEnabled = signal(true);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  constructor() {
    this.api.authProviders().subscribe({
      next: (providers) => this.otpEnabled.set(!!providers.otp),
      error: () => { /* mantém OTP visível; o servidor responde com erro claro se estiver indisponível */ },
    });
    effect(() => {
      const open = this.ui.authOpen();
      const enabled = this.auth.googleEnabled();
      const el = this.googleBtn()?.nativeElement;
      if (!open || !enabled || !el) return;
      setTimeout(() => {
        const node = this.googleBtn()?.nativeElement;
        if (!node) return;
        node.innerHTML = '';
        this.auth.renderGoogleButton(node, (idToken) => this.completeWithGoogle(idToken))
          .catch((err) => this.error.set(this.api.errorMessage(err)));
      }, 0);
    });
  }

  switchTab(tab: Tab): void {
    this.tab.set(tab);
    this.error.set(null);
    this.otpSent.set(false);
  }

  async completeWithGoogle(idToken: string): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.auth.google(idToken);
      this.ui.closeAuth();
    } catch (err) {
      this.error.set(this.api.errorMessage(err));
    } finally {
      this.busy.set(false);
    }
  }

  async submitOtp(): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      if (!this.otpSent()) {
        await this.auth.requestOtp(this.phone().trim());
        this.otpSent.set(true);
      } else {
        await this.auth.verifyOtp(this.phone().trim(), this.code().trim());
        this.ui.closeAuth();
      }
    } catch (err) {
      this.error.set(this.api.errorMessage(err));
    } finally {
      this.busy.set(false);
    }
  }

  async submitCredentials(): Promise<void> {
    this.error.set(null);
    if (this.tab() === 'register') {
      const name = this.name().trim();
      const email = this.email().trim().toLowerCase();
      if (name.length < 2) {
        this.error.set('Indica o teu nome (mínimo 2 caracteres).');
        return;
      }
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        this.error.set('Indica um endereço de email válido.');
        return;
      }
      if (this.password().length < 6) {
        this.error.set('A palavra-passe deve ter pelo menos 6 caracteres.');
        return;
      }
      this.busy.set(true);
      try {
        await this.auth.register({
          name,
          email,
          password: this.password(),
        });
        this.ui.closeAuth();
      } catch (err) {
        this.error.set(this.api.errorMessage(err));
      } finally {
        this.busy.set(false);
      }
      return;
    }

    const id = this.identifier().trim();
    const isEmail = id.includes('@');
    this.busy.set(true);
    try {
      await this.auth.login({
        ...(isEmail ? { email: id } : { phone: id }),
        password: this.password(),
      });
      this.ui.closeAuth();
    } catch (err) {
      this.error.set(this.api.errorMessage(err));
    } finally {
      this.busy.set(false);
    }
  }

  onBackdrop(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.ui.closeAuth();
  }
}
