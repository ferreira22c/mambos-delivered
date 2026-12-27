/* Smoke tests da API Mambos Delivered (node --test, SQLite em memória). */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';

process.env.DATABASE_PATH = ':memory:';
process.env.JWT_SECRET = 'test-mambos-secret';
process.env.NODE_ENV = 'test';
delete process.env.STRIPE_SECRET_KEY;
delete process.env.STRIPE_PUBLISHABLE_KEY;
delete process.env.STRIPE_WEBHOOK_SECRET;

const { app } = await import('../src/index.js');
const { db, closeDb } = await import('../src/db.js');

let server;
let baseUrl;

async function api(path, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, body: json };
}

before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  closeDb();
});

test('SQLite: seed de 6 lojas, 20 produtos, FK/WAL e utilizador demo', () => {
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM stores').get().c, 6);
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM products').get().c, 20);
  assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
  const user = db.prepare('SELECT * FROM users WHERE phone = ?').get('+244923000000');
  assert.ok(user, 'utilizador demo existe');
  assert.equal(bcrypt.compareSync('mambos123', user.password_hash), true);
  assert.equal(user.wallet_balance, 25000);
});

test('health, categorias, catálogo e filtros', async () => {
  const health = await api('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.body.ok, true);
  assert.equal(health.body.stores, 6);
  assert.equal(health.body.products, 20);

  const cats = await api('/api/categories');
  assert.equal(cats.status, 200);
  assert.equal(cats.body.length, 7);
  assert.equal(cats.body[0].id, 'todos');

  const stores = await api('/api/stores');
  assert.equal(stores.status, 200);
  assert.equal(stores.body.length, 6);
  for (const s of stores.body) {
    for (const field of ['eta', 'fee', 'rating', 'tag', 'color', 'emoji', 'stripe_connect_status']) {
      assert.ok(field in s, `loja deve incluir ${field}`);
    }
    assert.equal(s.stripe_connect_status, 'not_connected');
    assert.equal(Number.isInteger(s.fee), true);
  }

  const filtered = await api('/api/stores?category=restaurantes&q=frango');
  assert.equal(filtered.status, 200);
  assert.equal(filtered.body.length, 1);
  assert.equal(filtered.body[0].id, 'kamba');

  const store = await api('/api/stores/kamba');
  assert.equal(store.status, 200);
  assert.equal(store.body.products.length, 4);
  assert.equal(store.body.products[0].price, 2800);
  assert.equal(store.body.products[0].desc.includes('piri-piri'), true);

  const products = await api('/api/products?storeId=farmacia-vida&q=protetor');
  assert.equal(products.status, 200);
  assert.equal(products.body.length, 1);
  assert.equal(products.body[0].price, 3800);
});

test('auth: OTP, me, login e recarga demo', async () => {
  const req = await api('/api/auth/request-otp', { method: 'POST', body: { phone: '923111222' } });
  assert.equal(req.status, 200);
  assert.equal(req.body.phone, '+244923111222');
  assert.match(req.body.devOtp, /^\d{6}$/);

  const bad = await api('/api/auth/verify-otp', { method: 'POST', body: { phone: '+244923111222', code: '000000' } });
  assert.equal(bad.status, 401);

  const verified = await api('/api/auth/verify-otp', {
    method: 'POST', body: { phone: '+244923111222', code: req.body.devOtp }
  });
  assert.equal(verified.status, 200);
  assert.ok(verified.body.token);
  assert.equal(verified.body.user.phone, '+244923111222');

  const me = await api('/api/auth/me', { token: verified.body.token });
  assert.equal(me.status, 200);
  assert.equal(me.body.user.id, verified.body.user.id);

  const login = await api('/api/auth/login', {
    method: 'POST', body: { phone: '+244923000000', password: 'mambos123' }
  });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.id, 'usr-demo');

  const topup = await api('/api/auth/wallet/topup-demo', {
    method: 'POST', token: login.body.token, body: { amount: 5000 }
  });
  assert.equal(topup.status, 200);
  assert.equal(topup.body.balance, 30000);
});

test('auth: registo obrigatório por email e login com email', async () => {
  const missingEmail = await api('/api/auth/register', {
    method: 'POST', body: { name: 'Ana Silva', phone: '+244923555666', password: 'password123' }
  });
  assert.equal(missingEmail.status, 400);

  const invalidEmail = await api('/api/auth/register', {
    method: 'POST', body: { name: 'Ana Silva', email: 'email-invalido', password: 'password123' }
  });
  assert.equal(invalidEmail.status, 400);

  const created = await api('/api/auth/register', {
    method: 'POST', body: { name: 'Ana Silva', email: 'Ana.Silva@Exemplo.AO', password: 'password123' }
  });
  assert.equal(created.status, 201);
  assert.ok(created.body.token);
  assert.equal(created.body.user.email, 'ana.silva@exemplo.ao');
  assert.equal(created.body.user.phone, null);

  const duplicate = await api('/api/auth/register', {
    method: 'POST', body: { name: 'Outra Ana', email: 'ana.silva@exemplo.ao', password: 'password123' }
  });
  assert.equal(duplicate.status, 409);

  const emailLogin = await api('/api/auth/login', {
    method: 'POST', body: { email: 'ana.silva@exemplo.ao', password: 'password123' }
  });
  assert.equal(emailLogin.status, 200);
  assert.equal(emailLogin.body.user.id, created.body.user.id);
});

test('encomenda: preços validados no servidor, totais e promo MAMBOS15', async () => {
  // Cliente envia price falso: deve ser ignorado (k1 = 2800, fee kamba = 500)
  const res = await api('/api/orders', {
    method: 'POST',
    body: {
      storeId: 'kamba',
      items: [{ productId: 'k1', qty: 1, price: 1 }],
      address: 'Maianga, Luanda',
      phone: '923000000',
      paymentMethod: 'cash',
      promoCode: 'MAMBOS15'
    }
  });
  assert.equal(res.status, 201);
  const o = res.body.order;
  assert.match(o.code, /^MMB-\d{6}$/);
  assert.equal(o.subtotal, 2800);
  assert.equal(o.deliveryFee, 500);
  assert.equal(o.discount, 420); // 15% de 2800
  assert.equal(o.total, 2880);
  assert.equal(o.items[0].unitPrice, 2800);

  const invalidPromo = await api('/api/orders', {
    method: 'POST',
    body: { storeId: 'kamba', items: [{ productId: 'k1', qty: 1 }], phone: '923000000', promoCode: 'INVALIDO' }
  });
  assert.equal(invalidPromo.status, 400);

  const lowPromo = await api('/api/orders', {
    method: 'POST',
    body: { storeId: 'gelados-kizomba', items: [{ productId: 'b1', qty: 1 }], phone: '923000000', promoCode: 'MAMBOS15' }
  });
  assert.equal(lowPromo.status, 201);
  assert.equal(lowPromo.body.order.discount, 0);
  assert.equal(lowPromo.body.order.total, 1250); // 900 + 350
});

test('pagamento por carteira: débito atómico e saldo insuficiente', async () => {
  const login = await api('/api/auth/login', {
    method: 'POST', body: { phone: '+244923000000', password: 'mambos123' }
  });
  const token = login.body.token;
  const beforeBalance = login.body.user.walletBalance; // 30000

  const ok = await api('/api/orders', {
    method: 'POST', token,
    body: { storeId: 'tech-mambo', items: [{ productId: 'e1', qty: 2 }], phone: '+244923000000', paymentMethod: 'wallet' }
  });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.order.total, 14000); // 6500*2 + 1000
  assert.equal(ok.body.order.paymentStatus, 'paid');

  const me = await api('/api/auth/me', { token });
  assert.equal(me.body.user.walletBalance, beforeBalance - 14000);

  const tooMuch = await api('/api/orders', {
    method: 'POST', token,
    body: { storeId: 'tech-mambo', items: [{ productId: 'e2', qty: 9 }], paymentMethod: 'wallet' }
  });
  assert.equal(tooMuch.status, 402);

  const guest = await api('/api/orders', {
    method: 'POST',
    body: { storeId: 'tech-mambo', items: [{ productId: 'e3', qty: 1 }], phone: '923000000', paymentMethod: 'wallet' }
  });
  assert.equal(guest.status, 401);
});

test('payments/config sem chave Stripe e intent 503; Multicaixa 501', async () => {
  const config = await api('/api/payments/config');
  assert.equal(config.status, 200);
  assert.deepEqual(config.body, {
    stripeEnabled: false, publishableKey: null, currency: 'aoa', connectEnabled: false
  });

  const order = await api('/api/orders', {
    method: 'POST',
    body: { storeId: 'kamba', items: [{ productId: 'k3', qty: 1 }], phone: '923000000', paymentMethod: 'stripe' }
  });
  assert.equal(order.status, 201);
  const intent = await api('/api/payments/stripe/intent', {
    method: 'POST', body: { orderCode: order.body.order.code }
  });
  assert.equal(intent.status, 503);

  const mx = await api('/api/orders', {
    method: 'POST',
    body: { storeId: 'kamba', items: [{ productId: 'k3', qty: 1 }], phone: '923000000', paymentMethod: 'multicaixa' }
  });
  assert.equal(mx.status, 501);
});

test('estado da encomenda e reembolso na carteira (parceiro)', async () => {
  const partner = await api('/api/auth/login', {
    method: 'POST', body: { phone: '+244923000001', password: 'mambos123' }
  });
  assert.equal(partner.status, 200);
  const token = partner.body.token;

  const created = await api('/api/orders', {
    method: 'POST',
    body: { storeId: 'kamba', items: [{ productId: 'k2', qty: 1 }], phone: '923000000', paymentMethod: 'cash' }
  });
  const code = created.body.order.code;

  const patched = await api(`/api/orders/${code}/status`, {
    method: 'PATCH', token, body: { status: 'out_for_delivery' }
  });
  assert.equal(patched.status, 200);
  assert.equal(patched.body.status, 'out_for_delivery');

  const refund = await api(`/api/orders/${code}/refund`, { method: 'POST', token });
  assert.equal(refund.status, 200);
  assert.equal(refund.body.order.status, 'refunded');
  assert.equal(refund.body.refund.amount, 3900); // 3400 + 500
});
