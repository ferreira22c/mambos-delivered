/* Autenticação: JWT HS256 (7d), OTP por telefone, register/login, Google Sign-In e carteira demo. */
import { Router } from 'express';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { randomInt } from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import {
  db, nowIso, getUserById, getUserByPhone, getUserByEmail, getUserByGoogleId,
  serializeUser, creditWallet, withTransaction, listAddresses, listWalletTransactions
} from './db.js';
import { HttpError, asyncHandler, normalizePhone, assertIntegerAmount } from './utils.js';

const DEV_JWT_SECRET = 'mambos-dev-secret-change-me';

function jwtSecret() {
  const secret = process.env.JWT_SECRET || (process.env.NODE_ENV === 'production' ? null : DEV_JWT_SECRET);
  if (!secret) throw new HttpError(500, 'JWT_SECRET não configurado no servidor');
  return secret;
}

export function signToken(user) {
  return jwt.sign(
    { sub: user.id, role: user.role, email: user.email || null, phone: user.phone || null },
    jwtSecret(),
    { algorithm: 'HS256', expiresIn: '7d' }
  );
}

function authResponse(user, extra = {}) {
  return { token: signToken(user), user: serializeUser(user), ...extra };
}

export function optionalAuth(req, _res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null;
  if (token) {
    try {
      const payload = jwt.verify(token, jwtSecret(), { algorithms: ['HS256'] });
      const user = getUserById(payload.sub);
      if (user) req.user = user;
    } catch {
      // Token inválido/expirado: segue como anónimo nas rotas opcionais.
    }
  }
  next();
}

export function requireAuth(req, _res, next) {
  optionalAuth(req, _res, () => {
    if (!req.user) return next(new HttpError(401, 'Autenticação necessária', 'UNAUTHORIZED'));
    next();
  });
}

export function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.user) return next(new HttpError(401, 'Autenticação necessária', 'UNAUTHORIZED'));
    if (!roles.includes(req.user.role)) {
      return next(new HttpError(403, 'Sem permissão para esta operação', 'FORBIDDEN'));
    }
    next();
  };
}

function createUser({ name, phone = null, email = null, passwordHash = null, googleId = null, role = 'customer', walletBalance = 0, storeId = null }) {
  const ts = nowIso();
  const id = `usr-${randomInt(100000000, 999999999)}-${Date.now().toString(36)}`;
  db.prepare(`
    INSERT INTO users (id, name, phone, email, password_hash, google_id, role, wallet_balance, store_id, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, name, phone, email, passwordHash, googleId, role, walletBalance, storeId, ts, ts);
  return getUserById(id);
}

export const authRouter = Router();

/** GET /api/auth/providers — métodos de autenticação disponíveis neste servidor. */
authRouter.get('/providers', (_req, res) => {
  res.json({
    password: true,
    // OTP por SMS só fica disponível quando existir um fornecedor SMS integrado (fora de produção usa devOtp).
    otp: process.env.NODE_ENV !== 'production',
    google: !!process.env.GOOGLE_CLIENT_ID
  });
});

/** POST /api/auth/request-otp — gera e guarda OTP de 6 dígitos (válido 10 min). */
authRouter.post('/request-otp', asyncHandler((req, res) => {
  const phone = normalizePhone(req.body?.phone);
  if (!phone) throw new HttpError(400, 'Número de telefone angolano inválido (ex.: +244923000000)');

  // Em produção o OTP só pode ser enviado quando existir um fornecedor SMS integrado.
  // Sem ele, não fingir que o SMS foi enviado.
  const isProduction = process.env.NODE_ENV === 'production';
  if (isProduction) {
    throw new HttpError(503, 'A entrada por OTP por SMS ainda não está disponível. Usa email e palavra-passe.', 'OTP_UNAVAILABLE');
  }

  const code = String(randomInt(100000, 1000000));
  const expiresAt = Date.now() + 10 * 60 * 1000;
  withTransaction(() => {
    db.prepare('UPDATE otp_codes SET used = 1 WHERE phone = ? AND used = 0').run(phone);
    db.prepare('INSERT INTO otp_codes (phone, code, expires_at, used, created_at) VALUES (?, ?, ?, 0, ?)')
      .run(phone, code, expiresAt, nowIso());
  });

  // TODO: integrar fornecedor SMS angolano (ex.: SMS gateway local / Twilio) em produção.
  console.log(`[auth] OTP dev para ${phone}: ${code}`);

  res.json({
    ok: true,
    phone,
    expiresIn: 600,
    message: 'Código OTP enviado por SMS',
    devOtp: code
  });
}));

/** POST /api/auth/verify-otp — valida OTP e cria/inicia sessão do utilizador. */
authRouter.post('/verify-otp', asyncHandler((req, res) => {
  const phone = normalizePhone(req.body?.phone);
  const code = String(req.body?.code || '').trim();
  if (!phone || !/^\d{6}$/.test(code)) {
    throw new HttpError(400, 'Telefone e código OTP de 6 dígitos são obrigatórios');
  }

  const record = db.prepare(`
    SELECT * FROM otp_codes WHERE phone = ? AND code = ? AND used = 0 AND expires_at > ?
    ORDER BY id DESC LIMIT 1
  `).get(phone, code, Date.now());
  if (!record) throw new HttpError(401, 'Código OTP inválido ou expirado');

  const user = withTransaction(() => {
    db.prepare('UPDATE otp_codes SET used = 1 WHERE id = ?').run(record.id);
    return getUserByPhone(phone) || createUser({ name: 'Utilizador Mambos', phone });
  });
  res.json(authResponse(user));
}));

/** POST /api/auth/register — registo obrigatório por email (telefone opcional). */
authRouter.post('/register', asyncHandler(async (req, res) => {
  const body = req.body || {};
  const name = String(body.name || '').trim();
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');
  const rawPhone = body.phone !== undefined && body.phone !== null ? String(body.phone).trim() : '';
  const phone = rawPhone ? normalizePhone(rawPhone) : null;

  if (!name || name.length < 2) throw new HttpError(400, 'Nome é obrigatório (mínimo 2 caracteres)');
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Email válido é obrigatório');
  if (rawPhone && !phone) throw new HttpError(400, 'Número de telefone angolano inválido');
  if (password.length < 6) throw new HttpError(400, 'Palavra-passe deve ter pelo menos 6 caracteres');
  if (getUserByEmail(email)) throw new HttpError(409, 'Este email já está registado');
  if (phone && getUserByPhone(phone)) throw new HttpError(409, 'Este número de telefone já está registado');

  const passwordHash = await bcrypt.hash(password, 10);
  const user = createUser({ name, phone, email, passwordHash });
  res.status(201).json(authResponse(user));
}));

/** POST /api/auth/login (telefone ou email + palavra-passe) */
authRouter.post('/login', asyncHandler(async (req, res) => {
  const identifier = String(req.body?.identifier || req.body?.phone || req.body?.email || '').trim();
  const password = String(req.body?.password || '');
  if (!identifier || !password) throw new HttpError(400, 'Identificador e palavra-passe são obrigatórios');

  const phone = normalizePhone(identifier);
  const user = (phone ? getUserByPhone(phone) : null) || getUserByEmail(identifier);
  if (!user || !user.password_hash || !(await bcrypt.compare(password, user.password_hash))) {
    throw new HttpError(401, 'Credenciais inválidas');
  }
  res.json(authResponse(user));
}));

/** GET /api/auth/me */
authRouter.get('/me', requireAuth, (req, res) => {
  res.json({ user: serializeUser(req.user) });
});

/** PATCH /api/auth/me — editar nome, email e/ou palavra-passe */
authRouter.patch('/me', requireAuth, asyncHandler(async (req, res) => {
  const body = req.body || {};
  const name = body.name !== undefined ? String(body.name).trim() : req.user.name;
  const email = body.email !== undefined
    ? (body.email ? String(body.email).trim().toLowerCase() : null)
    : req.user.email;
  if (name.length < 2) throw new HttpError(400, 'Nome deve ter pelo menos 2 caracteres');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Email inválido');
  if (!email && !req.user.phone) throw new HttpError(400, 'Email é obrigatório nesta conta');
  if (email && email !== req.user.email && getUserByEmail(email)) {
    throw new HttpError(409, 'Este email já está em uso');
  }

  let passwordHash = req.user.password_hash;
  if (body.password) {
    if (String(body.password).length < 6) throw new HttpError(400, 'Palavra-passe deve ter pelo menos 6 caracteres');
    passwordHash = await bcrypt.hash(String(body.password), 10);
  }

  db.prepare(`
    UPDATE users SET name = ?, email = ?, password_hash = ?, updated_at = ? WHERE id = ?
  `).run(name, email, passwordHash, nowIso(), req.user.id);
  res.json({ user: serializeUser(getUserById(req.user.id)) });
}));

/** GET/POST/DELETE /api/auth/addresses — moradas guardadas do cliente */
authRouter.get('/addresses', requireAuth, (req, res) => {
  res.json(listAddresses(req.user.id));
});

authRouter.post('/addresses', requireAuth, (req, res) => {
  const address = String(req.body?.address || '').trim();
  const label = String(req.body?.label || 'Casa').trim().slice(0, 40) || 'Casa';
  if (address.length < 3) throw new HttpError(400, 'Morada é obrigatória');
  withTransaction(() => {
    if (req.body?.isDefault) {
      db.prepare('UPDATE user_addresses SET is_default = 0 WHERE user_id = ?').run(req.user.id);
    }
    db.prepare(`
      INSERT INTO user_addresses (id, user_id, label, address, is_default, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(`addr-${Date.now().toString(36)}-${randomInt(1000, 9999)}`, req.user.id,
      label, address.slice(0, 300), req.body?.isDefault ? 1 : 0, nowIso());
  });
  res.status(201).json(listAddresses(req.user.id));
});

authRouter.delete('/addresses/:id', requireAuth, (req, res) => {
  const result = db.prepare('DELETE FROM user_addresses WHERE id = ? AND user_id = ?')
    .run(String(req.params.id), req.user.id);
  if (result.changes === 0) throw new HttpError(404, 'Morada não encontrada');
  res.json(listAddresses(req.user.id));
});

/** GET /api/auth/wallet/transactions — histórico de movimentos da carteira */
authRouter.get('/wallet/transactions', requireAuth, (req, res) => {
  res.json(listWalletTransactions(req.user.id, req.query.limit ? Number(req.query.limit) : 100));
});

/** POST /api/auth/google — verificação real do ID token do Google Sign-In. */
authRouter.post('/google', asyncHandler(async (req, res) => {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) {
    throw new HttpError(503, 'Google Sign-In não configurado: define GOOGLE_CLIENT_ID no .env');
  }
  const idToken = String(req.body?.idToken || req.body?.credential || '').trim();
  if (!idToken) throw new HttpError(400, 'idToken do Google é obrigatório');

  let payload;
  try {
    const client = new OAuth2Client(clientId);
    const ticket = await client.verifyIdToken({ idToken, audience: clientId });
    payload = ticket.getPayload();
  } catch (err) {
    console.error('[auth/google] falha ao verificar ID token:', err.message);
    throw new HttpError(401, 'Token do Google inválido ou expirado');
  }
  if (!payload || payload.email_verified !== true) {
    throw new HttpError(401, 'Conta Google não verificada');
  }

  let user = getUserByGoogleId(payload.sub) || (payload.email ? getUserByEmail(payload.email) : null);
  if (!user) {
    const phone = payload.phone_number ? normalizePhone(payload.phone_number) : null;
    user = createUser({
      name: payload.name || payload.email.split('@')[0],
      phone: phone && !getUserByPhone(phone) ? phone : null,
      email: payload.email.toLowerCase(),
      googleId: payload.sub
    });
  } else if (!user.google_id) {
    db.prepare('UPDATE users SET google_id = ?, updated_at = ? WHERE id = ?').run(payload.sub, nowIso(), user.id);
    user = getUserById(user.id);
  }
  res.json(authResponse(user));
}));

/** POST /api/auth/wallet/topup-demo — helper de desenvolvimento para carregar a carteira. */
authRouter.post('/wallet/topup-demo', requireAuth, asyncHandler((req, res) => {
  const enabled = process.env.NODE_ENV !== 'production' || process.env.ALLOW_DEMO_TOPUP === 'true';
  if (!enabled) throw new HttpError(403, 'Recarga de demonstração desactivada em produção');
  const amount = assertIntegerAmount(req.body?.amount, 'amount', { min: 100, max: 100000 });
  const balance = withTransaction(() => creditWallet(req.user.id, amount, 'demo-topup'));
  res.json({ ok: true, balance, amountAdded: amount });
}));

export default authRouter;
