/* Painel administrativo / parceiro: gestão de encomendas, catálogo, utilizadores e pagamentos. */
import { Router } from 'express';
import {
  db, nowIso, getStoreById, getProductByIdAny, getUserById, serializeStore,
  serializeProduct, serializeUser, listOrders, creditWallet, debitWallet,
  withTransaction
} from '../db.js';
import { STORE_CATEGORIES } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { HttpError, asyncHandler } from '../utils.js';

export const adminRouter = Router();
adminRouter.use(requireAuth);

const VALID_ROLES = new Set(['customer', 'partner', 'admin']);

function scopedStoreId(req) {
  return req.user.role === 'partner' ? req.user.store_id
    : (req.query.storeId ? String(req.query.storeId) : null);
}

function assertPartnerStore(req, storeId) {
  if (req.user.role === 'partner' && req.user.store_id !== storeId) {
    throw new HttpError(403, 'Esta operação pertence a outra loja');
  }
}

function slug(value, fallback = 'item') {
  return String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || fallback;
}

function intField(value, field, { min = 0, max = 10000000 } = {}) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new HttpError(400, `${field} deve ser um inteiro entre ${min} e ${max}`);
  }
  return n;
}

/** GET /api/admin/overview — indicadores + encomendas recentes */
adminRouter.get('/overview', requireRole('partner', 'admin'), (req, res) => {
  const storeId = scopedStoreId(req);
  const where = storeId ? 'WHERE store_id = ?' : '';
  const params = storeId ? [storeId] : [];
  const orderStats = db.prepare(`
    SELECT COUNT(*) AS totalOrders,
      COALESCE(SUM(CASE WHEN status NOT IN ('cancelled','refunded') THEN total ELSE 0 END), 0) AS revenueKz,
      COALESCE(SUM(CASE WHEN status IN ('pending','confirmed') THEN 1 ELSE 0 END), 0) AS activeOrders,
      COALESCE(SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END), 0) AS deliveredOrders
    FROM orders ${where}
  `).get(...params);
  const recentOrders = listOrders({ storeId, limit: 8 });
  res.json({
    role: req.user.role,
    storeId: storeId || null,
    ...orderStats,
    stores: db.prepare('SELECT COUNT(*) AS c FROM stores').get().c,
    products: db.prepare('SELECT COUNT(*) AS c FROM products').get().c,
    users: req.user.role === 'admin' ? db.prepare('SELECT COUNT(*) AS c FROM users').get().c : undefined,
    recentOrders
  });
});

/** GET /api/admin/orders?status=&storeId= (parceiro vê só a sua loja) */
adminRouter.get('/orders', requireRole('partner', 'admin'), (req, res) => {
  res.json(listOrders({
    storeId: scopedStoreId(req),
    status: req.query.status ? String(req.query.status) : null,
    limit: req.query.limit ? Number(req.query.limit) : 200
  }));
});

/** GET /api/admin/payments (parceiro vê só pagamentos da sua loja) */
adminRouter.get('/payments', requireRole('partner', 'admin'), (req, res) => {
  const storeId = scopedStoreId(req);
  const rows = storeId
    ? db.prepare(`
        SELECT p.*, o.code AS order_code, o.store_id, o.payment_method
        FROM payments p JOIN orders o ON o.id = p.order_id
        WHERE o.store_id = ? ORDER BY p.created_at DESC LIMIT 200
      `).all(storeId)
    : db.prepare(`
        SELECT p.*, o.code AS order_code, o.store_id, o.payment_method
        FROM payments p JOIN orders o ON o.id = p.order_id
        ORDER BY p.created_at DESC LIMIT 200
      `).all();
  res.json(rows.map((r) => ({
    id: r.id, orderCode: r.order_code, storeId: r.store_id, method: r.method,
    provider: r.provider, providerPaymentId: r.provider_payment_id,
    amount: r.amount, currency: r.currency, status: r.status,
    metadata: r.metadata ? JSON.parse(r.metadata) : null,
    createdAt: r.created_at, updatedAt: r.updated_at
  })));
});

/** GET /api/admin/users (admin) */
adminRouter.get('/users', requireRole('admin'), (_req, res) => {
  const rows = db.prepare('SELECT * FROM users ORDER BY created_at DESC LIMIT 500').all();
  res.json(rows.map(serializeUser));
});

/** PATCH /api/admin/users/:id/role (admin) */
adminRouter.patch('/users/:id/role', requireRole('admin'), (req, res) => {
  const user = getUserById(String(req.params.id));
  if (!user) throw new HttpError(404, 'Utilizador não encontrado');
  const role = String(req.body?.role || user.role);
  if (!VALID_ROLES.has(role)) throw new HttpError(400, 'Papel inválido');
  const storeId = req.body?.storeId ? String(req.body.storeId).trim() : user.store_id;
  if (storeId && !getStoreById(storeId)) throw new HttpError(400, 'Loja não encontrada');
  if (role === 'partner' && !storeId) throw new HttpError(400, 'Parceiro deve estar associado a uma loja');
  db.prepare('UPDATE users SET role = ?, store_id = ?, updated_at = ? WHERE id = ?')
    .run(role, role === 'customer' || role === 'admin' ? null : storeId, nowIso(), user.id);
  res.json({ user: serializeUser(getUserById(user.id)) });
});

/** POST /api/admin/users/:id/wallet — ajuste manual de saldo (admin) */
adminRouter.post('/users/:id/wallet', requireRole('admin'), (req, res) => {
  const user = getUserById(String(req.params.id));
  if (!user) throw new HttpError(404, 'Utilizador não encontrado');
  const amount = intField(req.body?.amount, 'amount', { min: -100000, max: 1000000 });
  if (amount === 0) throw new HttpError(400, 'amount não pode ser 0');
  const reason = String(req.body?.reason || 'ajuste_admin').trim().slice(0, 120);
  const balance = withTransaction(() => amount > 0
    ? creditWallet(user.id, amount, reason)
    : debitWallet(user.id, -amount, reason));
  if (balance === false) throw new HttpError(402, 'Saldo insuficiente para este débito');
  res.json({ userId: user.id, balance, amountAdded: amount });
});

/** GET /api/admin/webhook-events (admin) */
adminRouter.get('/webhook-events', requireRole('admin'), (_req, res) => {
  res.json(db.prepare('SELECT * FROM webhook_events ORDER BY created_at DESC LIMIT 100').all());
});

/* --- Gestão de lojas --- */

adminRouter.get('/stores', requireRole('partner', 'admin'), (req, res) => {
  const storeId = scopedStoreId(req);
  const rows = storeId ? [getStoreById(storeId)].filter(Boolean) : db.prepare('SELECT * FROM stores ORDER BY rowid').all();
  res.json(rows.map(serializeStore));
});

adminRouter.post('/stores', requireRole('admin'), (req, res) => {
  const b = req.body || {};
  const name = String(b.name || '').trim();
  if (name.length < 2) throw new HttpError(400, 'Nome da loja é obrigatório');
  const category = String(b.category || 'restaurantes');
  if (!STORE_CATEGORIES.some((c) => c.id === category)) throw new HttpError(400, 'Categoria inválida');
  const id = b.id ? slug(b.id, slug(name, 'loja')) : `${slug(name, 'loja')}-${Date.now().toString(36).slice(-4)}`;
  if (getStoreById(id)) throw new HttpError(409, 'Já existe uma loja com este identificador');
  const fee = intField(b.fee ?? 500, 'fee', { min: 0, max: 100000 });
  db.prepare(`
    INSERT INTO stores (id, name, category, tag, eta, fee, rating, color, emoji, address, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, name, category, String(b.tag || '').slice(0, 40), String(b.eta || '20–30 min').slice(0, 40),
    fee, String(b.rating || '5,0').slice(0, 10), String(b.color || 'linear-gradient(135deg,#f9b233,#e69514)').slice(0, 120),
    String(b.emoji || '🏪').slice(0, 8), b.address ? String(b.address).slice(0, 200) : null, nowIso());
  res.status(201).json(serializeStore(getStoreById(id)));
});

adminRouter.patch('/stores/:id', requireRole('partner', 'admin'), (req, res) => {
  const store = getStoreById(String(req.params.id));
  if (!store) throw new HttpError(404, 'Loja não encontrada');
  assertPartnerStore(req, store.id);
  const b = req.body || {};
  const fields = ['name', 'category', 'tag', 'eta', 'fee', 'rating', 'color', 'emoji', 'address'];
  const updates = [];
  const params = [];
  for (const field of fields) {
    if (b[field] === undefined) continue;
    const value = field === 'fee' ? intField(b.fee, 'fee', { min: 0, max: 100000 })
      : field === 'category' ? (STORE_CATEGORIES.some((c) => c.id === b.category) ? b.category : null)
      : String(b[field]).slice(0, field === 'color' ? 120 : field === 'address' ? 200 : 60);
    if (field === 'category' && value === null) throw new HttpError(400, 'Categoria inválida');
    updates.push(`${field} = ?`);
    params.push(value);
  }
  if (updates.length === 0) throw new HttpError(400, 'Nenhum campo para actualizar');
  db.prepare(`UPDATE stores SET ${updates.join(', ')} WHERE id = ?`).run(...params, store.id);
  res.json(serializeStore(getStoreById(store.id)));
});

adminRouter.delete('/stores/:id', requireRole('admin'), (req, res) => {
  const store = getStoreById(String(req.params.id));
  if (!store) throw new HttpError(404, 'Loja não encontrada');
  db.prepare('DELETE FROM stores WHERE id = ?').run(store.id);
  res.json({ ok: true, id: store.id });
});

/* --- Gestão de produtos --- */

adminRouter.get('/products', requireRole('partner', 'admin'), (req, res) => {
  const storeId = scopedStoreId(req);
  const rows = storeId
    ? db.prepare('SELECT * FROM products WHERE store_id = ? ORDER BY rowid').all(storeId)
    : db.prepare('SELECT * FROM products ORDER BY rowid').all();
  res.json(rows.map(serializeProduct));
});

adminRouter.post('/products', requireRole('partner', 'admin'), (req, res) => {
  const b = req.body || {};
  const storeId = String(b.storeId || (req.user.role === 'partner' ? req.user.store_id : '')).trim();
  if (!storeId || !getStoreById(storeId)) throw new HttpError(400, 'Loja inválida');
  assertPartnerStore(req, storeId);
  const name = String(b.name || '').trim();
  if (name.length < 2) throw new HttpError(400, 'Nome do produto é obrigatório');
  const price = intField(b.price, 'price', { min: 1, max: 10000000 });
  const id = b.id ? slug(b.id, 'prod') : `${storeId.slice(0, 8)}-${Date.now().toString(36).slice(-6)}`;
  if (getProductByIdAny(id)) throw new HttpError(409, 'Já existe um produto com este identificador');
  db.prepare(`
    INSERT INTO products (id, store_id, name, description, price, emoji, available)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(id, storeId, name, String(b.desc || b.description || '').slice(0, 300),
    price, String(b.emoji || '🍽️').slice(0, 8), b.available === false ? 0 : 1);
  res.status(201).json(serializeProduct(getProductByIdAny(id)));
});

adminRouter.patch('/products/:id', requireRole('partner', 'admin'), (req, res) => {
  const product = getProductByIdAny(String(req.params.id));
  if (!product) throw new HttpError(404, 'Produto não encontrado');
  assertPartnerStore(req, product.store_id);
  const b = req.body || {};
  const updates = [];
  const params = [];
  if (b.name !== undefined) { updates.push('name = ?'); params.push(String(b.name).trim().slice(0, 120)); }
  if (b.desc !== undefined || b.description !== undefined) {
    updates.push('description = ?'); params.push(String(b.desc ?? b.description).slice(0, 300));
  }
  if (b.price !== undefined) { updates.push('price = ?'); params.push(intField(b.price, 'price', { min: 1, max: 10000000 })); }
  if (b.emoji !== undefined) { updates.push('emoji = ?'); params.push(String(b.emoji).slice(0, 8)); }
  if (b.available !== undefined) { updates.push('available = ?'); params.push(b.available ? 1 : 0); }
  if (updates.length === 0) throw new HttpError(400, 'Nenhum campo para actualizar');
  db.prepare(`UPDATE products SET ${updates.join(', ')} WHERE id = ?`).run(...params, product.id);
  res.json(serializeProduct(getProductByIdAny(product.id)));
});

adminRouter.delete('/products/:id', requireRole('partner', 'admin'), (req, res) => {
  const product = getProductByIdAny(String(req.params.id));
  if (!product) throw new HttpError(404, 'Produto não encontrado');
  assertPartnerStore(req, product.store_id);
  db.prepare('DELETE FROM products WHERE id = ?').run(product.id);
  res.json({ ok: true, id: product.id });
});

export default adminRouter;
