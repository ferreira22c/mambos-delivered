/* Testes da recarga da Carteira Mambos com cartão (Stripe): intent, confirmação idempotente e webhook. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import Stripe from 'stripe';

process.env.DATABASE_PATH = ':memory:';
process.env.JWT_SECRET = 'test-mambos-secret';
process.env.NODE_ENV = 'test';
process.env.STRIPE_SECRET_KEY = 'sk_test_wallet_topup_key';
process.env.STRIPE_PUBLISHABLE_KEY = 'pk_test_wallet_topup';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_wallet_topup';
process.env.STRIPE_3DS_MODE = 'automatic';
delete process.env.STRIPE_CONNECT_ENABLED;

const { app } = await import('../src/index.js');
const { db, closeDb, getUserById } = await import('../src/db.js');
const { setStripeClientForTests, resetStripeRiskThrottleForTests } = await import('../src/payments/stripe.js');

let server;
let baseUrl;

/* --- Cliente Stripe falso (sem rede) --- */
const calls = [];
const customers = new Map();
const methods = new Map();
const intents = new Map();
let sequence = 0;
const realStripeForWebhooks = new Stripe('sk_test_webhook_only');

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
  paymentMethods: {
    async retrieve(id) {
      calls.push({ op: 'paymentMethods.retrieve', id });
      const method = methods.get(id);
      if (!method) throw stripeNotFound(`No such payment_method: ${id}`);
      return method;
    },
    async list(params) {
      calls.push({ op: 'paymentMethods.list', params });
      return { data: [...methods.values()].filter((m) => m.customer === params.customer && m.type === params.type) };
    }
  },
  paymentIntents: {
    async create(params) {
      calls.push({ op: 'paymentIntents.create', params });
      const id = `pi_wallet${++sequence}`;
      const intent = {
        id, object: 'payment_intent', client_secret: `${id}_secret_x`,
        status: 'requires_payment_method', amount_received: null, ...params
      };
      intents.set(id, intent);
      return intent;
    },
    async retrieve(id) {
      calls.push({ op: 'paymentIntents.retrieve', id });
      const intent = intents.get(id);
      if (!intent) throw stripeNotFound(`No such payment_intent: ${id}`);
      return intent;
    }
  },
  setupIntents: {
    async create(params) {
      calls.push({ op: 'setupIntents.create', params });
      return { id: `seti_test_${++sequence}`, client_secret: `seti_test_${sequence}_secret_x` };
    }
  },
  webhooks: {
    constructEvent(payload, signature, secret) {
      return realStripeForWebhooks.webhooks.constructEvent(payload, signature, secret);
    }
  }
};

function fakeCard(id, customer) {
  const method = {
    id, type: 'card', customer,
    card: { brand: 'visa', last4: '4242', exp_month: 12, exp_year: 2030, funding: 'credit', country: 'US' },
    created: 1700000000
  };
  methods.set(id, method);
  return method;
}

function stripeSignature(rawBody) {
  const t = Math.floor(Date.now() / 1000);
  const v1 = createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET).update(`${t}.${rawBody}`).digest('hex');
  return `t=${t},v1=${v1}`;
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

async function postWebhook(event) {
  const rawBody = JSON.stringify(event);
  const res = await fetch(`${baseUrl}/api/webhooks/stripe`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'stripe-signature': stripeSignature(rawBody) },
    body: rawBody
  });
  return { status: res.status, body: await res.json() };
}

let demoToken;
let otherToken;
let demoCustomerId;
let topupIntentId;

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

  const other = await api('/api/auth/register', {
    method: 'POST', body: { name: 'Outro Cliente', email: 'outro.cliente@exemplo.ao', password: 'password123' }
  });
  assert.equal(other.status, 201);
  otherToken = other.body.token;
});

after(async () => {
  setStripeClientForTests(null);
  await new Promise((resolve) => server.close(resolve));
  closeDb();
});

test('recarga: rotas exigem sessão e validam o valor', async () => {
  assert.equal((await api('/api/payments/stripe/wallet/topup-intent', { method: 'POST', body: { amount: 5000 } })).status, 401);
  assert.equal((await api('/api/payments/stripe/wallet/topup-confirm', { method: 'POST', body: { paymentIntentId: 'pi_abc' } })).status, 401);

  for (const bad of [undefined, 0, 100, 499, 500001, 1000.5, 'muito']) {
    const res = await api('/api/payments/stripe/wallet/topup-intent', {
      method: 'POST', token: demoToken, body: bad === undefined ? {} : { amount: bad }
    });
    assert.equal(res.status, 400, `valor inválido ${bad} deve dar 400`);
  }
  assert.equal(calls.filter((c) => c.op === 'paymentIntents.create').length, 0);

  const badId = await api('/api/payments/stripe/wallet/topup-confirm', {
    method: 'POST', token: demoToken, body: { paymentIntentId: 'pi_invalido$$' }
  });
  assert.equal(badId.status, 400);

  const missing = await api('/api/payments/stripe/wallet/topup-confirm', {
    method: 'POST', token: demoToken, body: { paymentIntentId: 'pi_inexistente' }
  });
  assert.equal(missing.status, 404);
});

test('recarga: topup-intent cria Customer uma vez e PaymentIntent em AOA com metadados', async () => {
  calls.length = 0;
  const first = await api('/api/payments/stripe/wallet/topup-intent', {
    method: 'POST', token: demoToken, body: { amount: 5000 }
  });
  assert.equal(first.status, 200);
  assert.match(first.body.clientSecret, /^pi_wallet/);
  assert.match(first.body.paymentIntentId, /^pi_wallet\d+$/);
  assert.equal(first.body.amount, 500000);
  assert.equal(first.body.amountKz, 5000);
  assert.equal(first.body.currency, 'aoa');
  topupIntentId = first.body.paymentIntentId;

  const created = calls.find((c) => c.op === 'paymentIntents.create');
  assert.ok(created, 'PaymentIntent de recarga deve ser criado');
  assert.equal(created.params.amount, 500000);
  assert.equal(created.params.currency, 'aoa');
  assert.equal(created.params.customer, undefined, 'cartão novo não é associado a Customer (não guarda o cartão)');
  assert.equal(calls.filter((c) => c.op === 'customers.create').length, 0, 'não cria Customer sem cartão guardado');
  assert.equal(getUserById('usr-demo').stripe_customer_id, null);
  assert.equal(created.params.receipt_email, 'demo@mambos.ao');
  assert.equal(created.params.description, 'Recarga Carteira Mambos');
  assert.equal(created.params.automatic_payment_methods.enabled, true);
  assert.equal(created.params.payment_method_options.card.request_three_d_secure, 'automatic');
  assert.deepEqual(created.params.metadata, {
    purpose: 'wallet_topup', userId: 'usr-demo', topupAmountKz: '5000'
  });
  assert.equal(created.params.transfer_data, undefined, 'recarga não vai para loja Connect');
  assert.equal(created.params.application_fee_amount, undefined);

  calls.length = 0;
  const second = await api('/api/payments/stripe/wallet/topup-intent', {
    method: 'POST', token: demoToken, body: { amount: 1000 }
  });
  assert.equal(second.status, 200);
  assert.equal(calls.filter((c) => c.op === 'customers.create').length, 0, 'reutiliza Customer');
  assert.equal(calls.find((c) => c.op === 'paymentIntents.create').params.amount, 100000);
  assert.equal(getUserById('usr-demo').wallet_balance, 25000, 'criar intent não altera o saldo');
});

test('recarga: cartão guardado tem de pertencer ao cliente', async () => {
  demoCustomerId = 'cus_wallet_demo';
  db.prepare('UPDATE users SET stripe_customer_id = ? WHERE id = ?').run(demoCustomerId, 'usr-demo');
  customers.set(demoCustomerId, { id: demoCustomerId });
  fakeCard('pm_walletvisa', demoCustomerId);
  fakeCard('pm_outrocliente', 'cus_outro_cliente');
  calls.length = 0;

  const ok = await api('/api/payments/stripe/wallet/topup-intent', {
    method: 'POST', token: demoToken, body: { amount: 2000, savedPaymentMethodId: 'pm_walletvisa' }
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.savedPaymentMethodId, 'pm_walletvisa');
  const created = calls.find((c) => c.op === 'paymentIntents.create');
  assert.equal(created.params.customer, demoCustomerId);
  assert.equal(created.params.metadata.savedPaymentMethodId, 'pm_walletvisa');
  assert.equal(created.params.amount, 200000);
  assert.equal(calls.filter((c) => c.op === 'customers.create').length, 0, 'reutiliza Customer existente');

  calls.length = 0;
  const foreign = await api('/api/payments/stripe/wallet/topup-intent', {
    method: 'POST', token: demoToken, body: { amount: 2000, savedPaymentMethodId: 'pm_outrocliente' }
  });
  assert.equal(foreign.status, 404);
  assert.equal(foreign.body.code, 'CARD_NOT_FOUND');
  assert.equal(calls.filter((c) => c.op === 'paymentIntents.create').length, 0);

  const invalid = await api('/api/payments/stripe/wallet/topup-intent', {
    method: 'POST', token: demoToken, body: { amount: 2000, savedPaymentMethodId: 'pm_invalido$$' }
  });
  assert.equal(invalid.status, 404);
  assert.equal(calls.filter((c) => c.op === 'paymentIntents.create').length, 0);
});

test('recarga: confirm credita uma única vez e só ao dono do pagamento', async () => {
  const demoIntent = intents.get(topupIntentId);
  // Ainda não pago: 409 e saldo intacto.
  const unpaid = await api('/api/payments/stripe/wallet/topup-confirm', {
    method: 'POST', token: demoToken, body: { paymentIntentId: topupIntentId }
  });
  assert.equal(unpaid.status, 409);
  assert.equal(unpaid.body.code, 'TOPUP_NOT_PAID');
  assert.equal(getUserById('usr-demo').wallet_balance, 25000);

  // Outro cliente não pode confirmar o pagamento do demo.
  demoIntent.status = 'succeeded';
  demoIntent.amount_received = 500000;
  const foreign = await api('/api/payments/stripe/wallet/topup-confirm', {
    method: 'POST', token: otherToken, body: { paymentIntentId: topupIntentId }
  });
  assert.equal(foreign.status, 404);
  assert.equal(getUserById('usr-demo').wallet_balance, 25000);
  assert.equal(getUserById(foreign.body.userId || 'x')?.wallet_balance, undefined);

  const confirmed = await api('/api/payments/stripe/wallet/topup-confirm', {
    method: 'POST', token: demoToken, body: { paymentIntentId: topupIntentId }
  });
  assert.equal(confirmed.status, 200);
  assert.equal(confirmed.body.ok, true);
  assert.equal(confirmed.body.credited, true);
  assert.equal(confirmed.body.balance, 30000);
  assert.equal(confirmed.body.amountKz, 5000);
  assert.equal(getUserById('usr-demo').wallet_balance, 30000);

  const again = await api('/api/payments/stripe/wallet/topup-confirm', {
    method: 'POST', token: demoToken, body: { paymentIntentId: topupIntentId }
  });
  assert.equal(again.status, 200);
  assert.equal(again.body.credited, false, 'mesmo PaymentIntent não credita duas vezes');
  assert.equal(again.body.balance, 30000);
  assert.equal(getUserById('usr-demo').wallet_balance, 30000);

  const tx = await api('/api/auth/wallet/transactions', { token: demoToken });
  const topups = tx.body.filter((t) => t.amount === 5000 && t.orderCode === topupIntentId);
  assert.equal(topups.length, 1);
  assert.equal(topups[0].reason, 'Recarga via cartão (Stripe)');
  assert.equal(topups[0].balanceAfter, 30000);
});

test('recarga: processing fica pendente e valores divergentes são rejeitados', async () => {
  const created = await api('/api/payments/stripe/wallet/topup-intent', {
    method: 'POST', token: demoToken, body: { amount: 1500 }
  });
  assert.equal(created.status, 200);
  const intent = intents.get(created.body.paymentIntentId);

  intent.status = 'processing';
  const pending = await api('/api/payments/stripe/wallet/topup-confirm', {
    method: 'POST', token: demoToken, body: { paymentIntentId: intent.id }
  });
  assert.equal(pending.status, 200);
  assert.equal(pending.body.pending, true);
  assert.equal(pending.body.ok, false);
  assert.equal(getUserById('usr-demo').wallet_balance, 30000);

  intent.status = 'succeeded';
  intent.amount_received = 150000;
  intent.currency = 'usd';
  const wrongCurrency = await api('/api/payments/stripe/wallet/topup-confirm', {
    method: 'POST', token: demoToken, body: { paymentIntentId: intent.id }
  });
  assert.equal(wrongCurrency.status, 409);
  assert.equal(wrongCurrency.body.code, 'TOPUP_MISMATCH');

  intent.currency = 'aoa';
  intent.amount_received = 1000; // valor recebido diferente do pedido
  const wrongAmount = await api('/api/payments/stripe/wallet/topup-confirm', {
    method: 'POST', token: demoToken, body: { paymentIntentId: intent.id }
  });
  assert.equal(wrongAmount.status, 409);
  assert.equal(wrongAmount.body.code, 'TOPUP_MISMATCH');
  assert.equal(getUserById('usr-demo').wallet_balance, 30000);
});

test('recarga: webhook assinado credita uma vez, é idempotente e não aceita valores divergentes', async () => {
  const fresh = await api('/api/auth/register', {
    method: 'POST', body: { name: 'Cliente Webhook', email: 'webhook.cliente@exemplo.ao', password: 'password123' }
  });
  assert.equal(fresh.status, 201);
  const freshId = fresh.body.user.id;
  const freshToken = fresh.body.token;
  assert.equal(getUserById(freshId).wallet_balance, 0);

  const paidIntent = {
    id: 'pi_wallethook1', object: 'payment_intent', status: 'succeeded',
    amount: 300000, amount_received: 300000, currency: 'aoa',
    metadata: { purpose: 'wallet_topup', userId: freshId, topupAmountKz: '3000' }
  };
  const evt1 = { id: 'evt_wallet_1', object: 'event', type: 'payment_intent.succeeded', data: { object: paidIntent } };
  const first = await postWebhook(evt1);
  assert.equal(first.status, 200);
  assert.equal(first.body.walletTopup, true);
  assert.equal(first.body.credited, true);
  assert.equal(getUserById(freshId).wallet_balance, 3000);

  const replay = await postWebhook(evt1);
  assert.equal(replay.status, 200);
  assert.equal(replay.body.duplicate, true);
  assert.equal(getUserById(freshId).wallet_balance, 3000);

  const evt2 = { id: 'evt_wallet_2', object: 'event', type: 'payment_intent.succeeded', data: { object: paidIntent } };
  const sameIntent = await postWebhook(evt2);
  assert.equal(sameIntent.status, 200);
  assert.equal(sameIntent.body.credited, false, 'outro evento para o mesmo PaymentIntent não credita de novo');
  assert.equal(getUserById(freshId).wallet_balance, 3000);

  const divergent = {
    id: 'pi_wallethook2', object: 'payment_intent', status: 'succeeded',
    amount: 100000, amount_received: 100000, currency: 'aoa',
    metadata: { purpose: 'wallet_topup', userId: freshId, topupAmountKz: '4000' }
  };
  const evt3 = { id: 'evt_wallet_3', object: 'event', type: 'payment_intent.succeeded', data: { object: divergent } };
  const rejected = await postWebhook(evt3);
  assert.equal(rejected.status, 200);
  assert.equal(rejected.body.matched, false);
  assert.equal(rejected.body.walletTopup, false);
  assert.equal(getUserById(freshId).wallet_balance, 3000);

  const failedIntent = {
    id: 'pi_wallethook3', object: 'payment_intent', status: 'requires_payment_method',
    amount: 200000, currency: 'aoa',
    metadata: { purpose: 'wallet_topup', userId: freshId, topupAmountKz: '2000' }
  };
  const evt4 = { id: 'evt_wallet_4', object: 'event', type: 'payment_intent.payment_failed', data: { object: failedIntent } };
  const failed = await postWebhook(evt4);
  assert.equal(failed.status, 200);
  assert.equal(failed.body.walletTopup, true);
  assert.equal(failed.body.failed, true);
  assert.equal(getUserById(freshId).wallet_balance, 3000);

  // Confirmar depois do webhook não volta a creditar.
  intents.set(paidIntent.id, { ...paidIntent, client_secret: 'x' });
  const confirmAfter = await api('/api/payments/stripe/wallet/topup-confirm', {
    method: 'POST', token: freshToken, body: { paymentIntentId: paidIntent.id }
  });
  assert.equal(confirmAfter.status, 200);
  assert.equal(confirmAfter.body.ok, true);
  assert.equal(confirmAfter.body.credited, false);
  assert.equal(confirmAfter.body.balance, 3000);

  const txs = await api('/api/auth/wallet/transactions', { token: freshToken });
  assert.equal(txs.body.length, 1);
  assert.equal(txs.body[0].amount, 3000);
  assert.equal(txs.body[0].orderCode, 'pi_wallethook1');
});

test('recarga: bloqueia novas tentativas após 3 falhas seguidas (proteção contra card testing)', async () => {
  resetStripeRiskThrottleForTests();
  const reg = await api('/api/auth/register', {
    method: 'POST', body: { name: 'Cliente Rajada', email: 'rajada@exemplo.ao', password: 'password123' }
  });
  assert.equal(reg.status, 201);
  const token = reg.body.token;
  const userId = reg.body.user.id;

  for (let i = 1; i <= 3; i++) {
    const failedIntent = {
      id: `pi_rajada${i}`, object: 'payment_intent', status: 'requires_payment_method',
      amount: 50000, currency: 'aoa',
      metadata: { purpose: 'wallet_topup', userId, topupAmountKz: '500' }
    };
    const evt = await postWebhook({
      id: `evt_rajada_${i}`, object: 'event', type: 'payment_intent.payment_failed', data: { object: failedIntent }
    });
    assert.equal(evt.status, 200);
    assert.equal(evt.body.failed, true);
  }

  // Outro evento do mesmo PaymentIntent não conta como falha adicional.
  const sameIntent = await postWebhook({
    id: 'evt_rajada_dup', object: 'event', type: 'payment_intent.payment_failed',
    data: { object: { id: 'pi_rajada1', object: 'payment_intent', status: 'requires_payment_method', metadata: { purpose: 'wallet_topup', userId, topupAmountKz: '500' } } }
  });
  assert.equal(sameIntent.status, 200);

  calls.length = 0;
  const blocked = await api('/api/payments/stripe/wallet/topup-intent', {
    method: 'POST', token, body: { amount: 500 }
  });
  assert.equal(blocked.status, 429);
  assert.equal(blocked.body.code, 'TOO_MANY_FAILED_PAYMENTS');
  assert.equal(calls.filter((c) => c.op === 'paymentIntents.create').length, 0, 'não cria novo PaymentIntent quando bloqueado');

  const blockedCard = await api('/api/payments/stripe/cards/setup-intent', { method: 'POST', token });
  assert.equal(blockedCard.status, 429);
  assert.equal(blockedCard.body.code, 'TOO_MANY_FAILED_PAYMENTS');

  // Um pagamento bem-sucedido limpa o bloqueio.
  const paidIntent = {
    id: 'pi_rajadaok', object: 'payment_intent', status: 'succeeded',
    amount: 50000, amount_received: 50000, currency: 'aoa',
    metadata: { purpose: 'wallet_topup', userId, topupAmountKz: '500' }
  };
  const okEvt = await postWebhook({
    id: 'evt_rajada_ok', object: 'event', type: 'payment_intent.succeeded', data: { object: paidIntent }
  });
  assert.equal(okEvt.status, 200);
  assert.equal(okEvt.body.credited, true);

  const after = await api('/api/payments/stripe/wallet/topup-intent', {
    method: 'POST', token, body: { amount: 500 }
  });
  assert.equal(after.status, 200);
  assert.match(after.body.paymentIntentId, /^pi_wallet\d+$/);

  // Criação de SetupIntents (guardar cartão) também é limitada por utilizador: máx. 5 em 15 min.
  resetStripeRiskThrottleForTests();
  for (let i = 1; i <= 5; i++) {
    const si = await api('/api/payments/stripe/cards/setup-intent', { method: 'POST', token });
    assert.equal(si.status, 200, `SetupIntent ${i} deve ser permitido`);
  }
  const sixth = await api('/api/payments/stripe/cards/setup-intent', { method: 'POST', token });
  assert.equal(sixth.status, 429);
  assert.equal(sixth.body.code, 'TOO_MANY_CARD_ATTEMPTS');
});
