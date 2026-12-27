/* Cálculo de totais em Kz inteiros — única fonte de verdade (servidor). */
import { getStoreById, getOrderItems } from './db.js';

export const PROMO_CODE = 'MAMBOS15';
export const MIN_SUBTOTAL_FOR_PROMO = 2000;
export const PROMO_PERCENT = 15;
export const PLATFORM_FEE_RATE = Math.min(1, Math.max(0, (Number(process.env.STRIPE_PLATFORM_FEE_PERCENT ?? 5) || 5) / 100));

export function computeTotals({ lines, store, promoCode = null }) {
  const subtotal = lines.reduce((sum, line) => sum + line.unitPrice * line.qty, 0);
  const deliveryFee = store.fee;
  const normalizedPromo = promoCode ? String(promoCode).trim().toUpperCase() : null;
  const discount = normalizedPromo === PROMO_CODE && subtotal >= MIN_SUBTOTAL_FOR_PROMO
    ? Math.round(subtotal * (PROMO_PERCENT / 100))
    : 0;
  const total = Math.max(0, subtotal + deliveryFee - discount);
  return { subtotal, deliveryFee, discount, total, promoCode: normalizedPromo };
}

/** Recalcula o total de uma encomenda a partir da BD para impedir adulteração no checkout. */
export function recomputeOrderTotal(order) {
  const store = getStoreById(order.store_id);
  if (!store) return null;
  const items = getOrderItems(order.id);
  const lines = items.map((i) => ({ unitPrice: i.unitPrice, qty: i.qty }));
  return computeTotals({ lines, store, promoCode: order.promo_code });
}
