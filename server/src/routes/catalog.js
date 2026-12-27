/* Catálogo público: categorias, bairros, lojas e produtos. */
import { Router } from 'express';
import {
  CATEGORIES, NEIGHBORHOODS, listStores, listProducts,
  getStoreById, serializeStore, serializeProduct
} from '../db.js';
import { HttpError, asyncHandler } from '../utils.js';

export const catalogRouter = Router();

/** GET /api/categories */
catalogRouter.get('/categories', (_req, res) => {
  res.json(CATEGORIES);
});

/** GET /api/neighborhoods (extra: autocomplete de morada do protótipo) */
catalogRouter.get('/neighborhoods', (_req, res) => {
  res.json(NEIGHBORHOODS);
});

/** GET /api/stores?category=&q=&address= */
catalogRouter.get('/stores', asyncHandler((req, res) => {
  const category = String(req.query.category || '').trim().toLowerCase();
  const q = String(req.query.q || '').trim().toLowerCase();
  const address = String(req.query.address || '').trim();

  const products = listProducts();
  const byStore = new Map();
  for (const p of products) {
    if (!byStore.has(p.store_id)) byStore.set(p.store_id, []);
    byStore.get(p.store_id).push(p);
  }

  const stores = listStores().filter((s) => {
    if (category && category !== 'todos' && s.category !== category) return false;
    if (!q) return true;
    const storeProducts = byStore.get(s.id) || [];
    return s.name.toLowerCase().includes(q) ||
      s.tag.toLowerCase().includes(q) ||
      storeProducts.some((p) =>
        p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q));
  });

  res.json(stores.map((s) => ({
    ...serializeStore(s),
    ...(address ? { servedAddress: address } : {}),
    productsCount: (byStore.get(s.id) || []).length
  })));
}));

/** GET /api/stores/:id */
catalogRouter.get('/stores/:id', asyncHandler((req, res) => {
  const store = getStoreById(req.params.id);
  if (!store) throw new HttpError(404, 'Loja não encontrada');
  res.json({
    ...serializeStore(store),
    products: listProducts({ storeId: store.id }).map(serializeProduct)
  });
}));

/** GET /api/products?storeId=&q= */
catalogRouter.get('/products', asyncHandler((req, res) => {
  const storeId = req.query.storeId ? String(req.query.storeId).trim() : null;
  if (storeId && !getStoreById(storeId)) throw new HttpError(404, 'Loja não encontrada');
  const q = req.query.q ? String(req.query.q).trim().toLowerCase() : null;
  res.json(listProducts({ storeId, query: q }).map(serializeProduct));
}));

export default catalogRouter;
