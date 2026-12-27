export const NEIGHBORHOODS = [
  'Maianga, Luanda',
  'Talatona, Luanda',
  'Kilamba, Luanda',
  'Ingombota, Luanda',
  'Samba, Luanda',
  'Rangel, Luanda',
  'Cazenga, Luanda',
  'Viana, Luanda',
  'Belas, Luanda',
  'Cacuaco, Luanda',
  'Sambizanga, Luanda',
  'Maculusso, Luanda',
];

export const FALLBACK_CATEGORIES = [
  { id: 'todos', label: 'Tudo', icon: '✦' },
  { id: 'restaurantes', label: 'Restaurantes', icon: '🍔' },
  { id: 'supermercados', label: 'Supermercados', icon: '🛒' },
  { id: 'farmacia', label: 'Farmácia', icon: '💊' },
  { id: 'bebidas', label: 'Bebidas', icon: '🥤' },
  { id: 'eletronicos', label: 'Eletrónicos', icon: '📱' },
  { id: 'roupas', label: 'Roupas', icon: '👕' },
];

export function formatKz(value: number | null | undefined): string {
  const n = Number(value || 0);
  return 'Kz ' + n.toLocaleString('pt-AO').replace(/\u00a0/g, ' ');
}

export function normalizeAddress(value: string): string {
  const v = value.trim();
  if (!v) return 'Luanda, Angola';
  return v.toLowerCase().includes('luanda') ? v : `${v}, Luanda`;
}

export function cardBrandLabel(brand?: string | null): string {
  const labels: Record<string, string> = {
    visa: 'Visa',
    mastercard: 'Mastercard',
    amex: 'American Express',
    discover: 'Discover',
    diners: 'Diners Club',
    jcb: 'JCB',
    unionpay: 'UnionPay',
    elo: 'Elo',
    hipercard: 'Hipercard',
  };
  const key = String(brand || '').toLowerCase();
  return labels[key] || (brand ? brand.charAt(0).toUpperCase() + brand.slice(1) : 'Cartão');
}

export function cardExpiry(expMonth?: number | null, expYear?: number | null): string {
  if (!expMonth || !expYear) return '—';
  return `${String(expMonth).padStart(2, '0')}/${String(expYear).slice(-2)}`;
}

export function paymentLabel(method?: string): string {
  const labels: Record<string, string> = {
    stripe: 'Cartão (Stripe)',
    multicaixa: 'Multicaixa Express',
    wallet: 'Carteira Mambos',
    cash: 'Dinheiro na entrega',
  };
  return labels[method || ''] || method || '—';
}

export function statusLabel(status?: string): string {
  const labels: Record<string, string> = {
    pending: 'Pendente',
    paid: 'Pago',
    requires_payment: 'A aguardar pagamento',
    requires_action: 'Autenticação necessária',
    confirmed: 'Confirmada',
    preparing: 'Em preparação',
    out_for_delivery: 'A caminho',
    delivering: 'A caminho',
    delivered: 'Entregue',
    cancelled: 'Cancelada',
    refunded: 'Reembolsada',
    failed: 'Falhou',
  };
  return labels[(status || '').toLowerCase()] || status || '—';
}

/** Backend responses may wrap arrays in { stores: [] } / { products: [] } / { data: [] }. */
export function unwrapArray<T>(res: unknown, ...keys: string[]): T[] {
  if (Array.isArray(res)) return res as T[];
  if (res && typeof res === 'object') {
    const obj = res as Record<string, unknown>;
    for (const key of [...keys, 'data', 'items', 'results']) {
      if (Array.isArray(obj[key])) return obj[key] as T[];
    }
  }
  return [];
}

export function unwrapObject<T>(res: unknown, ...keys: string[]): T {
  if (res && typeof res === 'object') {
    const obj = res as Record<string, unknown>;
    for (const key of keys) {
      if (obj[key] && typeof obj[key] === 'object') return obj[key] as T;
    }
  }
  return res as T;
}
