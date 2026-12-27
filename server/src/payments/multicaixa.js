/* Adaptador Multicaixa Express / Referência Multicaixa.
 *
 * Contrato público:
 *   createPayment(order)      -> cria cobrança Multicaixa para uma encomenda
 *   verifyWebhook(req)        -> valida e normaliza notificação do gateway
 *
 * Sem MULTICAIXA_API_KEY + MULTICAIXA_MERCHANT_ID, ambos devolvem 501
 * "gateway ainda não configurado".
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { HttpError } from '../utils.js';

export function isMulticaixaConfigured() {
  return Boolean(process.env.MULTICAIXA_API_KEY && process.env.MULTICAIXA_MERCHANT_ID);
}

export async function createPayment(order) {
  if (!isMulticaixaConfigured()) {
    throw new HttpError(501, 'gateway Multicaixa ainda não configurado', 'MULTICAIXA_NOT_CONFIGURED');
  }

  // TODO(integração real Angola):
  // 1. Definir MULTICAIXA_API_URL com o endpoint do provedor/banco (ex.: Emis / Unitel Money / BAI).
  // 2. Autenticar com MULTICAIXA_API_KEY + MULTICAIXA_MERCHANT_ID (mTLS ou OAuth conforme o contrato).
  // 3. Enviar POST com { merchantId, amount: order.total, currency: 'AOA',
  //    orderReference: order.code, phone: order.phone, method: 'EXPRESS' | 'REFERENCIA' }.
  // 4. Guardar a referência/entity+reference devolvida e o estado 'pending' na tabela payments.
  // 5. Confirmar o pagamento apenas via webhook assinado (verifyWebhook), nunca no retorno do browser.
  const apiUrl = process.env.MULTICAIXA_API_URL;
  if (!apiUrl) {
    throw new HttpError(
      501,
      'gateway Multicaixa ainda não configurado: define MULTICAIXA_API_URL e implementa o payload do provedor',
      'MULTICAIXA_INTEGRATION_PENDING'
    );
  }

  const response = await fetch(apiUrl, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${process.env.MULTICAIXA_API_KEY}`
    },
    body: JSON.stringify({
      merchantId: process.env.MULTICAIXA_MERCHANT_ID,
      orderReference: order.code,
      amount: order.total,
      currency: 'AOA',
      phone: order.phone,
      channel: 'EXPRESS'
    })
  });

  if (!response.ok) {
    console.error('[multicaixa] falha ao criar pagamento:', response.status, await response.text());
    throw new HttpError(502, 'Multicaixa rejeitou o pedido de pagamento');
  }
  const data = await response.json();
  return {
    provider: 'multicaixa',
    status: 'pending',
    providerPaymentId: data.transactionId || null,
    reference: data.reference || null,
    raw: data
  };
}

export function verifyWebhook(req) {
  if (!isMulticaixaConfigured()) {
    throw new HttpError(501, 'gateway Multicaixa ainda não configurado', 'MULTICAIXA_NOT_CONFIGURED');
  }

  // TODO(integração real): confirmar o formato exacto da assinatura do provedor
  // (HMAC-SHA256 sobre o raw body com MULTICAIXA_API_KEY, cabeçalho X-Multicaixa-Signature).
  // Rejeitar requisições com timestamp antigo para evitar replay.
  const signature = String(req.headers['x-multicaixa-signature'] || '');
  const rawBody = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : JSON.stringify(req.body || {});
  const expected = createHmac('sha256', process.env.MULTICAIXA_API_KEY).update(rawBody).digest('hex');
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new HttpError(400, 'Assinatura do webhook Multicaixa inválida');
  }

  let payload;
  try {
    payload = typeof req.body === 'string' ? JSON.parse(rawBody) : (req.body || {});
  } catch {
    throw new HttpError(400, 'Payload do webhook Multicaixa inválido');
  }
  return {
    provider: 'multicaixa',
    event: String(payload.status || payload.event || '').toLowerCase(),
    orderCode: String(payload.orderReference || payload.orderCode || ''),
    providerPaymentId: String(payload.transactionId || ''),
    amount: Number(payload.amount || 0)
  };
}

export default { createPayment, verifyWebhook, isMulticaixaConfigured };
