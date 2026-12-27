import { Component, inject } from '@angular/core';
import { LocationService } from '../services/location.service';
import { UiService } from '../services/ui.service';

@Component({
  selector: 'app-hero',
  standalone: true,
  template: `
    <section class="hero">
      <div class="hero-copy">
        <span class="pill">🛵 Entregas 24h em Luanda</span>
        <h1>Os teus <em>mambos</em>, entregues já.</h1>
        <p>Comida, supermercado, farmácia e tudo o que precisas — do teu bairro à tua porta, com pagamento simples em Kz.</p>
        <div class="hero-cta">
          <button class="primary-btn" type="button" (click)="explore()">Explorar lojas ↓</button>
          <button class="light-btn" type="button" (click)="ui.openLocation()">📍 Definir morada</button>
        </div>
      </div>
      <div class="hero-art" aria-hidden="true">
        <div class="scooter-card">
          <div class="scooter-emoji">🛵</div>
          <div class="scooter-lines"><i></i><i></i><i></i></div>
          <span class="scooter-badge">Mambos a caminho · {{ location.address() }}</span>
        </div>
      </div>
    </section>
  `,
})
export class HeroComponent {
  readonly ui = inject(UiService);
  readonly location = inject(LocationService);

  explore(): void {
    document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth' });
  }
}
