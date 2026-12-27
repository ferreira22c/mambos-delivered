/* Utilitários partilhados pela API Mambos Delivered */

export class HttpError extends Error {
  constructor(status, message, code = null, details = null) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

/**
 * Normaliza números de telefone angolanos para E.164 (+2449XXXXXXXX).
 * Aceita "923000000", "244923000000" e "+244 923 000 000".
 */
export function normalizePhone(input) {
  if (typeof input !== 'string') return null;
  let digits = input.replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) digits = digits.slice(1);
  if (digits.startsWith('244') && digits.length === 12) digits = digits.slice(3);
  if (!/^9\d{8}$/.test(digits)) return null;
  return `+244${digits}`;
}

export function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function formatKz(value) {
  return `Kz ${Number(value).toLocaleString('pt-AO').replace(/\u00a0/g, ' ')}`;
}

/** Valor inteiro em Kz (AOA sem cêntimos no catálogo). */
export function assertIntegerAmount(value, field = 'amount', { min = 1, max = 1_000_000 } = {}) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new HttpError(400, `${field} deve ser um número inteiro em Kz entre ${min} e ${max}`);
  }
  return n;
}
