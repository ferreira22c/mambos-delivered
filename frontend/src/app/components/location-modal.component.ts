import { Component, effect, inject, signal } from '@angular/core';
import { CatalogService } from '../services/catalog.service';
import { LocationService } from '../services/location.service';
import { ToastService } from '../services/toast.service';
import { UiService } from '../services/ui.service';
import { normalizeAddress } from '../utils';

@Component({
  selector: 'app-location-modal',
  standalone: true,
  host: { '(document:keydown.escape)': 'ui.closeLocation()' },
  template: `
    @if (ui.locationOpen()) {
      <div class="overlay" (click)="onBackdrop($event)">
        <div class="modal location-modal" role="dialog" aria-modal="true" aria-labelledby="locationTitle">
          <div class="modal-head">
            <h3 id="locationTitle">Onde vamos entregar os teus mambos?</h3>
            <button class="icon-close" type="button" aria-label="Fechar" (click)="ui.closeLocation()">✕</button>
          </div>
          <p class="muted">Confirma o teu bairro em Luanda para vermos as lojas disponíveis e o tempo de entrega.</p>
          <label class="field">
            <span>Morada ou bairro</span>
            <input type="text" [value]="draft()" (input)="onInput($event)"
              placeholder="Ex.: Maianga, Talatona, Kilamba..." autocomplete="off">
          </label>
          @if (matches().length) {
            <div class="location-chips" style="margin-top:-6px">
              @for (s of matches(); track s) {
                <button type="button" (click)="draft.set(s)">📍 {{ s }}</button>
              }
            </div>
          }
          <div class="location-chips">
            @for (hood of location.neighborhoods.slice(0, 8); track hood) {
              <button type="button" [class.active]="location.address() === hood" (click)="draft.set(hood)">
                {{ hood.split(',')[0] }}
              </button>
            }
          </div>
          <div class="modal-actions">
            <button class="primary-btn" type="button" (click)="confirm()">Confirmar morada</button>
          </div>
        </div>
      </div>
    }
  `,
})
export class LocationModalComponent {
  readonly ui = inject(UiService);
  readonly location = inject(LocationService);
  private readonly catalog = inject(CatalogService);
  private readonly toast = inject(ToastService);

  readonly draft = signal(this.location.address());

  constructor() {
    effect(() => {
      if (this.ui.locationOpen()) this.draft.set(this.location.address());
    });
  }

  matches(): string[] {
    const q = this.draft().trim().toLowerCase();
    if (!q) return [];
    return this.location.neighborhoods.filter((n) => n.toLowerCase().includes(q)).slice(0, 5);
  }

  onInput(event: Event): void {
    this.draft.set((event.target as HTMLInputElement).value);
  }

  confirm(): void {
    const addr = normalizeAddress(this.draft());
    this.location.setAddress(addr);
    this.ui.closeLocation();
    this.catalog.loadCatalog({ category: this.catalog.currentCategory(), q: this.catalog.currentQuery() });
    this.toast.success('📍 Morada atualizada: ' + addr);
  }

  onBackdrop(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.ui.closeLocation();
  }
}
