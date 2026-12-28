/* Mambos Delivered — API Express 5 (ESM) + SQLite + Stripe */
import express from 'express';
import cors from 'cors';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const SERVER_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// Em testes (NODE_ENV=test) não carregar o .env real: os testes definem o seu próprio ambiente.
if (process.env.NODE_ENV !== 'test') {
  dotenv.config({ path: join(SERVER_DIR, '.env') });
}

import { db } from './db.js';
import { authRouter } from './auth.js';
import { catalogRouter } from './routes/catalog.js';
import { ordersRouter } from './routes/orders.js';
import { adminRouter } from './routes/admin.js';
import { stripeRouter, stripeWebhookRouter, stripeConnectRouter } from './payments/stripe.js';
import { verifyWebhook } from './payments/multicaixa.js';
import { HttpError } from './utils.js';
import { rateLimit } from './rateLimit.js';

export const app = express();
app.disable('x-powered-by');

// Atrás de proxy reverso (nginx, Render/Railway/Fly/Cloudflare), usar o IP real do cliente.
const trustProxy = process.env.TRUST_PROXY;
if (trustProxy !== undefined && trustProxy !== '') {
  app.set('trust proxy', /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy === 'true' ? true : trustProxy);
} else if (process.env.NODE_ENV === 'production') {
  app.set('trust proxy', 1);
}

const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.AUTH_RATE_LIMIT_MAX || 100),
  keyPrefix: 'auth',
  message: 'Demasiadas tentativas de autenticação. Tenta novamente dentro de alguns minutos.'
});
const stripeIntentRateLimit = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: Number(process.env.STRIPE_INTENT_RATE_LIMIT_MAX || 60),
  keyPrefix: 'stripe-intent',
  message: 'Demasiados pedidos de pagamento. Aguarda alguns minutos e tenta novamente.'
});

// CORS para o frontend Angular em desenvolvimento + origens configuradas
const defaultOrigins = ['http://localhost:4200', 'http://127.0.0.1:4200'];
const allowedOrigins = new Set([
  ...defaultOrigins,
  ...(process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean)
]);
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.has(origin)) return callback(null, true);
    return callback(null, false);
  },
  credentials: true
}));

// Cabeçalhos de segurança
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(), camera=(), microphone=()');
  res.setHeader('Content-Security-Policy',
    "default-src 'self'; script-src 'self' https://js.stripe.com https://accounts.google.com; " +
    "frame-src https://js.stripe.com https://hooks.stripe.com https://m.stripe.network https://accounts.google.com; " +
    "connect-src 'self' https://api.stripe.com https://r.stripe.com https://m.stripe.com https://accounts.google.com; " +
    "img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; font-src 'self' data:");
  next();
});

// IMPORTANTE: webhook Stripe com raw body ANTES de express.json() para validar a assinatura.
app.use('/api/webhooks/stripe', express.raw({ type: 'application/json' }), stripeWebhookRouter);

app.use(express.json({ limit: '1mb' }));

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'mambos-delivered-api',
    currency: 'AOA',
    timestamp: new Date().toISOString(),
    database: 'sqlite',
    stores: db.prepare('SELECT COUNT(*) AS c FROM stores').get().c,
    products: db.prepare('SELECT COUNT(*) AS c FROM products').get().c
  });
});

app.use(
  ['/api/auth/login', '/api/auth/register', '/api/auth/request-otp', '/api/auth/verify-otp', '/api/auth/google'],
  authRateLimit
);
app.use('/api/auth', authRouter);
app.use('/api', catalogRouter);
app.use('/api/orders', ordersRouter);
app.use('/api/admin', adminRouter);
app.use('/api/payments/stripe/intent', stripeIntentRateLimit);
app.use('/api/payments/stripe/wallet', stripeIntentRateLimit);
app.use('/api/payments', stripeRouter);
app.use('/api/stripe/connect', stripeConnectRouter);

// Adaptador Multicaixa (webhook de notificação quando o gateway estiver configurado)
app.post('/api/payments/multicaixa/webhook', express.raw({ type: 'application/json' }), (req, res, next) => {
  try {
    const event = verifyWebhook(req);
    res.json({ received: true, ...event });
  } catch (err) {
    next(err);
  }
});

// API 404
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Rota API não encontrada' });
});

// Servir build Angular quando existir (SPA fallback)
const frontendDist = resolve(SERVER_DIR, '../frontend/dist/mambos-browser/browser');
const frontendIndex = join(frontendDist, 'index.html');
if (existsSync(frontendIndex)) {
  app.use(express.static(frontendDist));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
    res.sendFile(frontendIndex);
  });
}

// Tratamento global de erros
app.use((err, _req, res, _next) => {
  const status = err.status || err.statusCode || (err instanceof SyntaxError && err.body ? 400 : 500);
  if (!(err instanceof HttpError)) console.error('[api] erro:', err);
  res.status(status).json({
    // HttpError mensagens são controladas e seguras (ex.: "Stripe não configurado")
    error: err instanceof HttpError ? err.message : (status >= 500 ? 'Erro interno do servidor' : err.message),
    ...(err.code ? { code: err.code } : {}),
    ...(err.details ? { details: err.details } : {})
  });
});

export function startServer() {
  const port = Number(process.env.PORT || 4000);
  return app.listen(port, () => {
    console.log(`Mambos Delivered API a correr em http://localhost:${port}`);
    console.log(`Base de dados: ${process.env.DATABASE_PATH || './data/mambos.db'}`);
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startServer();
}

export default app;
