# Mambos Delivered — Backend API

Backend Node.js 24 (ESM) para o marketplace angolano **Mambos Delivered** (Luanda / AOA).
Express 5 + SQLite nativo (`node:sqlite`, sem dependências compiladas) + Stripe real.
Moeda: **Kz / AOA**, valores inteiros em Kz no catálogo e encomendas; `total * 100` (2 casas decimais) no Stripe.

## Requisitos

- Node.js >= 24 (`node:sqlite` / `DatabaseSync`)
- npm >= 11

## Instalação e arranque

```powershell
cd C:\Users\ferre\mambos-delivered\server
npm install
Copy-Item .env.example .env
npm run dev          # node --watch src/index.js (http://localhost:4000)
# ou
npm start
npm test             # node --test test/*.test.js (23 testes)
```

A base de dados SQLite é criada automaticamente em `./data/mambos.db` (pasta criada se não existir),
com `PRAGMA foreign_keys = ON` e `PRAGMA journal_mode = WAL`, e semeada com as **6 lojas / 20 produtos**
exactos do protótipo `app.js` mais três utilizadores de demonstração:

| Utilizador | Telefone | Palavra-passe | Role | Notas |
| --- | --- | --- | --- | --- |
| Cliente Demo | `+244923000000` | `mambos123` | `customer` | Carteira inicial Kz 25 000 |
| Parceiro Kamba | `+244923000001` | `mambos123` | `partner` | Gere a loja `kamba` (Stripe Connect) |
| Administrador Mambos | `+244900000000` | `mambos123` | `admin` | Acesso total via `/admin` (alterar em produção) |

## Configuração `.env`

Ver `.env.example` para a lista completa:

| Variável | Descrição |
| --- | --- |
| `PORT` | Porta HTTP (default `4000`) |
| `DATABASE_PATH` | Caminho SQLite (default `./data/mambos.db`, suporta `:memory:`) |
| `JWT_SECRET` | Segredo HS256, tokens com 7 dias; obrigatório em produção |
| `STRIPE_SECRET_KEY` | Chave secreta Stripe (`sk_test_...`/`sk_live_...`); sem ela os endpoints Stripe devolvem 503 |
| `STRIPE_PUBLISHABLE_KEY` | Chave pública devolvida por `/api/payments/config` |
| `STRIPE_WEBHOOK_SECRET` | Segredo do webhook (`whsec_...`) para `constructEvent` |
| `STRIPE_CONNECT_ENABLED` | `true` activa onboarding de contas Express |
| `STRIPE_CONNECT_COUNTRY` | País da conta Express (default `US`) |
| `PUBLIC_URL` | URL público HTTPS do backend em live (default `http://localhost:4000`) |
| `FRONTEND_URL` | URL do painel para onde `/connect/return` e `/connect/refresh` redirecionam (default `PUBLIC_URL`) |
| `STRIPE_CONNECT_RETURN_URL`, `STRIPE_CONNECT_REFRESH_URL` | URLs HTTPS entregues ao Stripe no onboarding live (obrigatórios em live; ex.: `https://<túnel-ou-domínio>/api/stripe/connect/return`) |
| `STRIPE_3DS_MODE` | `automatic` (default; só pede 3DS quando o banco/SCA obriga — modo menos intrusivo), `any` ou `challenge`. Aplicado a PaymentIntents e SetupIntents (cartões guardados); o Stripe não disponibiliza um modo "off" para o 3DS exigido pelo emissor |
| `GOOGLE_CLIENT_ID` | Client ID do Google Sign-In; verificação real via `google-auth-library` |
| `MULTICAIXA_API_KEY`, `MULTICAIXA_MERCHANT_ID`, `MULTICAIXA_API_URL` | Adaptador Multicaixa |
| `CORS_ORIGINS` | Origens extra permitidas (por omissão `localhost:4200`) |
| `ALLOW_DEMO_TOPUP` | Permite `POST /api/auth/wallet/topup-demo` fora de produção |

**Segurança**: o webhook `POST /api/webhooks/stripe` é montado com `express.raw({ type: 'application/json' })` **antes** de `express.json()` para preservar o corpo exacto na verificação da assinatura.

## Stripe (cartão)

1. Configura `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY` e `STRIPE_WEBHOOK_SECRET`.
2. Encaminha eventos em desenvolvimento (com chaves live usar `--live`):

```powershell
stripe listen --live --forward-to localhost:4000/api/webhooks/stripe
```

3. Copia o `whsec_...` impresso pelo Stripe CLI para `STRIPE_WEBHOOK_SECRET` e reinicia o servidor.
4. Com chaves de teste, usa o cartão **4242 4242 4242 4242** (validade futura, CVC qualquer). Com chaves live, só cartões reais.
5. Fluxo:
   - `POST /api/orders` com `paymentMethod: "stripe"` → encomenda `MMB-xxxxxx`
   - `POST /api/payments/stripe/intent` com `{ "orderCode": "MMB-xxxxxx" }` → `clientSecret`
   - Confirmar no frontend com Stripe.js / Elements; o estado só passa a `paid` no webhook assinado.
   - O total é recalculado a partir da BD antes de criar o PaymentIntent (`amount = total * 100`, `currency: 'aoa'`).

Eventos tratados com idempotência (tabela `webhook_events`): `payment_intent.succeeded`, `payment_intent.payment_failed`, `charge.refunded`, `account.updated`.

## Cartões guardados (Stripe Customers + SetupIntents)

- A tabela `users` tem a coluna `stripe_customer_id` (adicionada automaticamente por `ensureColumn` em bases de dados existentes). É o único dado de cartão persistido no SQLite; os cartões vivem no Stripe Customer e são listados em tempo real via `paymentMethods.list`.
- `POST /api/payments/stripe/cards/setup-intent` (sessão obrigatória): cria ou reutiliza o Customer Stripe do utilizador e devolve `{ clientSecret, setupIntentId }` de um `SetupIntent` com `automatic_payment_methods`, `usage: 'on_session'` (o cartão é usado pelo próprio cliente no checkout, evitando 3DS desnecessário ao guardar) e `payment_method_options.card.request_three_d_secure = STRIPE_3DS_MODE`.
- No frontend (`/perfil` → **Cartões guardados**), o cartão é introduzido no **Stripe Card Element** e confirmado com `stripe.confirmCardSetup(clientSecret, { payment_method: { card, billing_details } })`; o 3D Secure é tratado pelo Stripe.js quando o banco exige.
- `GET /api/payments/stripe/cards` (sessão obrigatória): devolve `{ cards: [{ id, brand, last4, expMonth, expYear, funding, country, createdAt }] }`; sem Customer devolve lista vazia sem criar Customer.
- `DELETE /api/payments/stripe/cards/:id` (sessão obrigatória): valida que o `PaymentMethod` é do tipo `card` e pertence ao Customer do utilizador antes de fazer `paymentMethods.detach`; caso contrário devolve `404 CARD_NOT_FOUND` sem remover nada.
- `POST /api/payments/stripe/intent` aceita `{ orderCode, savedPaymentMethodId? }`; `savedPaymentMethodId` obriga a sessão (`401`), valida a posse do cartão (`404 CARD_NOT_FOUND`) e da encomenda (`403`) e cria o PaymentIntent com `customer = users.stripe_customer_id`. O frontend confirma com `stripe.confirmCardPayment(clientSecret, { payment_method: 'pm_...' })`. Cartões novos usados no checkout não são guardados automaticamente.
- Em live, a API Stripe não aceita números de cartão em chamadas diretas (é obrigatório usar Stripe.js/Elements no browser); a validação automática usa um cliente Stripe falso (`setStripeClientForTests`, `test/cards.test.js`) e os endpoints live foram verificados com Customers/SetupIntents cancelados sem cobranças.

## Stripe Connect (lojistas)

1. `STRIPE_CONNECT_ENABLED=true` + chaves Stripe configuradas.
2. Login como parceiro (`+244923000001` / `mambos123`) → `POST /api/stripe/connect/onboard` (role `partner` ou `admin`).
3. O servidor cria uma conta Express (`stripe.accounts.create`), guarda `stripe_account_id` na loja e devolve o URL de `accountLinks.create`.
4. Após o onboarding, `GET /api/stripe/connect/status` consulta a conta e actualiza `stripe_connect_status` (`pending` → `active`).
5. Pagamentos de lojas com conta ligada usam `transfer_data.destination = stripe_account_id` e `application_fee_amount = Math.round(total * 100 * 0.05)` (comissão de 5% da plataforma), tanto com cartão novo como com cartão guardado; enquanto a loja não está `active`, a cobrança fica na conta plataforma e o checkout não é bloqueado.
6. **Requisito live:** setup Connect aprovado + verificação de identidade em *Stripe Dashboard → Connect* (já concluído) e URLs HTTPS em `return_url`/`refresh_url` — define `STRIPE_CONNECT_RETURN_URL`/`STRIPE_CONNECT_REFRESH_URL` (ou `PUBLIC_URL` HTTPS). Angola (`AO`) não é país suportado pelo Connect; `STRIPE_CONNECT_COUNTRY=US` define o país das contas Express. Sem HTTPS em live, `/onboard` devolve `503 CONNECT_HTTPS_REQUIRED`.
7. `GET /api/stripe/connect/return|refresh` redirecionam para `${FRONTEND_URL || PUBLIC_URL}/parceiro?connect=complete|refresh`; o webhook `account.updated` actualiza `stripe_connect_status` para `active` quando `charges_enabled && payouts_enabled`.

`STRIPE_CONNECT_REFRESH_URL` e `STRIPE_CONNECT_RETURN_URL` são os URLs HTTPS entregues ao Stripe no `accountLinks.create`; por omissão usam `PUBLIC_URL`.

## Multicaixa Express / Referência Multicaixa

`src/payments/multicaixa.js` expõe `createPayment(order)` e `verifyWebhook(req)`.
Sem `MULTICAIXA_API_KEY` + `MULTICAIXA_MERCHANT_ID`, `POST /api/orders` com `paymentMethod: "multicaixa"`
devolve **501 "gateway Multicaixa ainda não configurado"** (não cria encomenda).
Com as chaves mas sem `MULTICAIXA_API_URL`, devolve 501 com instruções: é necessário definir o endpoint
contratado com o banco/provedor angolano (Emis / Unitel Money / referência bancária) e o formato de
payload/assinatura — pontos marcados com `TODO(integração real Angola)` no ficheiro.

## Resumo da API

| Método | Rota | Descrição |
| --- | --- | --- |
| GET | `/api/health` | Estado do serviço e contagens |
| GET | `/api/categories`, `/api/neighborhoods` | Categorias e bairros de Luanda |
| GET | `/api/stores?category=&q=&address=` | Lojas com `eta`, `fee`, `rating`, `tag`, `color`, `emoji`, `stripe_connect_status` |
| GET | `/api/stores/:id` | Loja + produtos |
| GET | `/api/products?storeId=&q=` | Produtos |
| POST | `/api/auth/request-otp`, `/verify-otp` | OTP por telefone (dev OTP devolvido fora de produção) |
| POST | `/api/auth/register`, `/login`, `/google` | Registo, login e Google Sign-In |
| GET/PATCH | `/api/auth/me` | Consulta/edição de perfil (nome, email, palavra-passe) |
| GET/POST/DELETE | `/api/auth/addresses` | Moradas guardadas do cliente |
| GET | `/api/auth/wallet/transactions` | Histórico de movimentos da carteira |
| POST | `/api/auth/wallet/topup-demo` | Recarga de carteira (dev) |
| POST | `/api/orders` | Cria encomenda (`stripe`, `multicaixa`, `wallet`, `cash`) |
| GET | `/api/orders/mine`, `/api/orders/store`, `/api/orders/:code` | Consulta de encomendas (cliente / loja / detalhe) |
| POST | `/api/orders/:code/cancel` | Cancelamento pelo cliente antes do preparo |
| PATCH | `/api/orders/:code/status` | Estado (parceiro/admin) |
| POST | `/api/orders/:code/refund` | Reembolso Stripe ou crédito na carteira |
| GET | `/api/admin/overview`, `/orders`, `/payments`, `/stores`, `/products`, `/users`, `/webhook-events` | Dados dos painéis parceiro/admin |
| POST/PATCH/DELETE | `/api/admin/stores`, `/api/admin/products` | CRUD de lojas e produtos |
| PATCH/POST | `/api/admin/users/:id/role`, `/api/admin/users/:id/wallet` | Papéis e ajuste de saldo (admin) |
| GET | `/api/payments/config` | `{ stripeEnabled, publishableKey, currency:'aoa', connectEnabled }` |
| POST | `/api/payments/stripe/intent` | Cria PaymentIntent (`orderCode`, `savedPaymentMethodId?`) |
| GET | `/api/payments/stripe/cards` | Lista cartões guardados do Customer (sessão) |
| POST | `/api/payments/stripe/cards/setup-intent` | Cria/reutiliza Customer e inicia SetupIntent (sessão) |
| DELETE | `/api/payments/stripe/cards/:id` | Remove cartão do próprio Customer via `detach` (sessão) |
| POST | `/api/webhooks/stripe` | Webhook assinado (raw body) |
| POST/GET | `/api/stripe/connect/onboard`, `/status` | Onboarding/estado Connect |

### Regras de negócio

- **Preços**: sempre lidos da BD; qualquer `price` enviado pelo cliente é ignorado.
- **Promoção**: `MAMBOS15` aplica 15% de desconto sobre o subtotal quando `subtotal >= 2000` Kz.
- **Total**: `subtotal + fee - discount`, inteiro em Kz.
- **Carteira**: débito dentro da mesma transacção da encomenda; `402` se saldo insuficiente; exige autenticação.
- **Encomendas de convidados**: aceites com `phone` válido (+244...); consulta posterior exige `?phone=` ou autenticação.

## Frontend Angular

Se existir `../frontend/dist/mambos-browser/browser/index.html`, o Express serve os ficheiros estáticos
e aplica SPA fallback para rotas não-API. Em desenvolvimento usa `http://localhost:4200` com CORS activo.

## Limitações conhecidas

- OTP é devolvido no corpo da resposta apenas fora de `NODE_ENV=production`; em produção é necessário integrar um fornecedor SMS (ponto `TODO` em `src/auth.js`).
- Multicaixa é um adaptador contratual (501 até configurar provedor real).
- Stripe Connect usa `STRIPE_CONNECT_COUNTRY=US` por omissão; contas angolanas dependem da disponibilidade de Stripe no país e dos requisitos de KYC.
- Cartões guardados: confirmar o fluxo visual (adicionar/remover/pagar) com um cartão real no Chrome; chamadas diretas à API live do Stripe com números de cartão são recusadas por segurança (usar sempre Stripe.js/Elements).
- A conta admin de demonstração (`+244900000000` / `mambos123`) deve ser removida ou ter a palavra-passe alterada antes de produção; o papel `admin` também pode ser atribuído a outros utilizadores via `PATCH /api/admin/users/:id/role`.
