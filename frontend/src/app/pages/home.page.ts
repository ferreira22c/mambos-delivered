import { Component, effect, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, debounceTime } from 'rxjs';
import { CategoriesComponent } from '../components/categories.component';
import { HeroComponent } from '../components/hero.component';
import { PromoStripComponent } from '../components/promo-strip.component';
import { StoreGridComponent } from '../components/store-grid.component';
import { CatalogService } from '../services/catalog.service';
import { LocationService } from '../services/location.service';

@Component({
  selector: 'app-home-page',
  standalone: true,
  imports: [HeroComponent, CategoriesComponent, StoreGridComponent, PromoStripComponent],
  template: `
    <main>
      <app-hero />
      <app-categories />
      <app-store-grid />
      <app-promo-strip />
    </main>
  `,
})
export class HomePage {
  private readonly catalog = inject(CatalogService);
  private readonly location = inject(LocationService);
  private readonly reload$ = new Subject<void>();

  constructor() {
    this.reload$.pipe(debounceTime(180), takeUntilDestroyed()).subscribe(() => {
      this.catalog.loadCatalog({
        category: this.catalog.currentCategory(),
        q: this.catalog.currentQuery(),
      });
    });
    effect(() => {
      this.catalog.currentCategory();
      this.catalog.currentQuery();
      this.location.address();
      this.reload$.next();
    });
  }
}
