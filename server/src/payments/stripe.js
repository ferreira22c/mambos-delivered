/* Integração real Stripe: PaymentIntents (AOA), webhooks assinados e Stripe Connect (Express). */
import { Router } from 'express';
import Stripe from 'stripe';
import {
  db, nowIso, getOrderByCode, getStoreById, getUserById,
  getPaymentByOrder, insertPayment, updatePaymentStatus, claimWebhookEvent,
  creditWalletTopupTx, withTransaction
} from '../db.js';
import { recomputeOrderTotal, PLATFORM_FEE_RATE } from '../pricing.js';
import { requireAuth, requireRole, optionalAuth } from '../auth.js';
import { HttpError, asyncHandler, assertIntegerAmount } from '../utils.js';

let stripeClientOverride = null;

/** Apenas para testes: injecta um cliente Stripe falso (sem chamadas de rede). */
export function setStripeClientForTests(client) {
  stripeClientOverride = client;
}

export function getStripe() {
  if (stripeClientOverride) return stripeClientOverride;
  const key = process.env.STRIPE_SECRET_KEY;
  return key ? new Stripe(key) : null;
}

export function isStripeEnabled() {
  return Boolean(process.env.STRIPE_SECRET_KEY);
}

export function isConnectEnabled() {
  return isStripeEnabled() && process.env.STRIPE_CONNECT_ENABLED === 'true';
}

export const stripeWebhookRouter = Router();
export const stripeRouter = Router();

/**
 * GET /api/payments/config
 * AOS é moeda de 2 casas decimais no Stripe; os preços do catálogo são Kz inteiros,
 * logo o valor enviado ao Stripe é `total * 100`.
 */
stripeRouter.get('/config', (_req, res) => {
  res.json({
    stripeEnabled: isStripeEnabled(),
    publishableKey: process.env.STRIPE_PUBLISHABLE_KEY || null,
    currency: 'aoa',
    connectEnabled: isConnectEnabled()
  });
});

/* --- Cartões guardados (Stripe Customers + SetupIntents + PaymentMethods) --- */

const CARD_PAYMENT_METHOD_ID = /^pm_[A-Za-z0-9]+$/;

function threeDsMode() {
  // 3DS: 'automatic' é o modo menos intrusivo — só pede autenticação quando o
  // emissor/SCA a exige, nunca a força. O Stripe não disponibiliza um modo "off":
  // se o banco exigir 3DS, o pagamento não pode ser autenticado sem ele.
  return ['automatic', 'any', 'challenge'].includes(process.env.STRIPE_3DS_MODE)
    ? process.env.STRIPE_3DS_MODE
    : 'automatic';
}

/* Proteção contra rajadas de pagamentos recusados/bloqueados (card testing).
 * Depois de N falhas do mesmo utilizador numa janela curta, novas tentativas são
 * travadas temporariamente para não alimentar o modelo de risco da conta Stripe. */
const FAILED_PAYMENT_WINDOW_MS = 15 * 60 * 1000;
const FAILED_PAYMENT_MAX = Math.max(1, Number(process.env.STRIPE_FAILED_PAYMENT_MAX || 3));
const failedPaymentAttempts = new Map(); // userId -> [{ at, intentId }]

function activeFailedPayments(userId) {
  if (!userId) return [];
  const now = Date.now();
  const list = (failedPaymentAttempts.get(userId) || []).filter((a) => now - a.at < FAILED_PAYMENT_WINDOW_MS);
  if (list.length) failedPaymentAttempts.set(userId, list);
  else failedPaymentAttempts.delete(userId);
  return list;
}

function noteFailedPayment(userId, intentId) {
  if (!userId) return;
  const list = activeFailedPayments(userId);
  if (intentId && list.some((a) => a.intentId === intentId)) return;
  list.push({ at: Date.now(), intentId: intentId || null });
  failedPaymentAttempts.set(userId, list);
}

function clearFailedPayments(userId) {
  if (userId) failedPaymentAttempts.delete(userId);
}

function assertNotThrottled(userId) {
  if (activeFailedPayments(userId).length >= FAILED_PAYMENT_MAX) {
    throw new HttpError(
      429,
      'Demasiadas tentativas de pagamento recusadas. Aguarda alguns minutos e tenta com outro cartão ou usa Multicaixa Express, a Carteira Mambos ou dinheiro na entrega.',
      'TOO_MANY_FAILED_PAYMENTS'
    );
  }
}

/* Limite de criação de SetupIntents por utilizador: o falhanço do 3DS acontece no
 * browser (Stripe.js), por isso contamos as criações para travar rajadas de cartões. */
const SETUP_INTENT_WINDOW_MS = 15 * 60 * 1000;
const SETUP_INTENT_MAX = Math.max(1, Number(process.env.STRIPE_SETUP_INTENT_MAX || 5));
const setupIntentCreations = new Map(); // userId -> [timestamps]

function assertSetupIntentAllowed(userId) {
  const now = Date.now();
  const list = (setupIntentCreations.get(userId) || []).filter((t) => now - t < SETUP_INTENT_WINDOW_MS);
  if (list.length >= SETUP_INTENT_MAX) {
    throw new HttpError(
      429,
      'Demasiadas tentativas de adicionar cartão. Aguarda alguns minutos e tenta novamente.',
      'TOO_MANY_CARD_ATTEMPTS'
    );
  }
  list.push(now);
  setupIntentCreations.set(userId, list);
}

/** Apenas para testes: limpa os contadores em memória. */
export function resetStripeRiskThrottleForTests() {
  failedPaymentAttempts.clear();
  setupIntentCreations.clear();
}

function requireStripeClient() {
  const stripe = getStripe();
  if (!stripe) {
    throw new HttpError(503, 'Stripe não configurado: define STRIPE_SECRET_KEY no .env', 'STRIPE_NOT_CONFIGURED');
  }
  return stripe;
}

function serializeCard(paymentMethod) {
  const card = paymentMethod.card || {};
  return {
    id: paymentMethod.id,
    brand: card.brand || 'card',
    last4: card.last4 || '',
    expMonth: card.exp_month ?? null,
    expYear: card.exp_year ?? null,
    funding: card.funding || null,
    country: card.country || null,
    createdAt: paymentMethod.created ? new Date(paymentMethod.created * 1000).toISOString() : null
  };
}

/** Obtém (ou cria) o Customer Stripe do utilizador e persiste o ID em SQLite. */
async function getOrCreateStripeCustomer(stripe, user) {
  if (user.stripe_customer_id) {
    try {
      const existing = await stripe.customers.retrieve(user.stripe_customer_id);
      if (existing && !existing.deleted) return existing.id;
    } catch (err) {
      if (err?.statusCode !== 404 && err?.code !== 'resource_missing') {
        console.error('[stripe/cards] falha ao consultar Customer:', err.message);
        throw new HttpError(502, `Stripe não conseguiu consultar o cliente: ${err.message}`);
      }
    }
  }
  let customer;
  try {
    customer = await stripe.customers.create({
      name: user.name || undefined,
      email: user.email || undefined,
      phone: user.phone || undefined,
      metadata: { userId: user.id }
    });
  } catch (err) {
    console.error('[stripe/cards] falha ao criar Customer:', err.message);
    throw new HttpError(502, `Stripe não conseguiu criar o cliente: ${err.message}`);
  }
  db.prepare('UPDATE users SET stripe_customer_id = ?, updated_at = ? WHERE id = ?')
    .run(customer.id, nowIso(), user.id);
  return customer.id;
}

async function listCustomerCards(stripe, customerId) {
  if (!customerId) return [];
  try {
    const list = await stripe.paymentMethods.list({ customer: customerId, type: 'card', limit: 100 });
    return (list.data || []).map(serializeCard);
  } catch (err) {
    if (err?.statusCode === 404 || err?.code === 'resource_missing') {
      db.prepare('UPDATE users SET stripe_customer_id = NULL, updated_at = ? WHERE stripe_customer_id = ?')
        .run(nowIso(), customerId);
      return [];
    }
    console.error('[stripe/cards] falha ao listar cartões:', err.message);
    throw new HttpError(502, `Stripe não conseguiu listar os cartões: ${err.message}`);
  }
}

async function getOwnedCard(stripe, user, paymentMethodId) {
  if (!user.stripe_customer_id) {
    throw new HttpError(404, 'Cartão guardado não encontrado na tua conta', 'CARD_NOT_FOUND');
  }
  let paymentMethod;
  try {
    paymentMethod = await stripe.paymentMethods.retrieve(paymentMethodId);
  } catch (err) {
    if (err?.statusCode === 404 || err?.code === 'resource_missing') {
      throw new HttpError(404, 'Cartão guardado não encontrado na tua conta', 'CARD_NOT_FOUND');
    }
    console.error('[stripe/cards] falha ao consultar PaymentMethod:', err.message);
    throw new HttpError(502, `Stripe não conseguiu consultar o cartão: ${err.message}`);
  }
  const owner = typeof paymentMethod.customer === 'string' ? paymentMethod.customer : paymentMethod.customer?.id;
  if (paymentMethod.type !== 'card' || owner !== user.stripe_customer_id) {
    throw new HttpError(404, 'Cartão guardado não encontrado na tua conta', 'CARD_NOT_FOUND');
  }
  return paymentMethod;
}

/** GET /api/payments/stripe/cards — cartões guardados do cliente autenticado. */
stripeRouter.get('/stripe/cards', requireAuth, asyncHandler(async (req, res) => {
  const stripe = requireStripeClient();
  const cards = await listCustomerCards(stripe, req.user.stripe_customer_id);
  res.json({ cards });
}));

/** POST /api/payments/stripe/cards/setup-intent — inicia a vinculação de um cartão à conta. */
stripeRouter.post('/stripe/cards/setup-intent', requireAuth, asyncHandler(async (req, res) => {
  const stripe = requireStripeClient();
  assertNotThrottled(req.user.id);
  assertSetupIntentAllowed(req.user.id);
  const customer = await getOrCreateStripeCustomer(stripe, req.user);
  let setupIntent;
  try {
    setupIntent = await stripe.setupIntents.create({
      customer,
      // API Stripe 2026: payment_method_types foi substituído por automatic_payment_methods
      // (os métodos activos vêm do Dashboard; o cartão é confirmado com confirmCardSetup).
      automatic_payment_methods: { enabled: true },
      // Os cartões guardados são usados pelo próprio cliente no checkout (on-session).
      // 'off_session' fazia o Stripe pedir 3D Secure ao guardar o cartão em cartões SCA (PT/UE).
      usage: 'on_session',
      payment_method_options: { card: { request_three_d_secure: threeDsMode() } },
      metadata: { userId: req.user.id }
    });
  } catch (err) {
    console.error('[stripe/cards] falha ao criar SetupIntent:', err.message);
    throw new HttpError(502, `Stripe recusou a vinculação do cartão: ${err.message}`);
  }
  res.json({ clientSecret: setupIntent.client_secret, setupIntentId: setupIntent.id });
}));

/** DELETE /api/payments/stripe/cards/:id — remove um cartão do Customer Stripe do cliente. */
stripeRouter.delete('/stripe/cards/:id', requireAuth, asyncHandler(async (req, res) => {
  const stripe = requireStripeClient();
  const id = String(req.params.id || '').trim();
  if (!CARD_PAYMENT_METHOD_ID.test(id)) {
    throw new HttpError(404, 'Cartão guardado não encontrado na tua conta', 'CARD_NOT_FOUND');
  }
  const paymentMethod = await getOwnedCard(stripe, req.user, id);
  try {
    await stripe.paymentMethods.detach(paymentMethod.id);
  } catch (err) {
    if (err?.statusCode === 404 || err?.code === 'resource_missing') {
      throw new HttpError(404, 'Cartão guardado não encontrado na tua conta', 'CARD_NOT_FOUND');
    }
    console.error('[stripe/cards] falha ao remover cartão:', err.message);
    throw new HttpError(502, `Stripe não conseguiu remover o cartão: ${err.message}`);
  }
  const cards = await listCustomerCards(stripe, req.user.stripe_customer_id);
  res.json({ ok: true, cards });
}));

/* --- Recarga da Carteira Mambos com cartão (Stripe) --- */

export const WALLET_TOPUP_MIN_KZ = 500;
export const WALLET_TOPUP_MAX_KZ = 500000;
const WALLET_TOPUP_PURPOSE = 'wallet_topup';
const PAYMENT_INTENT_ID = /^pi_[A-Za-z0-9]+$/;

/** Extrai os dados de recarga dos metadados do PaymentIntent (sem validar valor/estado). */
function walletTopupFromIntent(intent) {
  if (intent?.metadata?.purpose !== WALLET_TOPUP_PURPOSE) return null;
  const userId = String(intent.metadata.userId || '').trim();
  const amountKz = Number.parseInt(intent.metadata.topupAmountKz, 10);
  const paymentIntentId = String(intent.id || '').trim();
  if (!userId || !PAYMENT_INTENT_ID.test(paymentIntentId)) return null;
  if (!Number.isInteger(amountKz) || amountKz < WALLET_TOPUP_MIN_KZ || amountKz > WALLET_TOPUP_MAX_KZ) return null;
  return { userId, amountKz, paymentIntentId };
}

/** Confirma no objecto Stripe que o pagamento foi mesmo recebido no valor certo (AOA). */
function verifiedWalletTopup(intent) {
  const base = walletTopupFromIntent(intent);
  if (!base || intent.status !== 'succeeded') return null;
  const expectedMinor = base.amountKz * 100;
  if (String(intent.currency || '').toLowerCase() !== 'aoa') return null;
  if (Number(intent.amount) !== expectedMinor) return null;
  if (intent.amount_received !== undefined && intent.amount_received !== null && Number(intent.amount_received) !== expectedMinor) return null;
  return base;
}

/** POST /api/payments/stripe/wallet/topup-intent — PaymentIntent para carregar a Carteira Mambos. */
stripeRouter.post('/stripe/wallet/topup-intent', requireAuth, asyncHandler(async (req, res) => {
  const stripe = requireStripeClient();
  assertNotThrottled(req.user.id);
  const amountKz = assertIntegerAmount(req.body?.amount, 'amount', { min: WALLET_TOPUP_MIN_KZ, max: WALLET_TOPUP_MAX_KZ });
  const savedPaymentMethodId = req.body?.savedPaymentMethodId
    ? String(req.body.savedPaymentMethodId).trim()
    : null;

  const fresh = getUserById(req.user.id);
  let savedCard = null;
  let customerId = null;
  if (savedPaymentMethodId) {
    if (!CARD_PAYMENT_METHOD_ID.test(savedPaymentMethodId)) {
      throw new HttpError(404, 'Cartão guardado não encontrado na tua conta', 'CARD_NOT_FOUND');
    }
    customerId = await getOrCreateStripeCustomer(stripe, fresh);
    savedCard = await getOwnedCard(stripe, getUserById(req.user.id), savedPaymentMethodId);
  }

  const intentParams = {
    amount: amountKz * 100,
    currency: 'aoa',
    automatic_payment_methods: { enabled: true },
    payment_method_options: { card: { request_three_d_secure: threeDsMode() } },
    description: 'Recarga Carteira Mambos',
    metadata: {
      purpose: WALLET_TOPUP_PURPOSE,
      userId: req.user.id,
      topupAmountKz: String(amountKz)
    }
  };
  // Só associa um Customer quando o pagamento usa um cartão guardado. Com cartão novo,
  // o PaymentIntent não leva customer para o Stripe não guardar o cartão automaticamente.
  if (savedCard) {
    intentParams.customer = customerId;
    intentParams.metadata.savedPaymentMethodId = savedCard.id;
  }
  if (fresh?.email) intentParams.receipt_email = fresh.email;

  let intent;
  try {
    intent = await stripe.paymentIntents.create(intentParams);
  } catch (err) {
    console.error('[stripe/wallet] falha ao criar PaymentIntent de recarga:', err.message);
    throw new HttpError(502, `Stripe rejeitou o pedido de recarga: ${err.message}`);
  }

  res.json({
    clientSecret: intent.client_secret,
    paymentIntentId: intent.id,
    amount: amountKz * 100,
    amountKz,
    currency: 'aoa',
    ...(savedCard ? { savedPaymentMethodId: savedCard.id } : {})
  });
}));

/**
 * POST /api/payments/stripe/wallet/topup-confirm — confirma o pagamento no Stripe e credita a carteira.
 * Idempotente com o webhook payment_intent.succeeded (o saldo só é creditado uma vez por PaymentIntent).
 */
stripeRouter.post('/stripe/wallet/topup-confirm', requireAuth, asyncHandler(async (req, res) => {
  const stripe = requireStripeClient();
  const paymentIntentId = String(req.body?.paymentIntentId || '').trim();
  if (!PAYMENT_INTENT_ID.test(paymentIntentId)) {
    throw new HttpError(400, 'paymentIntentId inválido');
  }

  let intent;
  try {
    intent = await stripe.paymentIntents.retrieve(paymentIntentId);
  } catch (err) {
    if (err?.statusCode === 404 || err?.code === 'resource_missing') {
      throw new HttpError(404, 'Pagamento não encontrado');
    }
    console.error('[stripe/wallet] falha ao consultar PaymentIntent:', err.message);
    throw new HttpError(502, `Stripe não conseguiu confirmar o pagamento: ${err.message}`);
  }

  const base = walletTopupFromIntent(intent);
  if (!base || base.userId !== req.user.id) {
    // Não revelar se o pagamento existe noutra conta.
    throw new HttpError(404, 'Pagamento não encontrado');
  }

  if (intent.status !== 'succeeded') {
    const balance = getUserById(req.user.id)?.wallet_balance ?? null;
    if (intent.status === 'processing' || intent.status === 'requires_capture') {
      return res.json({ ok: false, pending: true, status: intent.status, balance });
    }
    if (intent.status === 'canceled' || intent.status === 'requires_payment_method') {
      noteFailedPayment(req.user.id, intent.id);
      throw new HttpError(409, 'O pagamento não foi concluído. Tenta novamente com outro cartão.', 'TOPUP_NOT_PAID');
    }
    return res.json({ ok: false, pending: true, status: intent.status, balance });
  }

  const verified = verifiedWalletTopup(intent);
  if (!verified) {
    console.error('[stripe/wallet] valores divergentes na recarga', paymentIntentId);
    throw new HttpError(409, 'O valor recebido não corresponde à recarga pedida. Contacta o suporte.', 'TOPUP_MISMATCH');
  }

  clearFailedPayments(req.user.id);
  const result = withTransaction(() => creditWalletTopupTx(req.user.id, verified.amountKz, verified.paymentIntentId));
  res.json({ ok: true, credited: result.credited, balance: result.balance, amountKz: verified.amountKz });
}));

/** POST /api/payments/stripe/intent — cria PaymentIntent para uma encomenda. */
stripeRouter.post('/stripe/intent', optionalAuth, asyncHandler(async (req, res) => {
  const stripe = requireStripeClient();
  if (req.user) assertNotThrottled(req.user.id);
  const code = String(req.body?.orderCode || '').trim().toUpperCase();
  if (!code) throw new HttpError(400, 'orderCode é obrigatório');
  const savedPaymentMethodId = req.body?.savedPaymentMethodId
    ? String(req.body.savedPaymentMethodId).trim()
    : null;
  if (savedPaymentMethodId && !req.user) {
    throw new HttpError(401, 'Inicia sessão para pagar com um cartão guardado', 'UNAUTHORIZED');
  }

  const order = getOrderByCode(code);
  if (!order) throw new HttpError(404, 'Encomenda não encontrada');
  if (order.payment_method !== 'stripe') {
    throw new HttpError(400, 'Esta encomenda não usa pagamento por cartão (Stripe)');
  }
  if (order.payment_status === 'paid' || order.payment_status === 'refunded') {
    throw new HttpError(409, 'Esta encomenda já foi paga ou reembolsada');
  }
  if (savedPaymentMethodId && order.user_id !== req.user.id) {
    throw new HttpError(403, 'Esta encomenda não pertence à tua conta', 'FORBIDDEN');
  }

  const totals = recomputeOrderTotal(order);
  if (!totals || totals.total !== order.total || totals.subtotal !== order.subtotal ||
      totals.deliveryFee !== order.delivery_fee || totals.discount !== order.discount) {
    console.error('[stripe] divergência de totais para', order.code, { order, totals });
    throw new HttpError(409, 'O total da encomenda não coincide com o catálogo actual');
  }

  const store = getStoreById(order.store_id);
  const user = order.user_id ? getUserById(order.user_id) : null;
  const amountMinor = totals.total * 100;

  let savedCard = null;
  if (savedPaymentMethodId) {
    if (!CARD_PAYMENT_METHOD_ID.test(savedPaymentMethodId)) {
      throw new HttpError(404, 'Cartão guardado não encontrado na tua conta', 'CARD_NOT_FOUND');
    }
    savedCard = await getOwnedCard(stripe, req.user, savedPaymentMethodId);
  }

  const intentParams = {
    amount: amountMinor,
    currency: 'aoa',
    automatic_payment_methods: { enabled: true },
    payment_method_options: { card: { request_three_d_secure: threeDsMode() } },
    metadata: { orderCode: order.code, orderId: order.id, ...(req.user ? { userId: req.user.id } : {}) }
  };
  if (user?.email) intentParams.receipt_email = user.email;
  if (savedCard) {
    // PaymentMethod já pertence a este Customer; o cliente confirma com Stripe.js
    // (confirmCardPayment com payment_method = pm_...) para suportar 3DS quando exigido.
    intentParams.customer = req.user.stripe_customer_id;
    intentParams.metadata.savedPaymentMethodId = savedCard.id;
  }

  // Stripe Connect: quando a conta Express da loja está activa, o pagamento é encaminhado
  // para o lojista (destination charge) com comissão de 5% da plataforma. Enquanto o
  // onboarding Connect não terminar, a cobrança fica na conta plataforma (não bloqueia o cliente).
  const connectActive = Boolean(store?.stripe_account_id) && store.stripe_connect_status === 'active';
  if (connectActive) {
    intentParams.transfer_data = { destination: store.stripe_account_id };
    intentParams.application_fee_amount = Math.round(amountMinor * PLATFORM_FEE_RATE);
  }

  let intent;
  try {
    intent = await stripe.paymentIntents.create(intentParams);
  } catch (err) {
    console.error('[stripe] falha ao criar PaymentIntent:', err.message);
    if (/capabilities enabled|onboarding|capabilit/i.test(err.message || '')) {
      throw new HttpError(409, 'A conta Stripe Connect desta loja ainda não concluiu o onboarding. Tenta novamente mais tarde ou escolhe outro método de pagamento.', 'STORE_CONNECT_PENDING');
    }
    throw new HttpError(502, `Stripe rejeitou o PaymentIntent: ${err.message}`);
  }

  withTransaction(() => {
    db.prepare(`
      UPDATE orders SET stripe_payment_intent_id = ?, payment_status = 'requires_payment_method', updated_at = ?
      WHERE id = ?
    `).run(intent.id, nowIso(), order.id);

    const existing = getPaymentByOrder(order.id);
    const metadata = {
      connectedAccount: connectActive ? store.stripe_account_id : null,
      applicationFeeMinor: intentParams.application_fee_amount || 0,
      savedPaymentMethodId: savedCard?.id || null
    };
    if (existing) {
      updatePaymentStatus(existing.id, 'requires_payment_method', intent.id);
      db.prepare('UPDATE payments SET metadata = ? WHERE id = ?').run(JSON.stringify(metadata), existing.id);
    } else {
      insertPayment({
        orderId: order.id,
        method: 'stripe',
        provider: 'stripe',
        providerPaymentId: intent.id,
        amount: totals.total,
        status: 'requires_payment_method',
        metadata
      });
    }
  });

  res.json({
    clientSecret: intent.client_secret,
    paymentIntentId: intent.id,
    amount: amountMinor,
    amountKz: totals.total,
    currency: 'aoa',
    ...(savedCard ? { savedPaymentMethodId: savedCard.id } : {})
  });
}));

/**
 * POST /api/webhooks/stripe
 * IMPORTANTE: montado com express.raw({ type: 'application/json' }) ANTES de express.json() em index.js.
 */
stripeWebhookRouter.post('/', asyncHandler(async (req, res) => {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  const stripe = getStripe();
  if (!secret || !stripe) {
    console.error('[stripe/webhook] STRIPE_WEBHOOK_SECRET ou STRIPE_SECRET_KEY em falta');
    throw new HttpError(503, 'Webhook Stripe não configurado', 'STRIPE_WEBHOOK_NOT_CONFIGURED');
  }
  const signature = req.headers['stripe-signature'];
  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, signature, secret);
  } catch (err) {
    console.error('[stripe/webhook] assinatura inválida:', err.message);
    throw new HttpError(400, `Assinatura do webhook inválida: ${err.message}`, 'INVALID_SIGNATURE');
  }

  const handled = withTransaction(() => {
    if (!claimWebhookEvent(event.id, event.type)) {
      return { duplicate: true };
    }

    const obj = event.data?.object || {};
    if (event.type === 'payment_intent.succeeded') {
      if (obj.metadata?.purpose === WALLET_TOPUP_PURPOSE) {
        const topup = verifiedWalletTopup(obj);
        if (!topup) {
          console.error('[stripe/webhook] recarga de carteira inválida ou com valores divergentes:', obj.id);
          return { matched: false, walletTopup: false };
        }
        clearFailedPayments(topup.userId);
        const result = creditWalletTopupTx(topup.userId, topup.amountKz, topup.paymentIntentId);
        console.log(`[stripe/webhook] recarga de carteira ${result.credited ? 'creditada' : 'já creditada'}: ${topup.amountKz} Kz (${topup.userId})`);
        return { matched: true, walletTopup: true, credited: result.credited };
      }
      const order = findOrderForIntent(obj);
      if (!order) { console.warn('[stripe/webhook] encomenda não encontrada para intent', obj.id); return { matched: false }; }
      if (obj.metadata?.userId) clearFailedPayments(obj.metadata.userId);
      const payment = getPaymentByOrder(order.id);
      db.prepare(`
        UPDATE orders SET payment_status = 'paid',
          status = CASE WHEN status IN ('pending', 'awaiting_payment') THEN 'confirmed' ELSE status END,
          stripe_payment_intent_id = COALESCE(?, stripe_payment_intent_id),
          updated_at = ? WHERE id = ?
      `).run(obj.id, nowIso(), order.id);
      if (payment) updatePaymentStatus(payment.id, 'succeeded', obj.id);
      else insertPayment({ orderId: order.id, method: 'stripe', provider: 'stripe', providerPaymentId: obj.id, amount: order.total, status: 'succeeded' });
      console.log(`[stripe/webhook] pagamento confirmado: ${order.code}`);
      return { matched: true, orderCode: order.code };
    }

    if (event.type === 'payment_intent.payment_failed') {
      if (obj.metadata?.purpose === WALLET_TOPUP_PURPOSE) {
        noteFailedPayment(String(obj.metadata?.userId || ''), obj.id);
        console.warn('[stripe/webhook] recarga de carteira falhou:', obj.id);
        return { matched: true, walletTopup: true, failed: true };
      }
      const order = findOrderForIntent(obj);
      if (!order) { console.warn('[stripe/webhook] encomenda não encontrada para intent falhada', obj.id); return { matched: false }; }
      noteFailedPayment(String(obj.metadata?.userId || ''), obj.id);
      db.prepare("UPDATE orders SET payment_status = 'failed', updated_at = ? WHERE id = ?").run(nowIso(), order.id);
      const payment = getPaymentByOrder(order.id);
      if (payment) updatePaymentStatus(payment.id, 'failed', obj.id);
      console.log(`[stripe/webhook] pagamento falhado: ${order.code}`);
      return { matched: true, orderCode: order.code };
    }

    if (event.type === 'charge.refunded') {
      const paymentIntentId = typeof obj.payment_intent === 'string' ? obj.payment_intent : obj.payment_intent?.id;
      const order = findOrderForIntent(obj) || (paymentIntentId ? findOrderForIntent({ id: paymentIntentId, metadata: obj.metadata }) : null);
      if (!order) { console.warn('[stripe/webhook] encomenda não encontrada para reembolso', obj.id); return { matched: false }; }
      const refundedKz = Math.round((obj.amount_refunded || 0) / 100);
      db.prepare(`
        UPDATE orders SET payment_status = 'refunded', status = 'refunded',
          refund_amount = ?, stripe_charge_id = COALESCE(?, stripe_charge_id), updated_at = ?
        WHERE id = ?
      `).run(refundedKz || order.total, obj.id, nowIso(), order.id);
      const payment = getPaymentByOrder(order.id);
      if (payment) updatePaymentStatus(payment.id, 'refunded', paymentIntentId || obj.id);
      console.log(`[stripe/webhook] reembolso registado: ${order.code} (${refundedKz} Kz)`);
      return { matched: true, orderCode: order.code };
    }

    if (event.type === 'account.updated') {
      const acct = event.data?.object || {};
      const store = db.prepare('SELECT id FROM stores WHERE stripe_account_id = ?').get(acct.id);
      if (!store) return { matched: false };
      const status = acct.charges_enabled && acct.payouts_enabled ? 'active' : 'pending';
      db.prepare('UPDATE stores SET stripe_connect_status = ? WHERE id = ?').run(status, store.id);
      console.log(`[stripe/webhook] conta Connect actualizada: ${store.id} -> ${status}`);
      return { matched: true, storeId: store.id, status };
    }

    return { ignored: true };
  });

  res.json({ received: true, ...handled });
}));

function findOrderForIntent(obj) {
  const code = obj.metadata?.orderCode;
  if (code) {
    const byCode = getOrderByCode(code);
    if (byCode) return byCode;
  }
  if (obj.id) {
    return db.prepare('SELECT * FROM orders WHERE stripe_payment_intent_id = ? OR stripe_charge_id = ? LIMIT 1')
      .get(obj.id, obj.id) || null;
  }
  return null;
}

/** Reembolso real via Stripe (usado por POST /api/orders/:code/refund). */
export async function refundStripeOrder(order) {
  const stripe = getStripe();
  if (!stripe || !order.stripe_payment_intent_id) {
    throw new HttpError(503, 'Reembolso Stripe indisponível: Stripe não configurado ou sem PaymentIntent', 'STRIPE_REFUND_UNAVAILABLE');
  }
  try {
    return await stripe.refunds.create({
      payment_intent: order.stripe_payment_intent_id,
      metadata: { orderCode: order.code }
    });
  } catch (err) {
    console.error('[stripe] falha no reembolso:', err.message);
    throw new HttpError(502, `Stripe rejeitou o reembolso: ${err.message}`);
  }
}

/* --- Stripe Connect (onboarding de lojistas) --- */

/** URL pública do site: PUBLIC_URL explícito ou, no Render, o URL gerado pelo serviço. */
function publicBaseUrl() {
  return (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || 'http://localhost:4000').replace(/\/$/, '');
}

function connectUrls(storeId) {
  const base = publicBaseUrl();
  return {
    refresh_url: process.env.STRIPE_CONNECT_REFRESH_URL || `${base}/api/stripe/connect/refresh?storeId=${encodeURIComponent(storeId)}`,
    return_url: process.env.STRIPE_CONNECT_RETURN_URL || `${base}/api/stripe/connect/return?storeId=${encodeURIComponent(storeId)}`
  };
}

const stripeConnectRouter = Router();

/** POST /api/stripe/connect/onboard (partner/admin) */
stripeConnectRouter.post('/onboard', requireAuth, requireRole('partner', 'admin'), asyncHandler(async (req, res) => {
  if (!isConnectEnabled()) {
    throw new HttpError(503, 'Stripe Connect não configurado: define STRIPE_CONNECT_ENABLED=true e as chaves Stripe', 'CONNECT_NOT_CONFIGURED');
  }
  const stripe = getStripe();
  const storeId = req.user.role === 'admin'
    ? String(req.body?.storeId || req.user.store_id || '')
    : String(req.user.store_id || req.body?.storeId || '');
  const store = getStoreById(storeId);
  if (!store) throw new HttpError(404, 'Loja não encontrada para este parceiro');
  if (req.user.role === 'partner' && store.id !== req.user.store_id) {
    throw new HttpError(403, 'Este parceiro não gere esta loja');
  }

  const urls = connectUrls(store.id);
  if (String(process.env.STRIPE_SECRET_KEY || '').startsWith('sk_live_') &&
      (!urls.refresh_url.startsWith('https://') || !urls.return_url.startsWith('https://'))) {
    throw new HttpError(503, 'Em modo live o Stripe exige URLs HTTPS no onboarding Connect. Define PUBLIC_URL (ou STRIPE_CONNECT_REFRESH_URL / STRIPE_CONNECT_RETURN_URL) com https://', 'CONNECT_HTTPS_REQUIRED');
  }

  let accountId = store.stripe_account_id;
  try {
    if (!accountId) {
      const account = await stripe.accounts.create({
        type: 'express',
        country: process.env.STRIPE_CONNECT_COUNTRY || 'US',
        email: req.user.email || undefined,
        capabilities: { card_payments: { requested: true }, transfers: { requested: true } },
        business_type: 'individual',
        metadata: { storeId: store.id, userId: req.user.id }
      });
      accountId = account.id;
      db.prepare("UPDATE stores SET stripe_account_id = ?, stripe_connect_status = 'pending' WHERE id = ?")
        .run(accountId, store.id);
    }
    const link = await stripe.accountLinks.create({
      account: accountId,
      type: 'account_onboarding',
      refresh_url: urls.refresh_url,
      return_url: urls.return_url
    });
    res.json({ url: link.url, accountId, storeId: store.id, status: 'pending' });
  } catch (err) {
    console.error('[stripe/connect] falha no onboarding:', err.message);
    if (/signed up for Connect|approved Connect platform setup|Connect platform setup/i.test(err.message || '')) {
      throw new HttpError(409, 'Stripe Connect ainda não está aprovado para contas live. Em Stripe Dashboard → Connect, submete o setup da plataforma e conclui a verificação de identidade exigida.', 'CONNECT_NOT_ACTIVATED');
    }
    if (/identity document|verification/i.test(err.message || '')) {
      throw new HttpError(409, 'É necessário concluir a verificação de identidade da plataforma em Stripe Dashboard → Connect antes de criar contas ligadas.', 'CONNECT_IDENTITY_REQUIRED');
    }
    throw new HttpError(502, `Stripe Connect rejeitou o onboarding: ${err.message}`);
  }
}));

/** GET /api/stripe/connect/status (partner/admin) */
stripeConnectRouter.get('/status', requireAuth, requireRole('partner', 'admin'), asyncHandler(async (req, res) => {
  if (!isConnectEnabled()) {
    throw new HttpError(503, 'Stripe Connect não configurado', 'CONNECT_NOT_CONFIGURED');
  }
  const storeId = req.user.role === 'admin'
    ? String(req.query.storeId || req.user.store_id || '')
    : String(req.user.store_id || '');
  const store = getStoreById(storeId);
  if (!store) throw new HttpError(404, 'Loja não encontrada');
  if (!store.stripe_account_id) {
    return res.json({ storeId: store.id, status: 'not_connected', chargesEnabled: false, payoutsEnabled: false });
  }
  const stripe = getStripe();
  try {
    const account = await stripe.accounts.retrieve(store.stripe_account_id);
    const status = account.charges_enabled && account.payouts_enabled ? 'active' : 'pending';
    db.prepare('UPDATE stores SET stripe_connect_status = ? WHERE id = ?').run(status, store.id);
    res.json({
      storeId: store.id,
      accountId: account.id,
      status,
      chargesEnabled: Boolean(account.charges_enabled),
      payoutsEnabled: Boolean(account.payouts_enabled),
      detailsSubmitted: Boolean(account.details_submitted),
      country: account.country
    });
  } catch (err) {
    console.error('[stripe/connect] falha ao consultar conta:', err.message);
    throw new HttpError(502, `Não foi possível consultar a conta Stripe: ${err.message}`);
  }
}));

/** Painel do parceiro no frontend (FRONTEND_URL > PUBLIC_URL / RENDER_EXTERNAL_URL > localhost). */
function partnerPanelUrl(connect) {
  const base = (process.env.FRONTEND_URL || publicBaseUrl()).replace(/\/$/, '');
  return `${base}/parceiro?connect=${encodeURIComponent(connect)}`;
}

/** URLs de retorno/refresh do onboarding Stripe: redirecionam para o painel do parceiro. */
stripeConnectRouter.get('/return', (req, res) => {
  res.redirect(302, `${partnerPanelUrl('complete')}&storeId=${encodeURIComponent(String(req.query.storeId || ''))}`);
});
stripeConnectRouter.get('/refresh', (req, res) => {
  res.redirect(302, `${partnerPanelUrl('refresh')}&storeId=${encodeURIComponent(String(req.query.storeId || ''))}`);
});

export { stripeConnectRouter };
export default stripeRouter;
