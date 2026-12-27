/* Testes de cartões guardados: Customer Stripe, SetupIntent, listar/remover e pagar com cartão guardado. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_PATH = ':memory:';
process.env.JWT_SECRET = 'test-mambos-secret';
process.env.NODE_ENV = 'test';
process.env.STRIPE_SECRET_KEY = 'sk_test_cards_key';
process.env.STRIPE_PUBLISHABLE_KEY = 'pk_test_cards';
process.env.STRIPE_3DS_MODE = 'automatic';
delete process.env.STRIPE_WEBHOOK_SECRET;
delete process.env.STRIPE_CONNECT_ENABLED;

const { app } = await import('../src/index.js');
const { db, closeDb, getUserById, getPaymentByOrder, getOrderByCode } = await import('../src/db.js');
const { setStripeClientForTests } = await import('../src/payments/stripe.js');

let server;
let baseUrl;

/* --- Cliente Stripe falso (sem rede) --- */
const calls = [];
const customers = new Map();
const methods = new Map();
let sequence = 0;

function stripeNotFound(message) {
  const err = new Error(message);
  err.statusCode = 404;
  err.code = 'resource_missing';
  err.type = 'invalid_request_error';
  return err;
}

const fakeStripe = {
  customers: {
    async retrieve(id) {
      calls.push({ op: 'customers.retrieve', id });
      const customer = customers.get(id);
      if (!customer) throw stripeNotFound(`No such customer: ${id}`);
      return customer;
    },
    async create(params) {
      calls.push({ op: 'customers.create', params });
      const customer = { id: `cus_test_${++sequence}`, ...params };
      customers.set(customer.id, customer);
      return customer;
    }
  },
  setupIntents: {
    async create(params) {
      calls.push({ op: 'setupIntents.create', params });
      const id = `seti_test_${++sequence}`;
      return { id, client_secret: `${id}_secret_x`, ...params };
    }
  },
  paymentMethods: {
    async list(params) {
      calls.push({ op: 'paymentMethods.list', params });
      return {
        data: [...methods.values()].filter((m) => m.customer === params.customer && m.type === params.type)
      };
    },
    async retrieve(id) {
      calls.push({ op: 'paymentMethods.retrieve', id });
      const method = methods.get(id);
      if (!method) throw stripeNotFound(`No such payment_method: ${id}`);
      return method;
    },
    async detach(id) {
      calls.push({ op: 'paymentMethods.detach', id });
      const method = methods.get(id);
      if (!method) throw stripeNotFound(`No such payment_method: ${id}`);
      methods.delete(id);
      return { ...method, customer: null };
    }
  },
  paymentIntents: {
    async create(params) {
      calls.push({ op: 'paymentIntents.create', params });
      const id = `pi_test_${++sequence}`;
      return { id, client_secret: `${id}_secret_x`, ...params };
    }
  }
};

function fakeCard(id, customer, { brand = 'visa', last4 = '4242', expMonth = 12, expYear = 2030 } = {}) {
  const method = {
    id, type: 'card', customer,
    card: { brand, last4, exp_month: expMonth, exp_year: expYear, funding: 'credit', country: 'US' },
    created: 1700000000
  };
  methods.set(id, method);
  return method;
}

async function api(path, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method, headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, body: json };
}

let demoToken;
let partnerToken;
let demoOrder;
let guestOrder;
let partnerOrder;
let demoCustomerId;

before(async () => {
  setStripeClientForTests(fakeStripe);
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  const demo = await api('/api/auth/login', {
    method: 'POST', body: { phone: '+244923000000', password: 'mambos123' }
  });
  assert.equal(demo.status, 200);
  demoToken = demo.body.token;

  const partner = await api('/api/auth/login', {
    method: 'POST', body: { phone: '+244923000001', password: 'mambos123' }
  });
  assert.equal(partner.status, 200);
  partnerToken = partner.body.token;

  const guestRes = await api('/api/orders', {
    method: 'POST',
    body: { storeId: 'kamba', items: [{ productId: 'k1', qty: 1 }], phone: '923000000', paymentMethod: 'stripe' }
  });
  assert.equal(guestRes.status, 201);
  guestOrder = guestRes.body.order;

  const demoRes = await api('/api/orders', {
    method: 'POST', token: demoToken,
    body: {
      storeId: 'kamba', items: [{ productId: 'k1', qty: 1 }],
      phone: '+244923000000', address: 'Maianga, Luanda', paymentMethod: 'stripe'
    }
  });
  assert.equal(demoRes.status, 201);
  demoOrder = demoRes.body.order;

  const partnerRes = await api('/api/orders', {
    method: 'POST', token: partnerToken,
    body: {
      storeId: 'kamba', items: [{ productId: 'k3', qty: 1 }],
      phone: '+244923000001', address: 'Maianga, Luanda', paymentMethod: 'stripe'
    }
  });
  assert.equal(partnerRes.status, 201);
  partnerOrder = partnerRes.body.order;
});

after(async () => {
  setStripeClientForTests(null);
  await new Promise((resolve) => server.close(resolve));
  closeDb();
});

test('cartões: rotas exigem autenticação e validam o cartão guardado', async () => {
  assert.equal((await api('/api/payments/stripe/cards')).status, 401);
  assert.equal((await api('/api/payments/stripe/cards/setup-intent', { method: 'POST' })).status, 401);
  assert.equal((await api('/api/payments/stripe/cards/pm_qualquer', { method: 'DELETE' })).status, 401);

  const guestPay = await api('/api/payments/stripe/intent', {
    method: 'POST', body: { orderCode: guestOrder.code, savedPaymentMethodId: 'pm_qualquer' }
  });
  assert.equal(guestPay.status, 401);

  const badCard = await api('/api/payments/stripe/intent', {
    method: 'POST', token: demoToken,
    body: { orderCode: demoOrder.code, savedPaymentMethodId: 'pm_inexistente' }
  });
  assert.equal(badCard.status, 404);
  assert.equal(badCard.body.code, 'CARD_NOT_FOUND');
  assert.equal(calls.filter((c) => c.op === 'paymentIntents.create').length, 0);
});

test('cartões: setup-intent cria Customer uma vez e reutiliza-o', async () => {
  calls.length = 0;
  const first = await api('/api/payments/stripe/cards/setup-intent', { method: 'POST', token: demoToken });
  assert.equal(first.status, 200);
  assert.match(first.body.clientSecret, /^seti_test_/);
  demoCustomerId = getUserById('usr-demo').stripe_customer_id;
  assert.match(demoCustomerId, /^cus_test_/);

  const created = calls.find((c) => c.op === 'customers.create');
  assert.ok(created, 'Customer deve ser criado');
  assert.equal(created.params.metadata.userId, 'usr-demo');
  assert.equal(created.params.email, 'demo@mambos.ao');
  const setup = calls.find((c) => c.op === 'setupIntents.create');
  assert.ok(setup, 'SetupIntent deve ser criado');
  assert.equal(setup.params.customer, demoCustomerId);
  assert.equal(setup.params.automatic_payment_methods.enabled, true);
  assert.equal(setup.params.usage, 'off_session');
  assert.equal(setup.params.payment_method_options.card.request_three_d_secure, 'automatic');

  calls.length = 0;
  const second = await api('/api/payments/stripe/cards/setup-intent', { method: 'POST', token: demoToken });
  assert.equal(second.status, 200);
  assert.equal(calls.filter((c) => c.op === 'customers.create').length, 0, 'não deve criar segundo Customer');
  assert.equal(calls.find((c) => c.op === 'setupIntents.create').params.customer, demoCustomerId);
  assert.equal(calls.filter((c) => c.op === 'customers.retrieve').length, 1);
});

test('cartões: listar, remover só o próprio cartão e listar sem Customer', async () => {
  const fresh = await api('/api/auth/register', {
    method: 'POST', body: { name: 'Sem Cartões', email: 'sem.cartoes@exemplo.ao', password: 'password123' }
  });
  assert.equal(fresh.status, 201);
  calls.length = 0;
  const empty = await api('/api/payments/stripe/cards', { token: fresh.body.token });
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.body.cards, []);
  assert.equal(calls.filter((c) => c.op === 'customers.create').length, 0);

  fakeCard('pm_ownvisa', demoCustomerId, { brand: 'visa', last4: '4242' });
  fakeCard('pm_othervisa', 'cus_outro_cliente', { brand: 'mastercard', last4: '4444' });

  const listed = await api('/api/payments/stripe/cards', { token: demoToken });
  assert.equal(listed.status, 200);
  assert.equal(listed.body.cards.length, 1);
  assert.deepEqual(
    { id: listed.body.cards[0].id, brand: listed.body.cards[0].brand, last4: listed.body.cards[0].last4, expMonth: listed.body.cards[0].expMonth, expYear: listed.body.cards[0].expYear },
    { id: 'pm_ownvisa', brand: 'visa', last4: '4242', expMonth: 12, expYear: 2030 }
  );

  calls.length = 0;
  const foreign = await api('/api/payments/stripe/cards/pm_othervisa', { method: 'DELETE', token: demoToken });
  assert.equal(foreign.status, 404);
  assert.equal(calls.filter((c) => c.op === 'paymentMethods.detach').length, 0);
  assert.ok(methods.has('pm_othervisa'), 'cartão de outro cliente não pode ser removido');

  const removed = await api('/api/payments/stripe/cards/pm_ownvisa', { method: 'DELETE', token: demoToken });
  assert.equal(removed.status, 200);
  assert.equal(removed.body.ok, true);
  assert.deepEqual(removed.body.cards, []);
  assert.equal(methods.has('pm_ownvisa'), false);
  assert.equal(calls.filter((c) => c.op === 'paymentMethods.detach').length, 1);
});

test('cartões: pagar encomenda própria com cartão guardado', async () => {
  fakeCard('pm_saved1', demoCustomerId, { brand: 'visa', last4: '5555' });
  calls.length = 0;
  const paid = await api('/api/payments/stripe/intent', {
    method: 'POST', token: demoToken,
    body: { orderCode: demoOrder.code, savedPaymentMethodId: 'pm_saved1' }
  });
  assert.equal(paid.status, 200);
  assert.match(paid.body.paymentIntentId, /^pi_test_/);
  assert.match(paid.body.clientSecret, /^pi_test_/);
  assert.equal(paid.body.savedPaymentMethodId, 'pm_saved1');
  assert.equal(paid.body.amount, demoOrder.total * 100);
  assert.equal(paid.body.currency, 'aoa');

  const created = calls.find((c) => c.op === 'paymentIntents.create');
  assert.ok(created, 'PaymentIntent deve ser criado');
  assert.equal(created.params.customer, demoCustomerId);
  assert.equal(created.params.amount, demoOrder.total * 100);
  assert.equal(created.params.currency, 'aoa');
  assert.equal(created.params.metadata.orderCode, demoOrder.code);
  assert.equal(created.params.metadata.savedPaymentMethodId, 'pm_saved1');
  assert.equal(created.params.payment_method_options.card.request_three_d_secure, 'automatic');
  assert.equal(created.params.transfer_data, undefined, 'loja sem Connect activo fica na conta plataforma');

  const orderRow = getOrderByCode(demoOrder.code);
  assert.equal(orderRow.stripe_payment_intent_id, paid.body.paymentIntentId);
  const payment = getPaymentByOrder(orderRow.id);
  assert.equal(payment.provider_payment_id, paid.body.paymentIntentId);
  assert.equal(JSON.parse(payment.metadata).savedPaymentMethodId, 'pm_saved1');

  // Encomenda de outro utilizador (convidado ou parceiro) não pode ser paga com o cartão do cliente.
  calls.length = 0;
  const guestAttempt = await api('/api/payments/stripe/intent', {
    method: 'POST', token: demoToken,
    body: { orderCode: guestOrder.code, savedPaymentMethodId: 'pm_saved1' }
  });
  assert.equal(guestAttempt.status, 403);
  const partnerAttempt = await api('/api/payments/stripe/intent', {
    method: 'POST', token: demoToken,
    body: { orderCode: partnerOrder.code, savedPaymentMethodId: 'pm_saved1' }
  });
  assert.equal(partnerAttempt.status, 403);
  assert.equal(calls.filter((c) => c.op === 'paymentIntents.create').length, 0);

  // Cartão que não pertence ao Customer do cliente é rejeitado.
  fakeCard('pm_outrocustomer', 'cus_outro_cliente', { last4: '9999' });
  const foreignCard = await api('/api/payments/stripe/intent', {
    method: 'POST', token: demoToken,
    body: { orderCode: demoOrder.code, savedPaymentMethodId: 'pm_outrocustomer' }
  });
  assert.equal(foreignCard.status, 404);
  assert.equal(foreignCard.body.code, 'CARD_NOT_FOUND');
  assert.equal(calls.filter((c) => c.op === 'paymentIntents.create').length, 0);
});

test('cartões: Connect activo encaminha pagamento com cartão guardado e comissão de 5%', async () => {
  const activeOrderRes = await api('/api/orders', {
    method: 'POST', token: demoToken,
    body: {
      storeId: 'kamba', items: [{ productId: 'k2', qty: 1 }],
      phone: '+244923000000', address: 'Maianga, Luanda', paymentMethod: 'stripe'
    }
  });
  assert.equal(activeOrderRes.status, 201);
  const order = activeOrderRes.body.order;
  fakeCard('pm_savedconnect', demoCustomerId, { last4: '7777' });
  db.prepare("UPDATE stores SET stripe_account_id = 'acct_test_store', stripe_connect_status = 'active' WHERE id = 'kamba'").run();
  calls.length = 0;
  try {
    const res = await api('/api/payments/stripe/intent', {
      method: 'POST', token: demoToken,
      body: { orderCode: order.code, savedPaymentMethodId: 'pm_savedconnect' }
    });
    assert.equal(res.status, 200);
    const created = calls.find((c) => c.op === 'paymentIntents.create');
    assert.equal(created.params.transfer_data.destination, 'acct_test_store');
    assert.equal(created.params.application_fee_amount, Math.round(order.total * 100 * 0.05));
    const payment = getPaymentByOrder(order.id);
    assert.equal(JSON.parse(payment.metadata).connectedAccount, 'acct_test_store');
  } finally {
    db.prepare("UPDATE stores SET stripe_account_id = NULL, stripe_connect_status = 'not_connected' WHERE id = 'kamba'").run();
  }
});

test('cartões: Customer removido no Stripe é recriado automaticamente', async () => {
  db.prepare("UPDATE users SET stripe_customer_id = 'cus_apagado' WHERE id = 'usr-demo'").run();
  calls.length = 0;
  const res = await api('/api/payments/stripe/cards/setup-intent', { method: 'POST', token: demoToken });
  assert.equal(res.status, 200);
  assert.equal(calls.filter((c) => c.op === 'customers.retrieve').length, 1);
  assert.equal(calls.filter((c) => c.op === 'customers.create').length, 1);
  const newId = getUserById('usr-demo').stripe_customer_id;
  assert.match(newId, /^cus_test_/);
  assert.notEqual(newId, 'cus_apagado');
  assert.equal(calls.find((c) => c.op === 'setupIntents.create').params.customer, newId);
});
