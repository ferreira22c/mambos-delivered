import { Component } from '@angular/core';

@Component({
  selector: 'app-promo-strip',
  standalone: true,
  template: `
    <section class="section promo-strip">
      <div class="promo-card promo-a">
        <span>🎁 Primeira encomenda</span>
        <h3>15% OFF em Kz 2 000+</h3>
        <p>Usa o código <b>MAMBOS15</b> no checkout.</p>
      </div>
      <div class="promo-card promo-b">
        <span>💳 Pagamento à tua maneira</span>
        <h3>Multicaixa, Cartão ou Carteira</h3>
        <p>Sem complicações, com recibo digital por WhatsApp.</p>
      </div>
    </section>
  `,
})
export class PromoStripComponent {}
