import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { Category, Product, Store } from '../models';
import { FALLBACK_CATEGORIES, unwrapArray, unwrapObject } from '../utils';
import { ApiService } from './api.service';
import { LocationService } from './location.service';

/** Catálogo de fallback idêntico ao protótipo, usado se o backend estiver indisponível. */
export const FALLBACK_STORES: Store[] = [
  {
    id: 'kamba', name: 'Kamba Grill & Bar', category: 'restaurantes', tag: '🔥 Popular',
    eta: '20–30 min', fee: 500, rating: '4,8', color: 'linear-gradient(135deg,#e85d3f,#b43624)', emoji: '🍗',
    products: [
      { id: 'k1', name: 'Frango grelhado com funge', desc: 'Frango marinado, funge de mandioca e molho piri-piri', price: 2800, emoji: '🍗' },
      { id: 'k2', name: 'Mufete de carapau', desc: 'Carapau grelhado, banana-da-terra, inhame e feijão', price: 3400, emoji: '🐟' },
      { id: 'k3', name: 'Hambúrguer Kamba', desc: 'Carne de vaca, queijo, cebola caramelizada e batata', price: 2200, emoji: '🍔' },
      { id: 'k4', name: 'Calulu de peixe', desc: 'Receita tradicional com quiabo e batata-doce', price: 2600, emoji: '🍲' },
    ],
  },
  {
    id: 'mambos-market', name: 'Mambos Market', category: 'supermercados', tag: '⚡ 24h',
    eta: '25–40 min', fee: 600, rating: '4,7', color: 'linear-gradient(135deg,#1f9d55,#0f6b39)', emoji: '🛒',
    products: [
      { id: 'm1', name: 'Cesto de frutas frescas', desc: 'Manga, banana, papaia e ananás da época', price: 1950, emoji: '🥭' },
      { id: 'm2', name: 'Leite e café da manhã', desc: 'Leite 1L, café moído e pão francês', price: 1600, emoji: '🥐' },
      { id: 'm3', name: 'Kit arroz e óleo', desc: 'Arroz 5kg + óleo de palma 1L', price: 4900, emoji: '🍚' },
      { id: 'm4', name: 'Água mineral 6x1,5L', desc: 'Pack de água fresquinha', price: 1200, emoji: '💧' },
    ],
  },
  {
    id: 'farmacia-vida', name: 'Farmácia Vida+', category: 'farmacia', tag: '✅ Verificada',
    eta: '15–25 min', fee: 400, rating: '4,9', color: 'linear-gradient(135deg,#1f6feb,#134a9e)', emoji: '💊',
    products: [
      { id: 'f1', name: 'Paracetamol 500mg', desc: 'Caixa de 20 comprimidos', price: 450, emoji: '💊' },
      { id: 'f2', name: 'Kit primeiros socorros', desc: 'Pensos, antissético e luvas', price: 2100, emoji: '🩹' },
      { id: 'f3', name: 'Protetor solar FPS 50', desc: 'Frasco 200ml, resistente à água', price: 3800, emoji: '🧴' },
    ],
  },
  {
    id: 'gelados-kizomba', name: 'Gelados & Bebidas Kizomba', category: 'bebidas', tag: '🍧 Novo',
    eta: '15–25 min', fee: 350, rating: '4,6', color: 'linear-gradient(135deg,#a855f7,#6d28d9)', emoji: '🥤',
    products: [
      { id: 'b1', name: 'Gelado de mango artesanal', desc: 'Copo 400ml com polpa natural', price: 900, emoji: '🍨' },
      { id: 'b2', name: 'Sumo natural de tamarindo', desc: '500ml, bem fresquinho', price: 750, emoji: '🥤' },
      { id: 'b3', name: 'Cerveja gelada pack 6', desc: '6 garrafas 330ml', price: 2400, emoji: '🍺' },
    ],
  },
  {
    id: 'tech-mambo', name: 'Mambo Tech', category: 'eletronicos', tag: '🔌 Garantia',
    eta: '40–60 min', fee: 1000, rating: '4,5', color: 'linear-gradient(135deg,#0f172a,#334155)', emoji: '📱',
    products: [
      { id: 'e1', name: 'Power bank 10000mAh', desc: 'Carregamento rápido USB-C', price: 6500, emoji: '🔋' },
      { id: 'e2', name: 'Fone Bluetooth', desc: 'Cancelamento de ruído, 12h de bateria', price: 8900, emoji: '🎧' },
      { id: 'e3', name: 'Cabo USB-C reforçado', desc: '1,5m, compatível com Android e iPhone', price: 1500, emoji: '🔌' },
    ],
  },
  {
    id: 'moda-luanda', name: 'Moda Luanda Store', category: 'roupas', tag: '👟 Envio grátis +Kz 5k',
    eta: '30–50 min', fee: 500, rating: '4,7', color: 'linear-gradient(135deg,#f59e0b,#d97706)', emoji: '👕',
    products: [
      { id: 'r1', name: 'T-shirt Mambos Edition', desc: 'Algodão 100%, tamanhos S a XXL', price: 3500, emoji: '👕' },
      { id: 'r2', name: 'Boné bordado Luanda', desc: 'Ajustável, cor preta e dourada', price: 2800, emoji: '🧢' },
      { id: 'r3', name: 'Ténis urbanos', desc: 'Sola de borracha, conforto diário', price: 8900, emoji: '👟' },
    ],
  },
];

export interface AiSuggestion {
  store: Store;
  product: Product;
}

@Injectable({ providedIn: 'root' })
export class CatalogService {
  private readonly api = inject(ApiService);
  private readonly location = inject(LocationService);

  private readonly _categories = signal<Category[]>(FALLBACK_CATEGORIES);
  private readonly _stores = signal<Store[]>(FALLBACK_STORES);
  private readonly _loading = signal(false);
  private readonly _error = signal<string | null>(null);
  readonly _usingFallback = signal(false);
  readonly currentCategory = signal('todos');
  readonly currentQuery = signal('');

  readonly categories = this._categories.asReadonly();
  readonly stores = this._stores.asReadonly();
  readonly loading = this._loading.asReadonly();
  readonly error = this._error.asReadonly();
  readonly usingFallback = this._usingFallback.asReadonly();

  private normalizeStore(raw: Record<string, unknown>): Store {
    return {
      id: String(raw['id'] ?? ''),
      name: String(raw['name'] ?? 'Loja'),
      category: String(raw['category'] ?? 'outros'),
      tag: (raw['tag'] as string) || undefined,
      eta: String(raw['eta'] ?? raw['deliveryTime'] ?? '20–40 min'),
      fee: Number(raw['fee'] ?? raw['deliveryFee'] ?? 0),
      deliveryFee: Number(raw['deliveryFee'] ?? raw['fee'] ?? 0),
      rating: (raw['rating'] as string | number) ?? '4,7',
      color: (raw['color'] as string) || 'linear-gradient(135deg,#f59e0b,#d97706)',
      emoji: (raw['emoji'] as string) || '🛍️',
      address: raw['address'] as string | undefined,
      products: (raw['products'] as Product[] | undefined) || undefined,
    };
  }

  private normalizeProduct(raw: Record<string, unknown>): Product {
    return {
      id: String(raw['id'] ?? ''),
      storeId: raw['storeId'] as string | undefined,
      name: String(raw['name'] ?? 'Artigo'),
      description: (raw['description'] as string) || (raw['desc'] as string) || '',
      price: Number(raw['price'] ?? 0),
      emoji: (raw['emoji'] as string) || '🍽️',
      image: raw['image'] as string | undefined,
      available: raw['available'] !== false,
    };
  }

  async loadCatalog(params: { category?: string; q?: string } = {}): Promise<void> {
    this._loading.set(true);
    this._error.set(null);
    try {
      const [catRes, storeRes] = await Promise.all([
        firstValueFrom(this.api.categories()),
        firstValueFrom(this.api.stores({
          category: params.category && params.category !== 'todos' ? params.category : undefined,
          q: params.q || undefined,
          address: this.location.address(),
        })),
      ]);
      const cats = unwrapArray<Record<string, unknown>>(catRes, 'categories');
      if (cats.length) {
        this._categories.set(
          cats.map((c) => ({
            id: String(c['id'] ?? c['slug'] ?? ''),
            label: String(c['label'] ?? c['name'] ?? ''),
            icon: String(c['icon'] ?? '✦'),
          })),
        );
      } else {
        this._categories.set(FALLBACK_CATEGORIES);
      }
      const rawStores = unwrapArray<Record<string, unknown>>(storeRes, 'stores');
      this._stores.set(rawStores.map((s) => this.normalizeStore(s)));
      this._usingFallback.set(false);
      this.api.backendOnline.set(true);
    } catch (err) {
      const msg = this.api.errorMessage(err);
      this._error.set(msg);
      this._usingFallback.set(true);
      this.applyLocalFilter(params);
    } finally {
      this._loading.set(false);
    }
  }

  private applyLocalFilter(params: { category?: string; q?: string }): void {
    const q = (params.q || '').trim().toLowerCase();
    const cat = params.category || 'todos';
    const list = FALLBACK_STORES.filter((s) => {
      const catOk = cat === 'todos' || s.category === cat;
      const qOk = !q || s.name.toLowerCase().includes(q) ||
        (s.products || []).some((p) =>
          p.name.toLowerCase().includes(q) || (p.description || p.desc || '').toLowerCase().includes(q));
      return catOk && qOk;
    });
    this._stores.set(list);
    this._categories.set(FALLBACK_CATEGORIES);
  }

  async getStore(id: string): Promise<{ store: Store; products: Product[] }> {
    try {
      const storeRes = await firstValueFrom(this.api.store(id));
      const rawStore = unwrapObject<Record<string, unknown>>(storeRes, 'store');
      const store = this.normalizeStore(rawStore);
      let products = (rawStore['products'] as Product[] | undefined) || [];
      if (!products.length) {
        const prodRes = await firstValueFrom(this.api.products({ storeId: id }));
        products = unwrapArray<Record<string, unknown>>(prodRes, 'products').map((p) => this.normalizeProduct(p));
      } else {
        products = products.map((p) => this.normalizeProduct(p as unknown as Record<string, unknown>));
      }
      return { store, products };
    } catch (err) {
      const fallback = FALLBACK_STORES.find((s) => s.id === id);
      if (fallback) {
        this._error.set(this.api.errorMessage(err));
        this._usingFallback.set(true);
        return { store: fallback, products: fallback.products || [] };
      }
      throw new Error(this.api.errorMessage(err));
    }
  }

  aiSuggestion(): AiSuggestion | null {
    const stores = this._stores();
    const all = stores.flatMap((store) =>
      (store.products || []).map((product) => ({ store, product })),
    );
    if (!all.length) return null;
    const hour = new Date().getHours();
    if (hour < 11) {
      const breakfast = all.find((x) => /café|leite|pão|manga/i.test(x.product.name));
      if (breakfast) return breakfast;
    }
    return all[Math.floor(Math.random() * all.length)];
  }

  findFallbackStore(id: string): Store | undefined {
    return FALLBACK_STORES.find((s) => s.id === id);
  }
}
