# Mambos Delivered — Angular 22 frontend

Storefront Angular (standalone components + signals + HttpClient) para **Mambos Delivered**, com identidade visual do protótipo (`#1b1d21` + `#f9b233`, pt-AO, Kz/AOA, bairros de Luanda) e integração real com o backend Express em `http://localhost:4000`.

## Arrancar

```powershell
cd C:\Users\ferre\mambos-delivered\frontend
npm install
npm start            # http://localhost:4200 (proxy /api -> http://localhost:4000)
npm run build        # dist/mambos-browser/browser
```

O backend deve estar a correr na porta 4000. Se estiver indisponível, a app apresenta um aviso claro no topo e usa o catálogo de demonstração (6 lojas do protótipo) para que a interface continue navegável.

## Funcionalidades

- Header sticky: logo, seletor de morada com autocomplete de bairros de Luanda, pesquisa de lojas/produtos, **✨ Pedir com IA**, carrinho com contador, entrar/perfil
- Hero, categorias, grelha de lojas (6 lojas), faixa promocional `MAMBOS15`, footer, chat de apoio, toasts
- `/loja/:id` — detalhe da loja com produtos e controlos `+/−` (carrinho persistido em `localStorage`, uma loja por encomenda)
- Carrinho lateral com subtotal, taxa de entrega e total em Kz
- `/checkout` — morada, telefone, notas, promoção `MAMBOS15` (15% OFF em Kz 2 000+), 4 métodos de pagamento
- `/encomenda/:code` — confirmação com código, total, estado do pagamento, morada e artigos
- `/encomendas` — histórico (autenticado)
- `/perfil` — saldo da Carteira Mambos, dados da conta e **Tornar parceiro / Ligar Stripe Connect** (`/api/stripe/connect/onboard`)
- Modal de autenticação: tabs Entrar / Registar / OTP por telefone + botão oficial Google Identity Services
- PWA: `src/manifest.webmanifest`, `public/icon.svg`, `theme-color #f9b233`, `public/sw.js` (apenas em produção; nunca cacheia `/api`)

## Pagamentos — conformidade PCI

O checkout Stripe é **real** e segue o fluxo de confirmação do lado do cliente:

1. `GET /api/payments/config` → `publishableKey` (usada com `loadStripe` de `@stripe/stripe-js`)
2. `elements.create('card')` + `card.mount(...)` num único container DOM — **todos os dados do cartão são introduzidos exclusivamente no iframe seguro do Stripe Elements**; não existe qualquer input de cartão no código nem envio de dados de cartão para o servidor Mambos
3. `POST /api/orders` com `paymentMethod: 'stripe'` → código da encomenda
4. `POST /api/payments/stripe/intent { orderCode }` → `clientSecret`
5. `stripe.confirmCardPayment(clientSecret, { payment_method: { card: cardElement, billing_details: { name, phone } } })` com tratamento de `requires_action` (3D Secure), erros e retry

Os outros métodos (Multicaixa Express, Carteira Mambos, Dinheiro na entrega) são enviados ao backend e apresentam a mensagem/handoff devolvida.

## Configuração opcional do Google Sign-In

O botão Google só aparece quando um Client ID estiver configurado (caso contrário, OTP/login/password continuam disponíveis). Define-o sem rebuild através de uma destas opções:

- `window.MAMBOS_CONFIG = { googleClientId: '...' }` antes do bootstrap, ou
- `<meta name="google-client-id" content="...">` em `src/index.html`, ou
- `environment.googleClientId` em `src/environments/environment.ts` / `environment.prod.ts`

## Decisões tomadas

- Catálogo de fallback idêntico ao protótipo quando o backend não responde, acompanhado de banner de erro e botão "Tentar novamente".
- Uma loja por carrinho (como no protótipo): adicionar artigos de outra loja inicia um carrinho novo com aviso.
- `MAMBOS15` validado no frontend (subtotal ≥ Kz 2 000) e enviado ao backend para aplicação oficial do desconto.
- Service worker registado apenas em builds de produção (`environment.production`) para não interferir com `ng serve`.
