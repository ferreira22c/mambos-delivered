/* Testes do webhook Stripe assinado (raw body antes de express.json) e idempotência. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';

process.env.DATABASE_PATH = ':memory:';
process.env.JWT_SECRET = 'test-mambos-secret';
process.env.NODE_ENV = 'test';
process.env.STRIPE_SECRET_KEY = 'sk_test_dummy_key_for_webhook_verification';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_secret';

const { app } = await import('../src/index.js');
const { db, closeDb } = await import('../src/db.js');

let server;
let baseUrl;
let orderCode;
let orderTotal;

function stripeSignature(rawBody) {
  const t = Math.floor(Date.now() / 1000);
  const v1 = createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET).update(`${t}.${rawBody}`).digest('hex');
  return `t=${t},v1=${v1}`;
}

async function postWebhook(event) {
  const rawBody = JSON.stringify(event);
  const res = await fetch(`${baseUrl}/api/webhooks/stripe`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'stripe-signature': stripeSignature(rawBody) },
    body: rawBody
  });
  return { status: res.status, body: await res.json() };
}

before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  const res = await fetch(`${baseUrl}/api/orders`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      storeId: 'kamba',
      items: [{ productId: 'k1', qty: 1 }],
      phone: '923000000',
      paymentMethod: 'stripe'
    })
  });
  assert.equal(res.status, 201);
  const created = await res.json();
  orderCode = created.order.code;
  orderTotal = created.order.total;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  closeDb();
});

function eventPayload(type, id, object) {
  return { id, object: 'event', type, data: { object } };
}

test('webhook: assinatura inválida -> 400', async () => {
  const rawBody = JSON.stringify(eventPayload('payment_intent.succeeded', 'evt_bad', { id: 'pi_1' }));
  const res = await fetch(`${baseUrl}/api/webhooks/stripe`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'stripe-signature': 't=1,v1=deadbeef' },
    body: rawBody
  });
  assert.equal(res.status, 400);
});

test('webhook: payment_intent.succeeded actualiza encomenda e é idempotente', async () => {
  const evt = eventPayload('payment_intent.succeeded', 'evt_success_1', {
    id: 'pi_test_1', object: 'payment_intent', amount: orderTotal * 100, currency: 'aoa',
    metadata: { orderCode }
  });
  const first = await postWebhook(evt);
  assert.equal(first.status, 200);
  assert.equal(first.body.received, true);
  assert.equal(first.body.duplicate, undefined);

  const order = await (await fetch(`${baseUrl}/api/orders/${orderCode}?phone=923000000`)).json();
  assert.equal(order.paymentStatus, 'paid');
  assert.equal(order.status, 'confirmed');
  assert.equal(order.stripePaymentIntentId, 'pi_test_1');

  const second = await postWebhook(evt);
  assert.equal(second.status, 200);
  assert.equal(second.body.duplicate, true);
});

test('webhook: account.updated activa o estado Connect da loja', async () => {
  db.prepare("UPDATE stores SET stripe_account_id = 'acct_test_store', stripe_connect_status = 'pending' WHERE id = 'kamba'").run();
  const evt = eventPayload('account.updated', 'evt_account_1', {
    id: 'acct_test_store', object: 'account',
    charges_enabled: true, payouts_enabled: true, details_submitted: true
  });
  const res = await postWebhook(evt);
  assert.equal(res.status, 200);
  assert.equal(res.body.storeId, 'kamba');
  assert.equal(res.body.status, 'active');
  const stores = await (await fetch(`${baseUrl}/api/stores`)).json();
  const kamba = stores.find((s) => s.id === 'kamba');
  assert.equal(kamba.stripe_connect_status, 'active');
});

test('webhook: charge.refunded marca reembolso', async () => {
  const evt = eventPayload('charge.refunded', 'evt_refund_1', {
    id: 'ch_test_1', object: 'charge', payment_intent: 'pi_test_1',
    amount_refunded: orderTotal * 100
  });
  const res = await postWebhook(evt);
  assert.equal(res.status, 200);
  const order = await (await fetch(`${baseUrl}/api/orders/${orderCode}?phone=923000000`)).json();
  assert.equal(order.paymentStatus, 'refunded');
  assert.equal(order.status, 'refunded');
  assert.equal(order.refundAmount, orderTotal);
});
