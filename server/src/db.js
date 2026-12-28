/* Base de dados SQLite (node:sqlite / DatabaseSync) e seed do catálogo Mambos Delivered.
 * Dados copiados exactamente do protótipo app.js (preços em Kz inteiros, AOA).
 */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomInt, randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';

const SERVER_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const CATEGORIES = [
  { id: 'todos', label: 'Tudo', icon: '✦' },
  { id: 'restaurantes', label: 'Restaurantes', icon: '🍔' },
  { id: 'supermercados', label: 'Supermercados', icon: '🛒' },
  { id: 'farmacia', label: 'Farmácia', icon: '💊' },
  { id: 'bebidas', label: 'Bebidas', icon: '🥤' },
  { id: 'eletronicos', label: 'Eletrónicos', icon: '📱' },
  { id: 'roupas', label: 'Roupas', icon: '👕' }
];

export const NEIGHBORHOODS = [
  'Maianga, Luanda', 'Talatona, Luanda', 'Kilamba, Luanda', 'Ingombota, Luanda',
  'Samba, Luanda', 'Rangel, Luanda', 'Cazenga, Luanda', 'Viana, Luanda',
  'Belas, Luanda', 'Cacuaco, Luanda', 'Sambizanga, Luanda', 'Maculusso, Luanda'
];

export const STORE_CATEGORIES = CATEGORIES.filter((c) => c.id !== 'todos');

export const SEED_STORES = [
  {
    id: 'kamba', name: 'Kamba Grill & Bar', category: 'restaurantes', tag: '🔥 Popular',
    eta: '20–30 min', fee: 500, rating: '4,8', color: 'linear-gradient(135deg,#e85d3f,#b43624)', emoji: '🍗',
    products: [
      { id: 'k1', name: 'Frango grelhado com funge', desc: 'Frango marinado, funge de mandioca e molho piri-piri', price: 2800, emoji: '🍗' },
      { id: 'k2', name: 'Mufete de carapau', desc: 'Carapau grelhado, banana-da-terra, inhame e feijão', price: 3400, emoji: '🐟' },
      { id: 'k3', name: 'Hambúrguer Kamba', desc: 'Carne de vaca, queijo, cebola caramelizada e batata', price: 2200, emoji: '🍔' },
      { id: 'k4', name: 'Calulu de peixe', desc: 'Receita tradicional com quiabo e batata-doce', price: 2600, emoji: '🍲' }
    ]
  },
  {
    id: 'mambos-market', name: 'Mambos Market', category: 'supermercados', tag: '⚡ 24h',
    eta: '25–40 min', fee: 600, rating: '4,7', color: 'linear-gradient(135deg,#1f9d55,#0f6b39)', emoji: '🛒',
    products: [
      { id: 'm1', name: 'Cesto de frutas frescas', desc: 'Manga, banana, papaia e ananás da época', price: 1950, emoji: '🥭' },
      { id: 'm2', name: 'Leite e café da manhã', desc: 'Leite 1L, café moído e pão francês', price: 1600, emoji: '🥐' },
      { id: 'm3', name: 'Kit arroz e óleo', desc: 'Arroz 5kg + óleo de palma 1L', price: 4900, emoji: '🍚' },
      { id: 'm4', name: 'Água mineral 6x1,5L', desc: 'Pack de água fresquinha', price: 1200, emoji: '💧' }
    ]
  },
  {
    id: 'farmacia-vida', name: 'Farmácia Vida+', category: 'farmacia', tag: '✅ Verificada',
    eta: '15–25 min', fee: 400, rating: '4,9', color: 'linear-gradient(135deg,#1f6feb,#134a9e)', emoji: '💊',
    products: [
      { id: 'f1', name: 'Paracetamol 500mg', desc: 'Caixa de 20 comprimidos', price: 450, emoji: '💊' },
      { id: 'f2', name: 'Kit primeiros socorros', desc: 'Pensos, antissético e luvas', price: 2100, emoji: '🩹' },
      { id: 'f3', name: 'Protetor solar FPS 50', desc: 'Frasco 200ml, resistente à água', price: 3800, emoji: '🧴' }
    ]
  },
  {
    id: 'gelados-kizomba', name: 'Gelados & Bebidas Kizomba', category: 'bebidas', tag: '🍧 Novo',
    eta: '15–25 min', fee: 350, rating: '4,6', color: 'linear-gradient(135deg,#a855f7,#6d28d9)', emoji: '🥤',
    products: [
      { id: 'b1', name: 'Gelado de mango artesanal', desc: 'Copo 400ml com polpa natural', price: 900, emoji: '🍨' },
      { id: 'b2', name: 'Sumo natural de tamarindo', desc: '500ml, bem fresquinho', price: 750, emoji: '🥤' },
      { id: 'b3', name: 'Cerveja gelada pack 6', desc: '6 garrafas 330ml', price: 2400, emoji: '🍺' }
    ]
  },
  {
    id: 'tech-mambo', name: 'Mambo Tech', category: 'eletronicos', tag: '🔌 Garantia',
    eta: '40–60 min', fee: 1000, rating: '4,5', color: 'linear-gradient(135deg,#0f172a,#334155)', emoji: '📱',
    products: [
      { id: 'e1', name: 'Power bank 10000mAh', desc: 'Carregamento rápido USB-C', price: 6500, emoji: '🔋' },
      { id: 'e2', name: 'Fone Bluetooth', desc: 'Cancelamento de ruído, 12h de bateria', price: 8900, emoji: '🎧' },
      { id: 'e3', name: 'Cabo USB-C reforçado', desc: '1,5m, compatível com Android e iPhone', price: 1500, emoji: '🔌' }
    ]
  },
  {
    id: 'moda-luanda', name: 'Moda Luanda Store', category: 'roupas', tag: '👟 Envio grátis +Kz 5k',
    eta: '30–50 min', fee: 500, rating: '4,7', color: 'linear-gradient(135deg,#f59e0b,#d97706)', emoji: '👕',
    products: [
      { id: 'r1', name: 'T-shirt Mambos Edition', desc: 'Algodão 100%, tamanhos S a XXL', price: 3500, emoji: '👕' },
      { id: 'r2', name: 'Boné bordado Luanda', desc: 'Ajustável, cor preta e dourada', price: 2800, emoji: '🧢' },
      { id: 'r3', name: 'Ténis urbanos', desc: 'Sola de borracha, conforto diário', price: 8900, emoji: '👟' }
    ]
  }
];

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT UNIQUE,
  email TEXT UNIQUE,
  password_hash TEXT,
  google_id TEXT UNIQUE,
  role TEXT NOT NULL DEFAULT 'customer',
  wallet_balance INTEGER NOT NULL DEFAULT 0,
  store_id TEXT,
  stripe_customer_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS otp_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  phone TEXT NOT NULL,
  code TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_otp_phone ON otp_codes(phone, used, expires_at);

CREATE TABLE IF NOT EXISTS stores (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  tag TEXT NOT NULL DEFAULT '',
  eta TEXT NOT NULL DEFAULT '',
  fee INTEGER NOT NULL DEFAULT 0,
  rating TEXT NOT NULL DEFAULT '5,0',
  color TEXT NOT NULL DEFAULT '',
  emoji TEXT NOT NULL DEFAULT '',
  address TEXT,
  stripe_account_id TEXT,
  stripe_connect_status TEXT NOT NULL DEFAULT 'not_connected',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price INTEGER NOT NULL,
  emoji TEXT NOT NULL DEFAULT '',
  available INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_products_store ON products(store_id);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  user_id TEXT REFERENCES users(id),
  store_id TEXT NOT NULL REFERENCES stores(id),
  address TEXT NOT NULL,
  phone TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  payment_method TEXT NOT NULL,
  payment_status TEXT NOT NULL DEFAULT 'pending',
  status TEXT NOT NULL DEFAULT 'pending',
  subtotal INTEGER NOT NULL,
  delivery_fee INTEGER NOT NULL,
  discount INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL,
  promo_code TEXT,
  stripe_payment_intent_id TEXT,
  stripe_charge_id TEXT,
  refund_amount INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_orders_store ON orders(store_id, created_at);
CREATE INDEX IF NOT EXISTS idx_orders_intent ON orders(stripe_payment_intent_id);

CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id),
  name TEXT NOT NULL,
  emoji TEXT NOT NULL DEFAULT '',
  unit_price INTEGER NOT NULL,
  qty INTEGER NOT NULL,
  line_total INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  method TEXT NOT NULL,
  provider TEXT,
  provider_payment_id TEXT,
  amount INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'AOA',
  status TEXT NOT NULL,
  metadata TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_payments_order ON payments(order_id);
CREATE INDEX IF NOT EXISTS idx_payments_provider ON payments(provider_payment_id);

CREATE TABLE IF NOT EXISTS webhook_events (
  event_id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_addresses (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT 'Casa',
  address TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_addresses_user ON user_addresses(user_id);

CREATE TABLE IF NOT EXISTS wallet_transactions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  order_code TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_wallet_tx_user ON wallet_transactions(user_id, created_at);
`;

function resolveDatabasePath() {
  const configured = process.env.DATABASE_PATH || './data/mambos.db';
  if (configured === ':memory:') return configured;
  return isAbsolute(configured) ? configured : resolve(SERVER_DIR, configured);
}

export function nowIso() {
  return new Date().toISOString();
}

export function generateOrderCode() {
  return `MMB-${randomInt(100000, 1000000)}`;
}

export function withTransaction(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch { /* ignore rollback error */ }
    throw err;
  }
}

function isProduction() {
  return process.env.NODE_ENV === 'production';
}

function normalizeAdminPhone(raw) {
  if (!raw) return null;
  let digits = String(raw).replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) digits = digits.slice(1);
  if (digits.startsWith('244') && digits.length === 12) digits = digits.slice(3);
  if (!/^9\d{8}$/.test(digits)) return null;
  return `+244${digits}`;
}

/**
 * Em produção não existem contas demo com palavra-passe conhecida.
 * O primeiro administrador é criado a partir de ADMIN_EMAIL/ADMIN_PHONE + ADMIN_PASSWORD.
 */
function ensureEnvAdmin(database) {
  const existingAdmin = database.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get();
  if (existingAdmin) return;

  const email = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase() || null;
  const rawPhone = String(process.env.ADMIN_PHONE || '').trim();
  const phone = rawPhone ? normalizeAdminPhone(rawPhone) : null;
  const password = String(process.env.ADMIN_PASSWORD || '');
  const name = String(process.env.ADMIN_NAME || 'Administrador Mambos').trim() || 'Administrador Mambos';

  if ((!email && !phone) || password.length < 8) {
    console.warn('[db] Sem conta admin: define ADMIN_EMAIL (ou ADMIN_PHONE) e ADMIN_PASSWORD (mín. 8 caracteres) para criar o administrador em produção.');
    return;
  }
  if (rawPhone && !phone) {
    console.warn('[db] ADMIN_PHONE inválido (formato angolano +2449XXXXXXXX). Conta admin não criada.');
    return;
  }

  const ts = nowIso();
  const hash = bcrypt.hashSync(password, 10);
  const byEmail = email ? database.prepare('SELECT id FROM users WHERE email = ?').get(email) : null;
  const byPhone = phone ? database.prepare('SELECT id FROM users WHERE phone = ?').get(phone) : null;
  const existingId = (byEmail && byEmail.id) || (byPhone && byPhone.id);
  if (existingId) {
    database.prepare("UPDATE users SET role = 'admin', password_hash = ?, updated_at = ? WHERE id = ?").run(hash, ts, existingId);
    console.log('[db] Utilizador existente promovido a administrador a partir de ADMIN_*.');
    return;
  }

  database.prepare(`
    INSERT INTO users (id, name, phone, email, password_hash, role, wallet_balance, store_id, created_at, updated_at)
    VALUES ('usr-admin', ?, ?, ?, ?, 'admin', 0, NULL, ?, ?)
  `).run(name, phone, email, hash, ts, ts);
  console.log('[db] Conta administrador criada a partir de ADMIN_*.');
}

function seedDatabase(database) {
  const existing = database.prepare('SELECT COUNT(*) AS count FROM stores').get();
  if (existing.count > 0) {
    if (isProduction()) {
      ensureEnvAdmin(database);
      return;
    }
    // Garante conta admin em bases de dados já existentes (não destrutivo).
    const ts = nowIso();
    const hash = bcrypt.hashSync('mambos123', 10);
    database.prepare(`
      INSERT OR IGNORE INTO users
        (id, name, phone, email, password_hash, role, wallet_balance, store_id, created_at, updated_at)
      VALUES ('usr-admin-demo', 'Administrador Mambos', '+244900000000', 'admin@mambos.ao', ?, 'admin', 0, NULL, ?, ?)
    `).run(hash, ts, ts);
    return;
  }

  const ts = nowIso();
  const insertStore = database.prepare(`
    INSERT OR IGNORE INTO stores
      (id, name, category, tag, eta, fee, rating, color, emoji, stripe_connect_status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'not_connected', ?)
  `);
  const insertProduct = database.prepare(`
    INSERT OR IGNORE INTO products (id, store_id, name, description, price, emoji, available)
    VALUES (?, ?, ?, ?, ?, ?, 1)
  `);

  withTransaction(() => {
    for (const s of SEED_STORES) {
      insertStore.run(s.id, s.name, s.category, s.tag, s.eta, s.fee, s.rating, s.color, s.emoji, ts);
      for (const p of s.products) {
        insertProduct.run(p.id, s.id, p.name, p.desc, p.price, p.emoji);
      }
    }

    // Contas de demonstração apenas fora de produção.
    if (!isProduction()) {
      // Utilizador de demonstração: +244923000000 / mambos123
      const hash = bcrypt.hashSync('mambos123', 10);
      database.prepare(`
        INSERT OR IGNORE INTO users
          (id, name, phone, email, password_hash, role, wallet_balance, store_id, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'customer', 25000, NULL, ?, ?)
      `).run('usr-demo', 'Cliente Demo', '+244923000000', 'demo@mambos.ao', hash, ts, ts);

      // Parceiro de demonstração para testar Stripe Connect: +244923000001 / mambos123
      database.prepare(`
        INSERT OR IGNORE INTO users
          (id, name, phone, email, password_hash, role, wallet_balance, store_id, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'partner', 0, 'kamba', ?, ?)
      `).run('usr-partner-demo', 'Parceiro Kamba', '+244923000001', 'kamba@mambos.ao', hash, ts, ts);

      // Administrador de demonstração: +244900000000 / mambos123
      database.prepare(`
        INSERT OR IGNORE INTO users
          (id, name, phone, email, password_hash, role, wallet_balance, store_id, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'admin', 0, NULL, ?, ?)
      `).run('usr-admin-demo', 'Administrador Mambos', '+244900000000', 'admin@mambos.ao', hash, ts, ts);
    }
  });

  if (isProduction()) ensureEnvAdmin(database);
}

function ensureColumn(database, table, column, definition) {
  const columns = database.prepare(`PRAGMA table_info(${table})`).all();
  if (!columns.some((c) => c.name === column)) {
    database.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export function initDb() {
  const path = resolveDatabasePath();
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const database = new DatabaseSync(path);
  database.exec('PRAGMA foreign_keys = ON');
  database.exec('PRAGMA journal_mode = WAL');
  database.exec('PRAGMA busy_timeout = 5000');
  database.exec(SCHEMA);
  // Migração não destrutiva para bases de dados já existentes.
  ensureColumn(database, 'users', 'stripe_customer_id', 'TEXT');
  db = database;
  seedDatabase(database);
  return database;
}

export let db = null;
initDb();

export function closeDb() {
  if (db) {
    db.close();
    db = null;
  }
}

/* --- Serializadores --- */

export function serializeUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    email: row.email,
    role: row.role,
    walletBalance: row.wallet_balance,
    storeId: row.store_id,
    createdAt: row.created_at
  };
}

export function serializeStore(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    tag: row.tag,
    eta: row.eta,
    fee: row.fee,
    rating: row.rating,
    color: row.color,
    emoji: row.emoji,
    address: row.address,
    stripe_connect_status: row.stripe_connect_status,
    stripeEnabled: Boolean(row.stripe_account_id)
  };
}

export function serializeProduct(row) {
  if (!row) return null;
  return {
    id: row.id,
    storeId: row.store_id,
    name: row.name,
    desc: row.description,
    price: row.price,
    emoji: row.emoji,
    available: Boolean(row.available)
  };
}

export function serializeOrder(row, items = []) {
  if (!row) return null;
  return {
    id: row.id,
    code: row.code,
    userId: row.user_id,
    storeId: row.store_id,
    address: row.address,
    phone: row.phone,
    notes: row.notes,
    paymentMethod: row.payment_method,
    paymentStatus: row.payment_status,
    status: row.status,
    subtotal: row.subtotal,
    deliveryFee: row.delivery_fee,
    discount: row.discount,
    total: row.total,
    promoCode: row.promo_code,
    stripePaymentIntentId: row.stripe_payment_intent_id,
    refundAmount: row.refund_amount,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    items
  };
}

/* --- Helpers de acesso a dados --- */

export function getUserById(id) {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) || null;
}

export function getUserByPhone(phone) {
  return db.prepare('SELECT * FROM users WHERE phone = ?').get(phone) || null;
}

export function getUserByEmail(email) {
  return db.prepare('SELECT * FROM users WHERE lower(email) = lower(?)').get(email) || null;
}

export function getUserByGoogleId(googleId) {
  return db.prepare('SELECT * FROM users WHERE google_id = ?').get(googleId) || null;
}

export function getStoreById(id) {
  return db.prepare('SELECT * FROM stores WHERE id = ?').get(id) || null;
}

export function listStores() {
  return db.prepare('SELECT * FROM stores ORDER BY rowid').all();
}

export function listProducts({ storeId = null, query = null, includeUnavailable = false } = {}) {
  let sql = includeUnavailable ? 'SELECT * FROM products WHERE 1=1' : 'SELECT * FROM products WHERE available = 1';
  const params = [];
  if (storeId) {
    sql += ' AND store_id = ?';
    params.push(storeId);
  }
  if (query) {
    sql += ' AND (lower(name) LIKE ? OR lower(description) LIKE ?)';
    const like = `%${query.toLowerCase()}%`;
    params.push(like, like);
  }
  sql += ' ORDER BY rowid';
  return db.prepare(sql).all(...params);
}

export function getProductById(id) {
  return db.prepare('SELECT * FROM products WHERE id = ? AND available = 1').get(id) || null;
}

export function getProductByIdAny(id) {
  return db.prepare('SELECT * FROM products WHERE id = ?').get(id) || null;
}

export function getOrderByCode(code) {
  return db.prepare('SELECT * FROM orders WHERE code = ?').get(code) || null;
}

export function getOrderById(id) {
  return db.prepare('SELECT * FROM orders WHERE id = ?').get(id) || null;
}

export function listOrders({ userId = null, phone = null, storeId = null, status = null, limit = 200 } = {}) {
  let sql = 'SELECT * FROM orders WHERE 1=1';
  const params = [];
  if (storeId) { sql += ' AND store_id = ?'; params.push(storeId); }
  if (userId && phone) { sql += ' AND (user_id = ? OR phone = ?)'; params.push(userId, phone); }
  else if (userId) { sql += ' AND user_id = ?'; params.push(userId); }
  else if (phone) { sql += ' AND phone = ?'; params.push(phone); }
  if (status) { sql += ' AND status = ?'; params.push(status); }
  sql += ' ORDER BY created_at DESC LIMIT ?';
  params.push(Math.max(1, Math.min(500, Number(limit) || 200)));
  return db.prepare(sql).all(...params).map(hydrateOrder);
}

export function getOrderItems(orderId) {
  return db.prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id').all(orderId).map((r) => ({
    productId: r.product_id,
    name: r.name,
    emoji: r.emoji,
    unitPrice: r.unit_price,
    qty: r.qty,
    lineTotal: r.line_total
  }));
}

export function hydrateOrder(order) {
  return order ? serializeOrder(order, getOrderItems(order.id)) : null;
}

export function listOrdersByUser(userId, phone = null) {
  const rows = phone
    ? db.prepare('SELECT * FROM orders WHERE user_id = ? OR phone = ? ORDER BY created_at DESC').all(userId, phone)
    : db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC').all(userId);
  return rows.map(hydrateOrder);
}

export function insertPayment({ orderId, method, provider = null, providerPaymentId = null, amount, currency = 'AOA', status, metadata = null }) {
  const ts = nowIso();
  const id = randomUUID();
  db.prepare(`
    INSERT INTO payments (id, order_id, method, provider, provider_payment_id, amount, currency, status, metadata, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, orderId, method, provider, providerPaymentId, amount, currency, status, metadata ? JSON.stringify(metadata) : null, ts, ts);
  return db.prepare('SELECT * FROM payments WHERE id = ?').get(id);
}

export function getPaymentByOrder(orderId) {
  return db.prepare('SELECT * FROM payments WHERE order_id = ? ORDER BY created_at DESC LIMIT 1').get(orderId) || null;
}

export function updatePaymentStatus(paymentId, status, providerPaymentId = null) {
  db.prepare('UPDATE payments SET status = ?, provider_payment_id = COALESCE(?, provider_payment_id), updated_at = ? WHERE id = ?')
    .run(status, providerPaymentId, nowIso(), paymentId);
}

function logWalletTx(userId, amount, balanceAfter, reason = '', orderCode = null) {
  db.prepare(`
    INSERT INTO wallet_transactions (id, user_id, amount, balance_after, reason, order_code, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(randomUUID(), userId, amount, balanceAfter, reason || '', orderCode, nowIso());
}

export function creditWallet(userId, amount, reason = null, orderCode = null) {
  db.prepare('UPDATE users SET wallet_balance = wallet_balance + ?, updated_at = ? WHERE id = ?')
    .run(amount, nowIso(), userId);
  const balance = getUserById(userId).wallet_balance;
  logWalletTx(userId, amount, balance, reason, orderCode);
  return balance;
}

export function debitWallet(userId, amount, reason = 'compra', orderCode = null) {
  const result = db.prepare('UPDATE users SET wallet_balance = wallet_balance - ?, updated_at = ? WHERE id = ? AND wallet_balance >= ?')
    .run(amount, nowIso(), userId, amount);
  if (result.changes === 0) return false;
  const balance = getUserById(userId).wallet_balance;
  logWalletTx(userId, -amount, balance, reason, orderCode);
  return balance;
}

/**
 * Credita uma recarga de carteira paga por Stripe, uma única vez por PaymentIntent.
 * O chamador deve envolver a chamada numa transacção (withTransaction) para garantir atomicidade.
 */
export function creditWalletTopupTx(userId, amountKz, paymentIntentId, label = 'Recarga via cartão (Stripe)') {
  // O ID do PaymentIntent fica em order_code (os códigos de encomenda começam por MMB-, logo não colidem).
  const already = db.prepare('SELECT 1 FROM wallet_transactions WHERE order_code = ? LIMIT 1').get(paymentIntentId);
  if (already) {
    const user = getUserById(userId);
    return { credited: false, balance: user ? user.wallet_balance : null };
  }
  const balance = creditWallet(userId, amountKz, label, paymentIntentId);
  return { credited: true, balance };
}

export function listWalletTransactions(userId, limit = 100) {
  return db.prepare(`
    SELECT amount, balance_after, reason, order_code, created_at
    FROM wallet_transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT ?
  `).all(userId, Math.max(1, Math.min(500, Number(limit) || 100))).map((r) => ({
    amount: r.amount,
    balanceAfter: r.balance_after,
    reason: r.reason,
    orderCode: r.order_code,
    createdAt: r.created_at
  }));
}

export function listAddresses(userId) {
  return db.prepare('SELECT * FROM user_addresses WHERE user_id = ? ORDER BY is_default DESC, created_at DESC')
    .all(userId).map((r) => ({
      id: r.id, label: r.label, address: r.address, isDefault: Boolean(r.is_default), createdAt: r.created_at
    }));
}

/** Devolve true se o evento ainda não foi processado (e regista-o atomicamente). */
export function claimWebhookEvent(eventId, type = '') {
  const existing = db.prepare('SELECT 1 FROM webhook_events WHERE event_id = ?').get(eventId);
  if (existing) return false;
  db.prepare('INSERT INTO webhook_events (event_id, type, created_at) VALUES (?, ?, ?)')
    .run(eventId, type, nowIso());
  return true;
}
