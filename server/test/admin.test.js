/* Testes do painel admin/parceiro, perfil do cliente, moradas e carteira. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_PATH = ':memory:';
process.env.JWT_SECRET = 'test-mambos-secret';
process.env.NODE_ENV = 'test';
delete process.env.STRIPE_SECRET_KEY;

const { app } = await import('../src/index.js');
const { closeDb } = await import('../src/db.js');

let server;
let baseUrl;

async function api(path, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method, headers, body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, body: json };
}

async function login(phone) {
  const r = await api('/api/auth/login', {
    method: 'POST', body: { phone, password: 'mambos123' }
  });
  assert.equal(r.status, 200, `login ${phone}`);
  return r.body;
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

test('conta admin semeada e recusa de acesso por cliente', async () => {
  const admin = await login('+244900000000');
  assert.equal(admin.user.role, 'admin');
  const client = await login('+244923000000');
  const denied = await api('/api/admin/overview', { token: client.token });
  assert.equal(denied.status, 403);
  const ok = await api('/api/admin/overview', { token: admin.token });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.role, 'admin');
  assert.equal(ok.body.stores, 6);
  assert.equal(ok.body.users, 3);
});

test('cliente: editar perfil, moradas guardadas e histórico da carteira', async () => {
  const client = await login('+244923000000');
  const token = client.token;

  const updated = await api('/api/auth/me', {
    method: 'PATCH', token, body: { name: 'Cliente Mambos', email: 'cliente@mambos.ao' }
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.user.name, 'Cliente Mambos');

  const addr = await api('/api/auth/addresses', {
    method: 'POST', token, body: { label: 'Casa', address: 'Maianga, Rua 21 de Janeiro', isDefault: true }
  });
  assert.equal(addr.status, 201);
  assert.equal(addr.body.length, 1);
  assert.equal(addr.body[0].isDefault, true);

  const list = await api('/api/auth/addresses', { token });
  assert.equal(list.body.length, 1);

  const del = await api(`/api/auth/addresses/${addr.body[0].id}`, { method: 'DELETE', token });
  assert.equal(del.status, 200);
  assert.equal(del.body.length, 0);

  const tx = await api('/api/auth/wallet/transactions', { token });
  assert.equal(tx.status, 200);
  assert.equal(Array.isArray(tx.body), true);

  const order = await api('/api/orders', {
    method: 'POST', token,
    body: { storeId: 'kamba', items: [{ productId: 'k1', qty: 1 }], address: 'Maianga', paymentMethod: 'wallet' }
  });
  assert.equal(order.status, 201);
  const tx2 = await api('/api/auth/wallet/transactions', { token });
  assert.equal(tx2.body[0].amount, -3300);
  assert.equal(tx2.body[0].orderCode, order.body.order.code);
});

test('cliente pode cancelar encomenda ainda não preparada', async () => {
  const client = await login('+244923000000');
  const created = await api('/api/orders', {
    method: 'POST', token: client.token,
    body: { storeId: 'kamba', items: [{ productId: 'k3', qty: 1 }], address: 'Maianga', paymentMethod: 'cash' }
  });
  assert.equal(created.status, 201);
  const cancelled = await api(`/api/orders/${created.body.order.code}/cancel`, {
    method: 'POST', token: client.token
  });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.status, 'cancelled');
});

test('parceiro: encomendas/pagamentos da loja e isolamento entre lojas', async () => {
  const partner = await login('+244923000001');
  const token = partner.token;
  const orders = await api('/api/orders/store', { token });
  assert.equal(orders.status, 200);
  assert.ok(orders.body.every((o) => o.storeId === 'kamba'));

  const payments = await api('/api/admin/payments', { token });
  assert.equal(payments.status, 200);
  assert.ok(payments.body.every((p) => p.storeId === 'kamba'));

  const forbidden = await api('/api/admin/products', {
    method: 'POST', token, body: { storeId: 'mambos-market', name: 'Teste', price: 100 }
  });
  assert.equal(forbidden.status, 403);

  const product = await api('/api/admin/products', {
    method: 'POST', token, body: { name: 'Sopa do dia', price: 1200, emoji: '🍲' }
  });
  assert.equal(product.status, 201);
  assert.equal(product.body.storeId, 'kamba');

  const edit = await api(`/api/admin/products/${product.body.id}`, {
    method: 'PATCH', token, body: { price: 1350, available: false }
  });
  assert.equal(edit.status, 200);
  assert.equal(edit.body.price, 1350);
  assert.equal(edit.body.available, false);

  const storeEdit = await api('/api/admin/stores/kamba', {
    method: 'PATCH', token, body: { eta: '15–25 min' }
  });
  assert.equal(storeEdit.status, 200);
  assert.equal(storeEdit.body.eta, '15–25 min');
});

test('admin: CRUD de lojas/produtos, utilizadores, carteira e webhooks', async () => {
  const admin = await login('+244900000000');
  const token = admin.token;

  const store = await api('/api/admin/stores', {
    method: 'POST', token,
    body: { name: 'Mambos Express', category: 'supermercados', fee: 300, eta: '10–20 min' }
  });
  assert.equal(store.status, 201);

  const product = await api('/api/admin/products', {
    method: 'POST', token,
    body: { storeId: store.body.id, name: 'Água 1,5L', price: 350 }
  });
  assert.equal(product.status, 201);

  const catalog = await api(`/api/stores/${store.body.id}`);
  assert.equal(catalog.status, 200);
  assert.equal(catalog.body.products.length, 1);

  const users = await api('/api/admin/users', { token });
  assert.equal(users.status, 200);
  assert.equal(users.body.length, 3);
  assert.ok(users.body.every((u) => !('password_hash' in u)));

  const role = await api(`/api/admin/users/${users.body.find((u) => u.phone === '+244923111222')?.id || users.body[0].id}/role`, {
    method: 'PATCH', token, body: { role: 'partner', storeId: store.body.id }
  });
  assert.equal(role.status, 200);
  assert.equal(role.body.user.role, 'partner');

  const wallet = await api(`/api/admin/users/usr-demo/wallet`, {
    method: 'POST', token, body: { amount: -1000, reason: 'ajuste_teste' }
  });
  assert.equal(wallet.status, 200);
  assert.ok(wallet.body.balance < 25000);

  const events = await api('/api/admin/webhook-events', { token });
  assert.equal(events.status, 200);
  assert.equal(Array.isArray(events.body), true);

  const delProduct = await api(`/api/admin/products/${product.body.id}`, { method: 'DELETE', token });
  assert.equal(delProduct.status, 200);
  const delStore = await api(`/api/admin/stores/${store.body.id}`, { method: 'DELETE', token });
  assert.equal(delStore.status, 200);
});
