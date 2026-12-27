# Mambos Delivered — guia de produção (Stripe Connect)

Cenário assumido: **plataforma Stripe Connect nos EUA**, cobranças apresentadas ao cliente em **AOA (Kwanza, 2 decimais)** e liquidação na moeda suportada pela tua conta Stripe; lojas parceiras recebem via **Express Connected Accounts** com comissão da plataforma (`application_fee_amount`).

## 1. Antes de publicar — painel Stripe

1. Ativa **Stripe Connect** na conta (modelo: *Express*), conclui KYC da plataforma e define os URLs de marca.
2. Em *Connect → Configurações da plataforma*, regista:
   - `refresh_url`: `https://mambosdelivered.ao/parceiro?connect=refresh`
   - `return_url`: `https://mambosdelivered.ao/parceiro?connect=return`
3. Em *Desenvolvedores → Webhooks*, adiciona o endpoint:
   - `https://mambosdelivered.ao/api/webhooks/stripe`
   - Eventos: `payment_intent.succeeded`, `payment_intent.payment_failed`, `charge.refunded`, `account.updated`, `payment_intent.amount_capturable_updated`.
4. Copia a **chave secreta live** (`sk_live_...`), a **chave publicável live** (`pk_live_...`) e o **segredo do webhook** (`whsec_...`) para `server/.env` **no servidor**, nunca para o repositório nem para o chat.

> Testa primeiro com `sk_test_` + `stripe listen --forward-to localhost:4000/api/webhooks/stripe` antes de passar a live.

## 2. Variáveis de ambiente de produção (`server/.env`)

```env
NODE_ENV=production
PORT=4000
DATABASE_PATH=./data/mambos.db
JWT_SECRET=<gerar com: node -e "console.log(require('crypto').randomBytes(48).toString('hex'))">
PUBLIC_URL=https://mambosdelivered.ao
# No Render pode ficar vazio: o backend usa automaticamente RENDER_EXTERNAL_URL enquanto não houver domínio próprio.
TRUST_PROXY=1
ALLOW_DEMO_TOPUP=false

# Primeiro administrador (criado apenas se ainda não existir nenhum admin na BD)
ADMIN_NAME=Administrador Mambos
ADMIN_EMAIL=admin@mambosdelivered.ao
ADMIN_PHONE=+244900000000
ADMIN_PASSWORD=<palavra-passe forte, mín. 8 caracteres>

STRIPE_SECRET_KEY=sk_live_...
STRIPE_PUBLISHABLE_KEY=pk_live_...
STRIPE_WEBHOOK_SECRET=whsec_...
STRIPE_3DS_MODE=automatic
STRIPE_CONNECT_ENABLED=true
STRIPE_CONNECT_COUNTRY=US
STRIPE_PLATFORM_FEE_PERCENT=5
# Vazio = derivado automaticamente de PUBLIC_URL
STRIPE_CONNECT_REFRESH_URL=
STRIPE_CONNECT_RETURN_URL=

# Limites de pedidos por IP (opcionais; valores por omissão)
AUTH_RATE_LIMIT_MAX=100
STRIPE_INTENT_RATE_LIMIT_MAX=60

GOOGLE_CLIENT_ID=...        # OAuth Web client autorizado para https://mambosdelivered.ao
MULTICAIXA_API_KEY=...      # quando o gateway angolano estiver contratado
MULTICAIXA_MERCHANT_ID=...
```

### Notas de segurança do arranque em produção

- Com `NODE_ENV=production`, a base de dados **não cria contas demo** (`mambos123`). O catálogo inicial (lojas/produtos) é semeado e o primeiro admin vem de `ADMIN_EMAIL`/`ADMIN_PHONE` + `ADMIN_PASSWORD`. Sem `ADMIN_*` a aplicação arranca mas fica sem admin (aviso no log).
- **Usar uma base de dados nova em produção** (ou apagar `usr-demo`, `usr-partner-demo`, `usr-admin-demo` antes de publicar) para não levar contas demo com palavra-passe conhecida.
- `ALLOW_DEMO_TOPUP=false` — em produção a recarga demo é sempre bloqueada.
- OTP por SMS ainda não tem fornecedor integrado: em produção `POST /api/auth/request-otp` responde `503 OTP_UNAVAILABLE` e o separador OTP é escondido no login. Os clientes criam conta e entram com **email + palavra-passe** (telefone opcional).
- Rate-limiting em memória por IP nas rotas de autenticação e `POST /api/payments/stripe/intent`; para várias instâncias usar Redis/WAF/CDN.
- `TRUST_PROXY=1` assume um proxy reverso à frente (nginx, Render/Railway/Fly, Cloudflare). Se o Node estiver exposto diretamente, remover ou pôr `TRUST_PROXY=0`.

## 3. Build e serviço

```powershell
cd C:\Users\ferre\mambos-delivered\frontend
npm ci
npm run build

cd ..\server
npm ci
npm start
```

O Express serve `frontend/dist/mambos-browser/browser` + `/api` no mesmo domínio. Em Windows, podes usar `nssm`/Windows Service ou PM2; em Linux, systemd:

```ini
[Unit]
Description=Mambos Delivered API + Web
After=network.target

[Service]
WorkingDirectory=/opt/mambos-delivered/server
ExecStart=/usr/bin/node src/index.js
Restart=always
EnvironmentFile=/opt/mambos-delivered/server/.env

[Install]
WantedBy=multi-user.target
```

## 4. Reverse proxy nginx + HTTPS (Cloudflare ou Certbot)

```nginx
server {
    listen 443 ssl http2;
    server_name mambosdelivered.ao www.mambosdelivered.ao;

    # certificados (Certbot ou Cloudflare Origin Certificate)
    ssl_certificate     /etc/ssl/mambos/fullchain.pem;
    ssl_certificate_key /etc/ssl/mambos/privkey.pem;

    client_max_body_size 2m;

    location /api/ {
        proxy_pass http://127.0.0.1:4000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        # NÃO alterar/cachear o corpo nem o cabeçalho Stripe-Signature
    }

    location / {
        proxy_pass http://127.0.0.1:4000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Se usares **Cloudflare**, mantém SSL *Full (strict)* e **não ativa** compressão/modificação de corpo em `/api/webhooks/stripe` (a verificação da assinatura exige o corpo exato).

## 5. Checklist de go-live

- [ ] `payment_intent.succeeded` a atualizar `orders.status` e `payments.status` (testar com cartão `4242...`)
- [ ] 3D Secure (`4000 0025 0000 3155`) a confirmar corretamente no frontend
- [ ] Webhook live a responder `200` no painel Stripe (sem `400` de assinatura inválida)
- [ ] Reembolso `POST /api/orders/:code/refund` a funcionar em teste
- [ ] Onboarding Connect Express para uma loja parceira e pagamento com `transfer_data.destination`
- [ ] Conta Stripe com payout ativo e moeda de liquidação confirmada
- [ ] **Alterar a palavra-passe da conta admin demo** (`+244900000000` / `mambos123` no seed) ou criar um admin próprio e remover o seed de demonstração
- [ ] `ALLOW_DEMO_TOPUP` desactivado (`NODE_ENV=production` já bloqueia `POST /api/auth/wallet/topup-demo`)
- [ ] Backup automático do SQLite (`data/mambos.db`) e `JWT_SECRET` persistente
- [ ] Rate-limiting / WAF, políticas de privacidade e termos (PGDL/Lei de Proteção de Dados de Angola)
- [ ] Multicaixa Express ligado ao gateway angolano contratado (adaptador em `server/src/payments/multicaixa.js`)

## 6. Métodos locais (Angola)

O Stripe cobra cartões em AOA; para **Multicaixa Express** e **Referência Multicaixa** é necessário um PSP/gateway local angolano (ex.: integração com o banco/agregador autorizado). O adaptador `multicaixa.js` define `createPayment(order)` e `verifyWebhook(req)`: basta preencher a chamada HTTP à API do PSP e validar a assinatura do webhook, sem alterar o fluxo de encomendas.

## 7. Render (plano gratuito para testar)

O repositório inclui `render.yaml` (Blueprint) e `.gitignore` (exclui `server/.env`, `node_modules`, `frontend/dist` e `server/data`).

1. Envia o projeto para um repositório GitHub (privado ou público).
2. No Render: **New + → Blueprint** → escolhe o repositório → **Apply**. O Render lê `render.yaml`, instala frontend/backend, compila o Angular e inicia `server/src/index.js` com `NODE_ENV=production`.
3. No painel do serviço (Environment), preenche os segredos marcados `sync: false`: `ADMIN_EMAIL`, `ADMIN_PHONE`, `ADMIN_PASSWORD` (mín. 8 caracteres), `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET`. O `JWT_SECRET` é gerado automaticamente pelo Render. Nunca colar segredos no chat nem no repositório.
4. O primeiro deploy fica em `https://<nome-do-servico>.onrender.com`. Confirma `GET /api/health` (deve devolver `ok: true`, `stores: 6`, `products: 20`). Enquanto `PUBLIC_URL` não estiver definido, o backend usa `RENDER_EXTERNAL_URL` para as URLs de retorno do Connect.
5. No Stripe Dashboard → Developers → Webhooks, adiciona o endpoint `https://<nome-do-servico>.onrender.com/api/webhooks/stripe` com os eventos `payment_intent.succeeded`, `payment_intent.payment_failed`, `charge.refunded`, `account.updated`, `payment_intent.amount_capturable_updated`. Copia o novo signing secret para `STRIPE_WEBHOOK_SECRET` no Render e faz redeploy. O segredo do Stripe CLI local não valida o endpoint do Render.
6. Para aceitar pagamentos com cartão em live no Render é obrigatório que o Stripe tenha o webhook acima configurado; os SetupIntents/PaymentIntents usam as chaves live do Render.

### Limitações importantes do plano gratuito

- O serviço **adormece após ~15 min sem tráfego** (o primeiro pedido seguinte pode demorar 30–50 s).
- O disco é **efémero**: a base SQLite (`server/data/mambos.db`) é recriada em cada deploy/reinício e perde contas, encomendas e pagamentos registados. Serve para testar o fluxo com clientes, **não para vender a sério**.
- Para produção no Render: mudar `plan` para pago (starter), descomentar `disk` (`mountPath: /var/data`, 1 GB) e definir `DATABASE_PATH=/var/data/mambos.db`; opcionalmente ligar domínio próprio e `PUBLIC_URL=https://mambosdelivered.ao`.
- OTP por SMS, Google Sign-In e Multicaixa continuam pendentes (ver checklist). Clientes criam conta e entram com email + palavra-passe.
