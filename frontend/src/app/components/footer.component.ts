import { Component, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../services/auth.service';
import { ToastService } from '../services/toast.service';

@Component({
  selector: 'app-footer',
  standalone: true,
  imports: [RouterLink],
  template: `
    <footer class="footer">
      <div class="footer-grid">
        <div>
          <div class="footer-brand"><span class="brand-mark">M</span> Mambos Delivered</div>
          <p>A super app de entregas de Luanda. Os teus mambos, do bairro à porta.</p>
        </div>
        <div>
          <h4>Contacte-nos</h4>
          <ul>
            <li>📞 +244 923 000 000</li>
            <li>💬 WhatsApp: +244 923 000 001</li>
            <li>✉️ ola@mambosdelivered.ao</li>
          </ul>
        </div>
        <div>
          <h4>Ajuda</h4>
          <ul>
            <li><a routerLink="/encomendas">As minhas encomendas</a></li>
            <li><a href="#" (click)="info('Sobre nós', $event)">Sobre nós</a></li>
            <li><a href="#" (click)="info('Termos e Condições', $event)">Termos e Condições</a></li>
            <li><a href="#" (click)="info('Política de Privacidade', $event)">Política de Privacidade</a></li>
            <li><a href="#" (click)="info('FAQ', $event)">FAQ</a></li>
          </ul>
        </div>
        <div>
          <h4>Seja parceiro</h4>
          <ul>
            <li><a [routerLink]="partnerLink()" (click)="partner($event)">Registar loja / Ligar Stripe Connect</a></li>
            <li><a href="#" (click)="info('Ser estafeta', $event)">Ser estafeta</a></li>
            <li><span class="store-badge">▶ Google Play</span> <span class="store-badge"> App Store</span></li>
          </ul>
        </div>
      </div>
      <div class="footer-bottom">Mambos Delivered © 2026 · Todos os direitos reservados · Feito em Luanda 🇦🇴</div>
    </footer>
  `,
})
export class FooterComponent {
  private readonly toast = inject(ToastService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  partnerLink(): string {
    const role = this.auth.user()?.role;
    return role === 'partner' || role === 'admin' ? '/parceiro' : '/perfil';
  }

  info(title: string, event: Event): void {
    event.preventDefault();
    this.toast.show(`${title}: em breve.`);
  }

  partner(event: Event): void {
    if (!this.auth.isAuthenticated()) {
      event.preventDefault();
      this.toast.show('Inicia sessão para ligar a tua loja ao Stripe Connect.');
      this.router.navigate(['/perfil']);
    }
  }
}
