import { Component, inject } from '@angular/core';
import { Category } from '../models';
import { CatalogService } from '../services/catalog.service';

@Component({
  selector: 'app-categories',
  standalone: true,
  template: `
    <section class="section" id="catalog">
      <div class="section-head">
        <h2>Categorias</h2>
        <span class="section-sub">Escolhe o que te apetece hoje</span>
      </div>
      <div class="category-row">
        @for (cat of catalog.categories(); track cat.id) {
          <button class="category-chip" type="button"
            [class.active]="catalog.currentCategory() === cat.id"
            (click)="select(cat)">
            <span aria-hidden="true">{{ cat.icon }}</span>{{ cat.label }}
          </button>
        }
      </div>
    </section>
  `,
})
export class CategoriesComponent {
  readonly catalog = inject(CatalogService);

  select(cat: Category): void {
    this.catalog.currentCategory.set(cat.id);
    this.catalog.loadCatalog({ category: cat.id, q: this.catalog.currentQuery() });
  }
}
