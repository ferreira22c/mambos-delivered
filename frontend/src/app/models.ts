export interface Category {
  id: string;
  label: string;
  icon: string;
}

export interface Product {
  id: string;
  storeId?: string;
  name: string;
  description?: string;
  desc?: string;
  price: number;
  emoji?: string;
  image?: string;
  available?: boolean;
}

export interface Store {
  id: string;
  name: string;
  category: string;
  tag?: string;
  eta?: string;
  fee?: number;
  deliveryFee?: number;
  rating?: number | string;
  color?: string;
  emoji?: string;
  address?: string;
  products?: Product[];
  stripeAccountId?: string;
}

export interface CartItem {
  productId: string;
  storeId: string;
  storeName: string;
  storeFee: number;
  name: string;
  emoji: string;
  price: number;
  qty: number;
}

export interface User {
  id?: string;
  name?: string;
  phone?: string;
  email?: string;
  role?: string;
  walletBalance?: number;
  balance?: number;
  [key: string]: unknown;
}

export interface AuthResponse {
  token: string;
  user: User;
}

export interface PaymentConfig {
  stripeEnabled: boolean;
  publishableKey: string | null;
  currency: string;
  connectEnabled: boolean;
}

export interface PaymentIntentResponse {
  clientSecret: string;
  paymentIntentId?: string;
  amount?: number;
  currency?: string;
  savedPaymentMethodId?: string;
}

export interface SavedCard {
  id: string;
  brand: string;
  last4: string;
  expMonth: number | null;
  expYear: number | null;
  funding?: string | null;
  country?: string | null;
  createdAt?: string | null;
}

export interface SetupIntentResponse {
  clientSecret: string;
  setupIntentId?: string;
}

export interface WalletTopupIntentResponse {
  clientSecret: string;
  paymentIntentId: string;
  amount: number;
  amountKz: number;
  currency: string;
  savedPaymentMethodId?: string;
}

export interface WalletTopupConfirmResponse {
  ok: boolean;
  pending?: boolean;
  credited?: boolean;
  balance?: number | null;
  amountKz?: number;
  status?: string;
}

export type PaymentMethod = 'stripe' | 'multicaixa' | 'wallet' | 'cash';

export interface OrderItem {
  productId?: string;
  name?: string;
  qty: number;
  price?: number;
  unitPrice?: number;
  lineTotal?: number;
  emoji?: string;
}

export interface Order {
  code: string;
  status?: string;
  paymentStatus?: string;
  paymentMethod?: PaymentMethod | string;
  storeId?: string;
  storeName?: string;
  items?: OrderItem[];
  subtotal?: number;
  deliveryFee?: number;
  discount?: number;
  total?: number;
  address?: string;
  phone?: string;
  notes?: string;
  createdAt?: string;
  handoff?: string;
  message?: string;
  [key: string]: unknown;
}

export interface CreateOrderPayload {
  storeId: string;
  items: { productId: string; qty: number }[];
  address: string;
  phone: string;
  notes?: string;
  paymentMethod: PaymentMethod;
  promoCode?: string;
}

export interface ConnectStatus {
  connected?: boolean;
  onboarded?: boolean;
  chargesEnabled?: boolean;
  payoutsEnabled?: boolean;
  [key: string]: unknown;
}
