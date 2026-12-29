# Mambos Delivered — aplicação completa

Super app de entregas para Luanda (Angola): **Angular 22 + Node.js/Express + SQLite + Stripe** (PaymentIntents, Elements, cartões guardados com Customers/SetupIntents e Connect), com autenticação (OTP / Google), carteira, Multicaixa Express (adaptador) e PWA.

## Estrutura

| Pasta | Descrição |
|---|---|
| `index.html`, `styles.css`, `app.js`, `manifest.json`, `sw.js`, `assets/` | Protótipo estático original (referência visual, abre direto no navegador) |
| `frontend/` | Aplicação Angular 22 (UI, carrinho, checkout com Stripe Elements e cartões guardados, auth, PWA) |
| `server/` | API Express 5 + SQLite (`node:sqlite`), JWT, Stripe PaymentIntents + Customers/SetupIntents + webhooks + Connect |
| `DEPLOY.md` | Guia de produção (Stripe Connect, nginx/HTTPS, checklist de go-live) |

## Arquitetura de pagamentos (Stripe)

1. O cliente escolhe **Cartão (Stripe)** no checkout e preenche o cartão **dentro do Stripe Elements** (iframe PCI — o cartão nunca passa pelo nosso servidor).
2. `POST /api/orders` cria a encomenda no SQLite com o total calculado **no servidor** (em Kz inteiros).
3. `POST /api/payments/stripe/intent` cria um `PaymentIntent` em **AOA** (`amount = total × 100`, moeda de 2 decimais), com `automatic_payment_methods` e, se a loja tiver conta Connect, `transfer_data.destination` + `application_fee_amount` (comissão da plataforma, configurável).
4. O frontend confirma com `stripe.confirmCardPayment(clientSecret, ...)` (incluindo 3D Secure quando exigido).
5. O Stripe envia o evento ao webhook `POST /api/webhooks/stripe`, que verifica a assinatura com `STRIPE_WEBHOOK_SECRET` e atualiza a encomenda e a tabela `payments` de forma idempotente.
6. `POST /api/orders/:code/refund` reembolsa via Stripe (ou credita a carteira nos outros métodos).

> **Moeda:** o Stripe suporta **AOA (Kwanza)** como moeda de apresentação (2 decimais). A liquidação/payout depende do país da conta Stripe; cenário assumido: conta plataforma nos EUA (`STRIPE_CONNECT_COUNTRY=US`) e lojas em Stripe Connect Express.

### Cartões guardados (Stripe Customers + SetupIntents)

1. Com sessão iniciada, o cliente abre **A minha conta → Cartões guardados** e escolhe **Adicionar cartão**.
2. `POST /api/payments/stripe/cards/setup-intent` cria (ou reutiliza) um **Stripe Customer** para o utilizador, persiste apenas `users.stripe_customer_id` no SQLite e devolve o `clientSecret` de um `SetupIntent` (`usage: on_session`, 3DS `automatic` — só quando o banco exige).
3. O frontend confirma com `stripe.confirmCardSetup(clientSecret, { payment_method: { card, billing_details } })` dentro do **Stripe Card Element**; os dados do cartão nunca passam pelo servidor Mambos. Se o banco exigir, o 3D Secure é tratado pelo Stripe.js.
4. `GET /api/payments/stripe/cards` lista os cartões do Customer (marca, últimos 4 dígitos, validade, tipo) diretamente do Stripe; não há duplicação de cartões no SQLite. `DELETE /api/payments/stripe/cards/:id` faz `detach` apenas se o `PaymentMethod` pertencer ao Customer do utilizador autenticado.
5. No checkout com sessão iniciada, os cartões guardados aparecem como opção de pagamento. `POST /api/payments/stripe/intent` aceita `savedPaymentMethodId` (obriga a sessão e valida a posse do cartão e da encomenda) e cria o `PaymentIntent` com `customer`; o frontend confirma com `stripe.confirmCardPayment(clientSecret, { payment_method: pm_... })` (3DS incluído quando exigido).
6. Os cartões só são guardados através do fluxo explícito do perfil; um pagamento com cartão novo no checkout não guarda o cartão automaticamente.

### Adicionar dinheiro à Carteira Mambos (Stripe)

1. Com sessão iniciada, o cliente abre **A minha conta → Adicionar dinheiro**, escolhe um valor entre **Kz 500 e Kz 500 000** (presets ou valor livre), e paga com um **cartão novo** (Stripe Card Element) ou um **cartão guardado** (lista da conta).
2. `POST /api/payments/stripe/wallet/topup-intent` cria um `PaymentIntent` em **AOA** (`amount = valor × 100`) na conta plataforma (sem transferência para lojas Connect), com `metadata.purpose = wallet_topup`, `userId` e `topupAmountKz`. Com cartão guardado valida a posse do `PaymentMethod` e associa o `Customer`; com cartão novo não associa `Customer` (o cartão não fica guardado).
3. O frontend confirma com `stripe.confirmCardPayment` (3DS `automatic` incluído quando exigido) e chama `POST /api/payments/stripe/wallet/topup-confirm`.
4. O saldo só é creditado quando o `PaymentIntent` está `succeeded`, em AOA e com `amount`/`amount_received` iguais ao valor pedido. O crédito é feito de forma atómica e **idempotente por `PaymentIntent`** (o ID fica em `wallet_transactions.order_code`), tanto na confirmação como no webhook `payment_intent.succeeded`; eventos repetidos ou valores divergentes não creditam. Falhas (`payment_intent.payment_failed`) e estados `processing` não alteram o saldo.
5. Se o pagamento ficar `processing`, a UI mostra o aviso e o botão **Já paguei · confirmar saldo**; o webhook também credita automaticamente quando o banco confirmar.
6. **Proteção contra tentativas em rajada (card testing):** depois de **3 falhas** do mesmo utilizador em 15 minutos (webhooks `payment_intent.payment_failed` ou confirmação de pagamento não concluído), novas criações de `PaymentIntent`/`SetupIntent` desse utilizador devolvem `429 TOO_MANY_FAILED_PAYMENTS` até a janela passar ou houver um pagamento bem-sucedido (ajustável com `STRIPE_FAILED_PAYMENT_MAX`). A criação de `SetupIntent` (guardar cartão) está ainda limitada a **5 por utilizador em 15 minutos** (`429 TOO_MANY_CARD_ATTEMPTS`, ajustável com `STRIPE_SETUP_INTENT_MAX`). Os erros de cartão/3DS são traduzidos para pt-AO na UI (incluindo `card_declined`/`generic_decline`, com sugestão de outro cartão, Multicaixa Express, Carteira Mambos ou dinheiro na entrega) e, se o cliente trocar de método depois de uma tentativa falhada, o checkout cria uma nova encomenda com o método escolhido.

> **“Bloqueado pela Stripe” (`highest_risk_level`):** o Stripe bloqueia o pagamento antes de o enviar à rede, por risco, independentemente da configuração do Radar. Não se resolve por código: é preciso alinhar o perfil de negócio da conta Stripe (URL, descrição, email de apoio, descritor) com o Mambos Delivered e falar com o Stripe Support. A proteção de rajadas acima evita que tentativas repetidas continuem a alimentar esse risco.

## Configuração rápida

### 1. Backend

```powershell
cd server
npm install
Copy-Item .env.example .env
# editar .env com as tuas chaves Stripe (nunca as partilhes no chat)
npm run dev          # http://localhost:4000
```

Variáveis essenciais em `server/.env`:

```env
PORT=4000
JWT_SECRET=<chave longa e aleatória>
PUBLIC_URL=http://localhost:4000

STRIPE_SECRET_KEY=sk_test_...
STRIPE_PUBLISHABLE_KEY=pk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...
STRIPE_3DS_MODE=automatic
STRIPE_CONNECT_ENABLED=true
STRIPE_CONNECT_COUNTRY=US
STRIPE_PLATFORM_FEE_PERCENT=5

GOOGLE_CLIENT_ID=...        # opcional, Google Sign-In
MULTICAIXA_API_KEY=...      # opcional, adaptador pronto a ligar
MULTICAIXA_MERCHANT_ID=...
```

Sem `STRIPE_SECRET_KEY`, a API arranca normalmente e os restantes métodos funcionam; o checkout Stripe devolve `503` com mensagem clara.

### 2. Webhooks locais (Stripe CLI)

```powershell
stripe login
stripe listen --forward-to localhost:4000/api/webhooks/stripe
# copiar o whsec_... para STRIPE_WEBHOOK_SECRET
stripe trigger payment_intent.succeeded
```

Cartão de teste: `4242 4242 4242 4242`, qualquer validade futura, qualquer CVC.
Cartão com 3D Secure: `4000 0025 0000 3155`.

### 3. Frontend

```powershell
cd frontend
npm install
npm start          # http://localhost:4200 (proxy /api -> localhost:4000)
npm run build      # gera dist/mambos-browser/browser
```

### 4. Produção (mesmo domínio)

```powershell
cd frontend; npm run build
cd ..\server; npm start
```

O Express serve `frontend/dist/mambos-browser/browser` + `/api` no mesmo domínio, necessário para webhooks e OAuth. Ver `DEPLOY.md` para nginx, HTTPS, Cloudflare e checklist de go-live.

## Contas de demonstração (seed)

| Perfil | Telefone | Palavra-passe | Notas |
|---|---|---|---|
| Cliente | `+244923000000` | `mambos123` | Carteira com Kz 25 000 |
| Parceiro (Kamba Grill & Bar) | `+244923000001` | `mambos123` | Área `/parceiro`, onboarding Stripe Connect |
| Administrador | `+244900000000` | `mambos123` | Painel `/admin` (gestão total) |

Também podes entrar por **OTP** (o código é mostrado na resposta fora de produção) ou **Google Sign-In** (com `GOOGLE_CLIENT_ID`).

## Áreas por perfil (abas no cabeçalho)

| Perfil | Páginas | Funcionalidades |
|---|---|---|
| **Cliente** | `/`, `/perfil`, `/encomendas`, `/checkout` | Editar dados/palavra-passe, **cartões guardados** (adicionar/remover com Stripe Elements + SetupIntent), moradas guardadas, histórico de movimentos da carteira + **adicionar dinheiro com cartão (Stripe)**, repetir pedido, cancelar encomenda antes do preparo, promo `MAMBOS15` |
| **Parceiro** | `/parceiro` | Encomendas da loja (filtro por estado, mudança de estado, reembolso), catálogo (criar/editar/preço/disponibilidade/eliminar produtos), dados da loja (ETA, taxa, tag, morada), pagamentos da loja, Stripe Connect |
| **Administrador** | `/admin` (e `/parceiro`) | Tudo do parceiro + todas as lojas/encomendas/pagamentos, gestão de utilizadores (papéis e lojas), ajuste manual de carteiras, eventos de webhooks |

O backend aplica isolamento por papel: `requireRole('partner', 'admin')` e verificação de `store_id` em cada operação; um parceiro nunca acede a dados de outra loja.

### Endpoints de gestão

- `GET /api/admin/overview`, `/orders`, `/payments`, `/stores`, `/products`, `/webhook-events`, `/users`
- `POST|PATCH|DELETE /api/admin/stores` e `/api/admin/products`
- `PATCH /api/admin/users/:id/role`, `POST /api/admin/users/:id/wallet`
- `GET /api/orders/store`, `PATCH /api/orders/:code/status`, `POST /api/orders/:code/refund`
- `POST /api/orders/:code/cancel`, `PATCH /api/auth/me`, `GET|POST|DELETE /api/auth/addresses`, `GET /api/auth/wallet/transactions`

## Métodos de pagamento

| Método | Estado |
|---|---|
| **Cartão — Stripe PaymentIntents + Elements + 3DS** | Implementado e configurado em live (`sk_live_`/`pk_live_`/`whsec_` em `server/.env`) |
| **Cartões guardados — Stripe Customers + SetupIntents** | Implementado (perfil + checkout): listar, adicionar via Card Element/`confirmCardSetup`, remover e pagar com cartão guardado via `confirmCardPayment`; backend validado em live (Customer/SetupIntent), falta confirmar com cartão real no Chrome |
| **Stripe Connect Express** (lojas recebem, plataforma cobra comissão) | Setup Connect **completo** (modelo Marketplace + Connect Platform Agreement aceite); conta Express `acct_1UrFNoE1toFmJk1J` criada para a loja `kamba`, onboarding pendente |
| **Carteira Mambos** (saldo em SQLite) | Implementado; recarga com cartão via Stripe (`topup-intent` + `topup-confirm` + webhook idempotente) |
| **Dinheiro na entrega** | Implementado |
| **Multicaixa Express / Referência Multicaixa** | Adaptador com interface pronta; requer credenciais do PSP angolano |

## Validação efectuada

- Backend: `npm test` → **30/30 testes** (seed, catálogo, OTP/auth, totais/promo, carteira, moradas, perfil, cancelamento, painéis parceiro/admin, isolamento por loja, webhooks assinados e idempotentes, `account.updated` do Connect, reembolsos, cartões guardados: Customer/SetupIntent, listagem, remoção só do próprio cartão, pagamento com cartão guardado, comissão Connect e recriação de Customer removido; recarga da carteira: validação de valor/sessão, PaymentIntent AOA sem Customer para cartão novo, posse do cartão guardado, crédito único por PaymentIntent, estados pendentes/falhados, valores divergentes, webhook idempotente e bloqueio `429` após 3 falhas seguidas). Os testes não carregam o `.env` real (`NODE_ENV=test`).
- Frontend: `npm run build` → compilação Angular 22 sem erros; `dist/mambos-browser/browser` servido pelo Express.
- Navegador (fluxo real contra a API): morada → loja → carrinho → `MAMBOS15` → checkout **Dinheiro na entrega** e **Carteira Mambos** → confirmação e histórico → saldo da carteira actualizado (Kz 25 000 → Kz 21 700), **0 erros na consola**.
- **Cartão (Stripe, live)**: chaves live configuradas em `server/.env`; `PaymentIntent` real em AOA criado e cancelado sem movimentos de dinheiro; webhook assinado com o `STRIPE_WEBHOOK_SECRET` validado localmente (`200` para assinatura válida, `400` para inválida) via Stripe CLI (`stripe listen --live`). A opção **Cartão (Stripe) Visa / Mastercard** aparece no checkout; falta apenas confirmar o pagamento com um cartão Visa real no Chrome (o browser in-app não carrega `js.stripe.com`). Enquanto uma loja não tem Connect activo, o pagamento fica na conta plataforma (sem bloquear o cliente).
- **Cartões guardados (Stripe, live)**: `stripe_customer_id` adicionado à tabela `users` (migração automática); `POST /api/payments/stripe/cards/setup-intent` cria/reutiliza Customer e devolve `clientSecret` de um SetupIntent live em AOA (`usage: on_session`, 3DS `automatic`); `GET /api/payments/stripe/cards` devolve a lista (vazia sem cartões); `DELETE /api/payments/stripe/cards/pm_...` e `POST /api/payments/stripe/intent` com cartão inexistente devolvem `404 CARD_NOT_FOUND`; sem sessão devolvem `401`. Os SetupIntents de teste foram cancelados sem cobranças. Falta apenas confirmar o fluxo visual com um cartão Visa/Mastercard real no Chrome (o browser in-app não carrega `js.stripe.com`; a API live do Stripe não aceita números de cartão em chamadas diretas).
- **Simulação E2E de cliente com cartão (isolada, sem chaves live)**: Chromium real (Playwright) contra o backend Express + SQLite em memória e um Stripe simulado local (stub de teste, sem rede Stripe): login cliente demo → `/perfil` → **Cartões guardados** → `confirmCardSetup` com 4242 → cartão listado (Visa •••• 4242) → loja Kamba → checkout com `MAMBOS15` → pagamento com cartão guardado (`confirmCardPayment`) → webhook assinado `200` → encomenda `MMB-...` confirmada e paga (Kz 2 880), **0 erros de consola e de página**. Durante a simulação foi corrigido `frontend/public/sw.js`: o service worker deixou de intercetar pedidos externos (como `js.stripe.com`), que em falha de rede recebiam `index.html` como fallback e provocavam o erro de MIME "Failed to load Stripe.js"; agora só gere recursos do próprio site (cache `mambos-shell-v2`). A simulação valida o fluxo da aplicação; a confirmação real do cartão/3DS continua a depender do Stripe live no Chrome.
- **Simulação E2E de recarga da carteira (isolada, sem chaves live)**: Chromium real (Playwright) contra o backend Express + SQLite em memória e Stripe simulado local: login cliente demo (Kz 25 000) → `/perfil` → **Adicionar dinheiro** com cartão novo 4242 (Kz 5 000) → `confirmCardPayment` + webhook assinado `200` → saldo Kz 30 000 e movimento `Recarga via cartão (Stripe)`; adicionar cartão guardado Mastercard 4444 → recarregar Kz 10 000 com o cartão guardado → saldo Kz 40 000; **0 erros de consola e de página**; botão de recarga demo removido da UI (endpoint `topup-demo` mantido apenas para desenvolvimento/testes e bloqueado em produção).
- **Prontidão para produção (verificado com `NODE_ENV=production` + SQLite em memória)**: 13/13 verificações — catálogo inicial semeado (6 lojas, 20 produtos), sem contas demo (`mambos123` → `401`), admin criado a partir de `ADMIN_*` (`200`), cliente cria conta com email+telefone+palavra-passe (`201`) e entra com telefone ou email (`200`), `POST /api/auth/wallet/topup-demo` bloqueado (`403`), OTP indisponível com mensagem clara (`503 OTP_UNAVAILABLE`, separador escondido no login), rate-limiting devolve `429 RATE_LIMITED` após o limite. Push do código, docs e build actualizados.
- **Stripe Connect**: setup concluído na conta plataforma PT (`acct_1TTq3hE43lIK0hWG`) com o modelo **Marketplace** (destination charges: `transfer_data.destination` + `application_fee_amount` de 5%); `STRIPE_CONNECT_COUNTRY=US` (Angola `AO` não é suportado pelo Connect). A conta Express `acct_1UrFNoE1toFmJk1J` da loja `kamba` foi criada e o link de onboarding é gerado (`200`). Em live o Stripe exige URLs HTTPS de retorno: localmente está configurado um túnel Cloudflare (`STRIPE_CONNECT_RETURN_URL`/`STRIPE_CONNECT_REFRESH_URL` em `server/.env`, e `FRONTEND_URL` para o painel); em produção usar o domínio HTTPS em `PUBLIC_URL`/`FRONTEND_URL`. Falta o parceiro concluir o onboarding Express; o webhook `account.updated` passa a loja a `active` automaticamente.

## Segurança

- Preços e totais recalculados no servidor a partir da BD (nunca confiados do cliente).
- Dados de cartão apenas no Stripe Elements (checkout e perfil); o backend guarda só o ID do Customer Stripe e valida a posse de cada `PaymentMethod` antes de listar, remover ou cobrar; assinatura de webhook validada com `constructEvent`; eventos idempotentes.
- JWT HS256 + `bcryptjs`, cabeçalhos de segurança e verificação de assinatura em todos os webhooks.
- **Antes de ir a produção:** `STRIPE_WEBHOOK_SECRET` live, `JWT_SECRET` forte, HTTPS, rate-limiting, KYC/Connect concluído e backup do SQLite (`server/data/mambos.db`).
