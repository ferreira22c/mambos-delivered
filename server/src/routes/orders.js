/* Encomendas: criação (preços sempre validados na BD), consulta, estado e reembolsos. */
import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import {
  db, nowIso, generateOrderCode, getStoreById, getProductById, getOrderByCode,
  getOrderItems, hydrateOrder, listOrdersByUser, listOrders, getUserById, creditWallet,
  debitWallet, insertPayment, getPaymentByOrder, updatePaymentStatus, withTransaction
} from '../db.js';
import { computeTotals, PROMO_CODE } from '../pricing.js';
import { optionalAuth, requireAuth, requireRole } from '../auth.js';
import { createPayment } from '../payments/multicaixa.js';
import { refundStripeOrder } from '../payments/stripe.js';
import { HttpError, asyncHandler, normalizePhone, isPlainObject } from '../utils.js';

export const ordersRouter = Router();

const PAYMENT_METHODS = new Set(['stripe', 'multicaixa', 'wallet', 'cash']);
const ORDER_STATUSES = new Set(['pending', 'confirmed', 'preparing', 'out_for_delivery', 'delivered', 'cancelled', 'refunded']);

/** POST /api/orders */
ordersRouter.post('/', optionalAuth, asyncHandler(async (req, res) => {
  const body = req.body || {};
  const storeId = String(body.storeId || '').trim();
  const store = getStoreById(storeId);
  if (!store) throw new HttpError(404, 'Loja não encontrada');

  if (!Array.isArray(body.items) || body.items.length === 0) {
    throw new HttpError(400, 'É obrigatório incluir pelo menos um item');
  }

  // Agrega quantidades por produto e valida preços ONLY a partir da base de dados.
  const quantities = new Map();
  for (const item of body.items) {
    if (!isPlainObject(item)) throw new HttpError(400, 'Item inválido');
    const productId = String(item.productId || '').trim();
    const qty = Number(item.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > 99) {
      throw new HttpError(400, 'Quantidade deve ser um inteiro entre 1 e 99');
    }
    const product = getProductById(productId);
    if (!product || product.store_id !== store.id) {
      throw new HttpError(400, `Produto "${productId}" não disponível nesta loja`);
    }
    quantities.set(productId, { product, qty: (quantities.get(productId)?.qty || 0) + qty });
  }
  const lines = [...quantities.values()].map(({ product, qty }) => ({
    product,
    qty,
    unitPrice: product.price,
    lineTotal: product.price * qty
  }));

  const promoCode = body.promoCode ? String(body.promoCode).trim().toUpperCase() : null;
  if (promoCode && promoCode !== PROMO_CODE) {
    throw new HttpError(400, 'Código promocional inválido (experimenta MAMBOS15)');
  }
  const paymentMethod = body.paymentMethod ? String(body.paymentMethod).trim().toLowerCase() : 'cash';
  if (!PAYMENT_METHODS.has(paymentMethod)) {
    throw new HttpError(400, `Método de pagamento inválido: ${paymentMethod}`);
  }

  const phone = normalizePhone(body.phone || req.user?.phone);
  if (!phone) throw new HttpError(400, 'Telefone de contacto angolano é obrigatório (ex.: +244923000000)');
  const address = String(body.address || 'Luanda, Angola').trim();
  if (address.length < 3) throw new HttpError(400, 'Morada de entrega é obrigatória');
  const notes = String(body.notes || '').trim().slice(0, 500);

  const totals = computeTotals({ lines, store, promoCode });
  const code = generateOrderCode();
  const userId = req.user?.id || null;

  if (paymentMethod === 'wallet' && !userId) {
    throw new HttpError(401, 'Autenticação necessária para pagar com a Carteira Mambos');
  }

  // Multicaixa: cria cobrança no gateway antes de gravar a encomenda (devolve 501 se não configurado).
  let gatewayPayment = null;
  if (paymentMethod === 'multicaixa') {
    gatewayPayment = await createPayment({ code, total: totals.total, phone, address, storeId: store.id });
  }

  const result = withTransaction(() => {
    if (paymentMethod === 'wallet') {
      const balance = debitWallet(userId, totals.total, `compra:${store.name}`, code);
      if (balance === false) {
        throw new HttpError(402, 'Saldo insuficiente na Carteira Mambos', 'INSUFFICIENT_WALLET');
      }
    }

    const orderId = randomUUID();
    const ts = nowIso();
    const paymentStatus = paymentMethod === 'wallet' ? 'paid'
      : paymentMethod === 'stripe' ? 'requires_payment_method'
      : 'pending';
    const status = paymentMethod === 'wallet' || paymentMethod === 'cash' ? 'confirmed' : 'pending';

    db.prepare(`
      INSERT INTO orders
        (id, code, user_id, store_id, address, phone, notes, payment_method, payment_status, status,
         subtotal, delivery_fee, discount, total, promo_code, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      orderId, code, userId, store.id, address, phone, notes, paymentMethod, paymentStatus, status,
      totals.subtotal, totals.deliveryFee, totals.discount, totals.total, totals.promoCode, ts, ts
    );

    const insertItem = db.prepare(`
      INSERT INTO order_items (order_id, product_id, name, emoji, unit_price, qty, line_total)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    for (const line of lines) {
      insertItem.run(orderId, line.product.id, line.product.name, line.product.emoji,
        line.unitPrice, line.qty, line.lineTotal);
    }

    const payment = insertPayment({
      orderId,
      method: paymentMethod,
      provider: paymentMethod === 'stripe' ? 'stripe' : paymentMethod === 'multicaixa' ? 'multicaixa' : 'mambos',
      providerPaymentId: gatewayPayment?.providerPaymentId || null,
      amount: totals.total,
      status: paymentStatus,
      metadata: gatewayPayment ? { reference: gatewayPayment.reference || null } : null
    });

    return { order: hydrateOrder(getOrderByCode(code)), payment: { id: payment.id, status: payment.status, reference: gatewayPayment?.reference || null } };
  });

  res.status(201).json({
    ...result,
    promoApplied: totals.discount > 0,
    promoNote: promoCode === PROMO_CODE && totals.discount === 0
      ? 'MAMBOS15 requer subtotal mínimo de Kz 2 000'
      : null,
    ...(paymentMethod === 'stripe'
      ? { nextAction: { type: 'stripe_intent', endpoint: '/api/payments/stripe/intent', orderCode: code } }
      : {})
  });
}));

/** GET /api/orders/mine */
ordersRouter.get('/mine', requireAuth, (req, res) => {
  res.json(listOrdersByUser(req.user.id, req.user.phone));
});

/** GET /api/orders/store?status= — encomendas da loja do parceiro (ou todas, para admin) */
ordersRouter.get('/store', requireAuth, requireRole('partner', 'admin'), (req, res) => {
  const storeId = req.user.role === 'partner' ? req.user.store_id : (req.query.storeId ? String(req.query.storeId) : null);
  res.json(listOrders({ storeId, status: req.query.status ? String(req.query.status) : null }));
});

/** POST /api/orders/:code/cancel — cancelamento pelo cliente (apenas antes do preparo/pagamento) */
ordersRouter.post('/:code/cancel', requireAuth, (req, res, next) => {
  const order = getOrderByCode(String(req.params.code || '').trim().toUpperCase());
  if (!order) return next(new HttpError(404, 'Encomenda não encontrada'));
  const isOwner = order.user_id === req.user.id || (req.user.phone && req.user.phone === order.phone);
  if (!isOwner && req.user.role !== 'admin') {
    return next(new HttpError(403, 'Esta encomenda não te pertence', 'FORBIDDEN'));
  }
  if (!['pending', 'confirmed'].includes(order.status)) {
    return next(new HttpError(409, 'Esta encomenda já está em preparo ou finalizada e não pode ser cancelada'));
  }
  if (order.payment_status === 'paid') {
    return next(new HttpError(409, 'Encomenda já paga: pede um reembolso em vez de cancelar'));
  }
  const updated = withTransaction(() => {
    db.prepare("UPDATE orders SET status = 'cancelled', payment_status = 'cancelled', updated_at = ? WHERE id = ?")
      .run(nowIso(), order.id);
    const payment = getPaymentByOrder(order.id);
    if (payment) updatePaymentStatus(payment.id, 'cancelled');
    return hydrateOrder(getOrderByCode(order.code));
  });
  res.json(updated);
});

/** GET /api/orders/:code */
ordersRouter.get('/:code', optionalAuth, (req, res, next) => {
  const order = getOrderByCode(String(req.params.code || '').trim().toUpperCase());
  if (!order) return next(new HttpError(404, 'Encomenda não encontrada'));

  const isAdmin = req.user?.role === 'admin';
  const isPartnerOwner = req.user?.role === 'partner' && req.user.store_id === order.store_id;
  const isOwner = req.user && (req.user.id === order.user_id || (req.user.phone && req.user.phone === order.phone));
  const phoneMatch = req.query.phone && normalizePhone(req.query.phone) === order.phone;
  if (!isAdmin && !isPartnerOwner && !isOwner && !phoneMatch) {
    return next(new HttpError(403, 'Não tens permissão para ver esta encomenda', 'FORBIDDEN'));
  }
  res.json(hydrateOrder(order));
});

/** PATCH /api/orders/:code/status (parceiro/admin) */
ordersRouter.patch('/:code/status', requireAuth, requireRole('partner', 'admin'), (req, res, next) => {
  const order = getOrderByCode(String(req.params.code || '').trim().toUpperCase());
  if (!order) return next(new HttpError(404, 'Encomenda não encontrada'));
  if (req.user.role === 'partner' && req.user.store_id !== order.store_id) {
    return next(new HttpError(403, 'Esta encomenda pertence a outra loja'));
  }
  const status = String(req.body?.status || '').trim().toLowerCase();
  if (!ORDER_STATUSES.has(status)) return next(new HttpError(400, 'Estado de encomenda inválido'));

  const updated = withTransaction(() => {
    const paymentStatus = status === 'delivered' && order.payment_method === 'cash' ? 'paid' : order.payment_status;
    db.prepare('UPDATE orders SET status = ?, payment_status = ?, updated_at = ? WHERE id = ?')
      .run(status, paymentStatus, nowIso(), order.id);
    if (status === 'delivered' && order.payment_method === 'cash') {
      const payment = getPaymentByOrder(order.id);
      if (payment) updatePaymentStatus(payment.id, 'paid');
    }
    return hydrateOrder(getOrderByCode(order.code));
  });
  res.json(updated);
});

/** POST /api/orders/:code/refund — Stripe refund para cartão, crédito na carteira caso contrário. */
ordersRouter.post('/:code/refund', requireAuth, requireRole('partner', 'admin'), asyncHandler(async (req, res, next) => {
  const order = getOrderByCode(String(req.params.code || '').trim().toUpperCase());
  if (!order) return next(new HttpError(404, 'Encomenda não encontrada'));
  if (req.user.role === 'partner' && req.user.store_id !== order.store_id) {
    return next(new HttpError(403, 'Esta encomenda pertence a outra loja'));
  }
  if (order.status === 'refunded' || order.payment_status === 'refunded') {
    return next(new HttpError(409, 'Esta encomenda já foi reembolsada'));
  }

  let stripeRefund = null;
  if (order.payment_method === 'stripe') {
    stripeRefund = await refundStripeOrder(order);
  }

  const result = withTransaction(() => {
    let walletBalance = null;
    if (order.payment_method !== 'stripe' && order.user_id) {
      walletBalance = creditWallet(order.user_id, order.total, `reembolso:${order.code}`, order.code);
    }
    db.prepare(`
      UPDATE orders SET status = 'refunded', payment_status = 'refunded', refund_amount = ?, updated_at = ?
      WHERE id = ?
    `).run(order.total, nowIso(), order.id);
    const payment = getPaymentByOrder(order.id);
    if (payment) updatePaymentStatus(payment.id, 'refunded', stripeRefund?.id || null);
    return {
      order: hydrateOrder(getOrderByCode(order.code)),
      refund: {
        amount: order.total,
        method: order.payment_method === 'stripe' ? 'stripe' : 'wallet',
        stripeRefundId: stripeRefund?.id || null,
        walletBalance
      }
    };
  });
  res.json(result);
}));

export default ordersRouter;
