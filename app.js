/* Mambos Delivered — protótipo funcional de storefront (frontend) */
(() => {
  "use strict";

  const CATEGORIES = [
    { id: "todos", label: "Tudo", icon: "✦" },
    { id: "restaurantes", label: "Restaurantes", icon: "🍔" },
    { id: "supermercados", label: "Supermercados", icon: "🛒" },
    { id: "farmacia", label: "Farmácia", icon: "💊" },
    { id: "bebidas", label: "Bebidas", icon: "🥤" },
    { id: "eletronicos", label: "Eletrónicos", icon: "📱" },
    { id: "roupas", label: "Roupas", icon: "👕" }
  ];

  const NEIGHBORHOODS = [
    "Maianga, Luanda", "Talatona, Luanda", "Kilamba, Luanda", "Ingombota, Luanda",
    "Samba, Luanda", "Rangel, Luanda", "Cazenga, Luanda", "Viana, Luanda",
    "Belas, Luanda", "Cacuaco, Luanda", "Sambizanga, Luanda", "Maculusso, Luanda"
  ];

  const STORES = [
    {
      id: "kamba", name: "Kamba Grill & Bar", category: "restaurantes", tag: "🔥 Popular",
      eta: "20–30 min", fee: 500, rating: "4,8", color: "linear-gradient(135deg,#e85d3f,#b43624)", emoji: "🍗",
      products: [
        { id: "k1", name: "Frango grelhado com funge", desc: "Frango marinado, funge de mandioca e molho piri-piri", price: 2800, emoji: "🍗" },
        { id: "k2", name: "Mufete de carapau", desc: "Carapau grelhado, banana-da-terra, inhame e feijão", price: 3400, emoji: "🐟" },
        { id: "k3", name: "Hambúrguer Kamba", desc: "Carne de vaca, queijo, cebola caramelizada e batata", price: 2200, emoji: "🍔" },
        { id: "k4", name: "Calulu de peixe", desc: "Receita tradicional com quiabo e batata-doce", price: 2600, emoji: "🍲" }
      ]
    },
    {
      id: "mambos-market", name: "Mambos Market", category: "supermercados", tag: "⚡ 24h",
      eta: "25–40 min", fee: 600, rating: "4,7", color: "linear-gradient(135deg,#1f9d55,#0f6b39)", emoji: "🛒",
      products: [
        { id: "m1", name: "Cesto de frutas frescas", desc: "Manga, banana, papaia e ananás da época", price: 1950, emoji: "🥭" },
        { id: "m2", name: "Leite e café da manhã", desc: "Leite 1L, café moído e pão francês", price: 1600, emoji: "🥐" },
        { id: "m3", name: "Kit arroz e óleo", desc: "Arroz 5kg + óleo de palma 1L", price: 4900, emoji: "🍚" },
        { id: "m4", name: "Água mineral 6x1,5L", desc: "Pack de água fresquinha", price: 1200, emoji: "💧" }
      ]
    },
    {
      id: "farmacia-vida", name: "Farmácia Vida+", category: "farmacia", tag: "✅ Verificada",
      eta: "15–25 min", fee: 400, rating: "4,9", color: "linear-gradient(135deg,#1f6feb,#134a9e)", emoji: "💊",
      products: [
        { id: "f1", name: "Paracetamol 500mg", desc: "Caixa de 20 comprimidos", price: 450, emoji: "💊" },
        { id: "f2", name: "Kit primeiros socorros", desc: "Pensos, antissético e luvas", price: 2100, emoji: "🩹" },
        { id: "f3", name: "Protetor solar FPS 50", desc: "Frasco 200ml, resistente à água", price: 3800, emoji: "🧴" }
      ]
    },
    {
      id: "gelados-kizomba", name: "Gelados & Bebidas Kizomba", category: "bebidas", tag: "🍧 Novo",
      eta: "15–25 min", fee: 350, rating: "4,6", color: "linear-gradient(135deg,#a855f7,#6d28d9)", emoji: "🥤",
      products: [
        { id: "b1", name: "Gelado de mango artesanal", desc: "Copo 400ml com polpa natural", price: 900, emoji: "🍨" },
        { id: "b2", name: "Sumo natural de tamarindo", desc: "500ml, bem fresquinho", price: 750, emoji: "🥤" },
        { id: "b3", name: "Cerveja gelada pack 6", desc: "6 garrafas 330ml", price: 2400, emoji: "🍺" }
      ]
    },
    {
      id: "tech-mambo", name: "Mambo Tech", category: "eletronicos", tag: "🔌 Garantia",
      eta: "40–60 min", fee: 1000, rating: "4,5", color: "linear-gradient(135deg,#0f172a,#334155)", emoji: "📱",
      products: [
        { id: "e1", name: "Power bank 10000mAh", desc: "Carregamento rápido USB-C", price: 6500, emoji: "🔋" },
        { id: "e2", name: "Fone Bluetooth", desc: "Cancelamento de ruído, 12h de bateria", price: 8900, emoji: "🎧" },
        { id: "e3", name: "Cabo USB-C reforçado", desc: "1,5m, compatível com Android e iPhone", price: 1500, emoji: "🔌" }
      ]
    },
    {
      id: "moda-luanda", name: "Moda Luanda Store", category: "roupas", tag: "👟 Envio grátis +Kz 5k",
      eta: "30–50 min", fee: 500, rating: "4,7", color: "linear-gradient(135deg,#f59e0b,#d97706)", emoji: "👕",
      products: [
        { id: "r1", name: "T-shirt Mambos Edition", desc: "Algodão 100%, tamanhos S a XXL", price: 3500, emoji: "👕" },
        { id: "r2", name: "Boné bordado Luanda", desc: "Ajustável, cor preta e dourada", price: 2800, emoji: "🧢" },
        { id: "r3", name: "Ténis urbanos", desc: "Sola de borracha, conforto diário", price: 8900, emoji: "👟" }
      ]
    }
  ];

  const $ = (sel) => document.querySelector(sel);
  const fmtKz = (v) => "Kz " + v.toLocaleString("pt-AO").replace(/\u00a0/g, " ");

  const state = {
    address: localStorage.getItem("mambos.address") || "Luanda, Angola",
    category: "todos",
    query: "",
    cart: JSON.parse(localStorage.getItem("mambos.cart") || "[]")
  };

  const save = () => {
    localStorage.setItem("mambos.address", state.address);
    localStorage.setItem("mambos.cart", JSON.stringify(state.cart));
  };

  let toastTimer;
  function toast(msg) {
    const el = $("#toast");
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (el.hidden = true), 2600);
  }

  function openOverlay(id) { $("#" + id).hidden = false; document.body.style.overflow = "hidden"; }
  function closeOverlay(id) {
    $("#" + id).hidden = true;
    if (![...document.querySelectorAll(".overlay")].some((o) => !o.hidden)) document.body.style.overflow = "";
  }
  document.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => closeOverlay(b.dataset.close)));
  document.querySelectorAll(".overlay").forEach((o) => o.addEventListener("click", (e) => {
    if (e.target === o) closeOverlay(o.id);
  }));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") document.querySelectorAll(".overlay:not([hidden])").forEach((o) => closeOverlay(o.id));
  });

  /* Categorias e lojas */
  function renderCategories() {
    $("#categoryRow").innerHTML = CATEGORIES.map((c) =>
      `<button class="category-chip ${state.category === c.id ? "active" : ""}" data-cat="${c.id}" type="button"><span>${c.icon}</span>${c.label}</button>`
    ).join("");
  }

  function filteredStores() {
    const q = state.query.trim().toLowerCase();
    return STORES.filter((s) => {
      const catOk = state.category === "todos" || s.category === state.category;
      const qOk = !q || s.name.toLowerCase().includes(q) ||
        s.products.some((p) => p.name.toLowerCase().includes(q) || p.desc.toLowerCase().includes(q));
      return catOk && qOk;
    });
  }

  function renderStores() {
    const list = filteredStores();
    $("#storesCount").textContent = `${list.length} ${list.length === 1 ? "loja disponível" : "lojas disponíveis"} · ${state.address}`;
    $("#storeGrid").innerHTML = list.length ? list.map((s) => `
      <button class="store-card" data-store="${s.id}" type="button">
        <div class="store-cover" style="background:${s.color}"><span class="store-tag">${s.tag}</span>${s.emoji}</div>
        <div class="store-info">
          <div class="store-name">${s.name}</div>
          <div class="store-meta">
            <span><span class="star">★</span> <b>${s.rating}</b></span>
            <span>🛵 <b>${s.eta}</b></span>
            <span>Entrega <b>${fmtKz(s.fee)}</b></span>
          </div>
        </div>
      </button>`).join("") : `<div class="empty-state">😕 Não encontrámos lojas para essa pesquisa. Tenta outro termo ou categoria.</div>`;
  }

  /* Detalhe da loja */
  let activeStore = null;
  function openStore(id) {
    const s = STORES.find((x) => x.id === id);
    if (!s) return;
    activeStore = s;
    $("#sheetCover").style.background = s.color;
    $("#sheetEmoji").textContent = s.emoji;
    $("#storeSheetTitle").textContent = s.name;
    $("#storeSheetMeta").textContent = `★ ${s.rating} · 🛵 ${s.eta} · Entrega ${fmtKz(s.fee)} · ${state.address}`;
    renderProducts();
    openOverlay("storeOverlay");
  }

  function qtyInCart(productId) {
    return state.cart.filter((i) => i.productId === productId).reduce((n, i) => n + i.qty, 0);
  }

  function renderProducts() {
    if (!activeStore) return;
    $("#sheetBody").innerHTML = `<div class="section-head"><h2>Menu</h2><span class="section-sub">${activeStore.products.length} artigos</span></div>
      <div class="product-list">${activeStore.products.map((p) => `
        <div class="product-card">
          <div class="product-top"><span class="product-emoji">${p.emoji}</span><span class="price">${fmtKz(p.price)}</span></div>
          <div class="product-name">${p.name}</div>
          <div class="product-desc">${p.desc}</div>
          <div class="product-foot">
            <span class="muted" style="margin:0;font-size:11px">${qtyInCart(p.id) ? "No carrinho: " + qtyInCart(p.id) : "Adicionar"}</span>
            <div class="qty-ctrl">
              <button type="button" data-dec="${p.id}" aria-label="Diminuir">−</button>
              <span>${qtyInCart(p.id)}</span>
              <button class="add" type="button" data-add="${p.id}" aria-label="Adicionar">+</button>
            </div>
          </div>
        </div>`).join("")}</div>`;
  }

  function changeQty(productId, delta) {
    const product = activeStore.products.find((p) => p.id === productId);
    if (!product) return;
    const idx = state.cart.findIndex((i) => i.productId === productId);
    if (idx === -1 && delta > 0) {
      state.cart.push({ storeId: activeStore.id, productId, name: product.name, emoji: product.emoji, price: product.price, qty: 1 });
    } else if (idx !== -1) {
      state.cart[idx].qty += delta;
      if (state.cart[idx].qty <= 0) state.cart.splice(idx, 1);
    }
    save();
    renderProducts();
    renderCart();
    if (delta > 0) toast(`➕ ${product.name} adicionado ao carrinho`);
  }

  /* Carrinho */
  const cartStore = () => state.cart.length ? STORES.find((s) => s.id === state.cart[0].storeId) : null;
  const cartSubtotal = () => state.cart.reduce((sum, i) => sum + i.price * i.qty, 0);

  function renderCart() {
    $("#cartCount").textContent = state.cart.reduce((n, i) => n + i.qty, 0);
    const items = $("#cartItems");
    if (!state.cart.length) {
      items.innerHTML = `<div class="empty-state" style="margin-top:24px;border:0">🛒 O teu carrinho está vazio.<br>Explora as lojas e enche-o de mambos!</div>`;
      $("#cartSummary").innerHTML = "";
      return;
    }
    items.innerHTML = state.cart.map((i) => `
      <div class="cart-row">
        <span class="emoji">${i.emoji}</span>
        <div class="info"><b>${i.name}</b><small>${fmtKz(i.price)} × ${i.qty}</small></div>
        <strong>${fmtKz(i.price * i.qty)}</strong>
        <div class="qty-ctrl">
          <button type="button" data-cart-dec="${i.productId}" aria-label="Diminuir">−</button>
          <span>${i.qty}</span>
          <button class="add" type="button" data-cart-add="${i.productId}" aria-label="Aumentar">+</button>
        </div>
      </div>`).join("");
    const fee = cartStore()?.fee || 0;
    const total = cartSubtotal() + fee;
    $("#cartSummary").innerHTML = `
      <div class="sum-line"><span>Subtotal</span><b>${fmtKz(cartSubtotal())}</b></div>
      <div class="sum-line"><span>Entrega (${cartStore()?.name || ""})</span><b>${fmtKz(fee)}</b></div>
      <div class="sum-line total"><span>Total</span><span>${fmtKz(total)}</span></div>
      <button class="primary-btn" id="goCheckoutBtn" type="button">Finalizar pedido →</button>`;
  }

  function cartChange(productId, delta) {
    const idx = state.cart.findIndex((i) => i.productId === productId);
    if (idx === -1) return;
    state.cart[idx].qty += delta;
    if (state.cart[idx].qty <= 0) state.cart.splice(idx, 1);
    save();
    renderCart();
    renderProducts();
  }

  /* Checkout */
  function openCheckout() {
    if (!state.cart.length) return toast("Adiciona primeiro algum mambo ao carrinho");
    closeOverlay("cartOverlay");
    const total = cartSubtotal() + (cartStore()?.fee || 0);
    $("#checkoutBody").innerHTML = `
      <div class="sum-line"><span>Entregar em</span><b id="checkoutAddr">${state.address}</b></div>
      <div class="sum-line"><span>Loja</span><b>${cartStore()?.name}</b></div>
      <div class="sum-line total"><span>Total a pagar</span><span>${fmtKz(total)}</span></div>
      <label class="field"><span>Telefone / WhatsApp</span><input id="checkoutPhone" type="tel" placeholder="+244 923 000 000"></label>
      <label class="field"><span>Notas para o estafeta (opcional)</span><input id="checkoutNotes" type="text" placeholder="Ex.: portão azul, 2º andar"></label>
      <div class="field"><span>Método de pagamento</span></div>
      <div class="pay-methods" id="payMethods">
        <label class="pay-option selected"><input type="radio" name="pay" value="multicaixa" checked> 🏧 Multicaixa Express <span class="pay-note">Ao confirmar no telemóvel</span></label>
        <label class="pay-option"><input type="radio" name="pay" value="stripe"> 💳 Cartão (Stripe) <span class="pay-note">Visa / Mastercard</span></label>
        <label class="pay-option"><input type="radio" name="pay" value="wallet"> 👛 Carteira Mambos <span class="pay-note">Saldo disponível</span></label>
        <label class="pay-option"><input type="radio" name="pay" value="cash"> 💵 Dinheiro na entrega <span class="pay-note">À porta</span></label>
      </div>
      <div class="card-fields" id="cardFields" hidden>
        <input type="text" placeholder="Número do cartão (demo)" inputmode="numeric" maxlength="19">
        <div class="two"><input type="text" placeholder="MM/AA" maxlength="5"><input type="text" placeholder="CVC" maxlength="4"></div>
        <small class="muted" style="margin:0">Protótipo: nenhum dados de cartão é enviado nem processado.</small>
      </div>
      <label class="field"><span>Código promocional (opcional)</span><input id="promoInput" type="text" placeholder="MAMBOS15"></label>
      <button class="primary-btn" id="placeOrderBtn" type="button" style="width:100%">Confirmar encomenda · ${fmtKz(total)}</button>`;
    openOverlay("checkoutOverlay");
  }

  /* Morada */
  function renderLocationChips(selected) {
    $("#locationChips").innerHTML = NEIGHBORHOODS.slice(0, 8).map((n) =>
      `<button type="button" data-hood="${n}" class="${n === selected ? "active" : ""}">${n.split(",")[0]}</button>`).join("");
  }

  function openLocation() {
    $("#locationInput").value = state.address === "Luanda, Angola" ? "" : state.address;
    renderLocationChips(state.address);
    openOverlay("locationOverlay");
    setTimeout(() => $("#locationInput").focus(), 50);
  }

  function setAddress(addr) {
    state.address = addr;
    save();
    $("#currentAddress").textContent = addr;
    renderStores();
    closeOverlay("locationOverlay");
    $("#addressSuggestions").hidden = true;
    toast("📍 Morada atualizada: " + addr);
  }

  /* Ligações de eventos */
  $("#categoryRow").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-cat]");
    if (!btn) return;
    state.category = btn.dataset.cat;
    renderCategories();
    renderStores();
  });

  $("#storeGrid").addEventListener("click", (e) => {
    const card = e.target.closest("[data-store]");
    if (card) openStore(card.dataset.store);
  });

  $("#sheetBody").addEventListener("click", (e) => {
    const add = e.target.closest("[data-add]");
    const dec = e.target.closest("[data-dec]");
    if (add) changeQty(add.dataset.add, 1);
    if (dec) changeQty(dec.dataset.dec, -1);
  });

  $("#cartItems").addEventListener("click", (e) => {
    const add = e.target.closest("[data-cart-add]");
    const dec = e.target.closest("[data-cart-dec]");
    if (add) cartChange(add.dataset.cartAdd, 1);
    if (dec) cartChange(dec.dataset.cartDec, -1);
  });

  $("#cartSummary").addEventListener("click", (e) => {
    if (e.target.closest("#goCheckoutBtn")) openCheckout();
  });

  $("#checkoutBody").addEventListener("change", (e) => {
    if (e.target.name === "pay") {
      document.querySelectorAll(".pay-option").forEach((l) => l.classList.toggle("selected", l.contains(e.target)));
      $("#cardFields").hidden = e.target.value !== "stripe";
    }
  });

  $("#checkoutBody").addEventListener("click", (e) => {
    if (!e.target.closest("#placeOrderBtn")) return;
    const code = ($("#promoInput").value || "").trim().toUpperCase();
    if (code && code !== "MAMBOS15") return toast("Código promocional inválido (experimenta MAMBOS15)");
    const pay = document.querySelector('input[name="pay"]:checked').value;
    const payLabel = { multicaixa: "Multicaixa Express", stripe: "Cartão (Stripe)", wallet: "Carteira Mambos", cash: "Dinheiro na entrega" }[pay];
    const orderId = "MMB-" + Math.floor(100000 + Math.random() * 900000);
    $("#checkoutBody").innerHTML = `
      <div class="order-done">
        <div class="done-icon">🎉</div>
        <h3>Encomenda confirmada!</h3>
        <p class="muted" style="margin:0">Os teus mambos já estão a caminho de <b>${state.address}</b>.</p>
        <div class="code-box">${orderId}</div>
        <p class="muted" style="margin:0 0 18px">Pagamento: <b>${payLabel}</b>${code ? " · Desconto 15% aplicado" : ""}</p>
        <button class="primary-btn" id="doneBtn" type="button" style="width:100%">Voltar às lojas</button>
      </div>`;
    state.cart = [];
    save();
    renderCart();
    renderProducts();
  });

  $("#checkoutBody").addEventListener("click", (e) => {
    if (e.target.closest("#doneBtn")) closeOverlay("checkoutOverlay");
  });

  $("#addressBtn").addEventListener("click", openLocation);
  $("#heroAddressBtn").addEventListener("click", openLocation);
  $("#cartBtn").addEventListener("click", () => { renderCart(); openOverlay("cartOverlay"); });
  $("#brandBtn").addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));
  $("#exploreBtn").addEventListener("click", () => $("#catalog").scrollIntoView({ behavior: "smooth" }));
  document.querySelectorAll("[data-static]").forEach((a) => a.addEventListener("click", (e) => {
    e.preventDefault(); toast("Página informativa em construção neste protótipo");
  }));

  $("#searchInput").addEventListener("input", (e) => {
    state.query = e.target.value;
    renderStores();
  });

  /* Autocomplete da morada */
  $("#locationInput").addEventListener("input", (e) => {
    const q = e.target.value.toLowerCase().trim();
    const matches = NEIGHBORHOODS.filter((n) => n.toLowerCase().includes(q)).slice(0, 6);
    const box = $("#addressSuggestions");
    if (!q || !matches.length) { box.hidden = true; return; }
    box.innerHTML = matches.map((n) => `<button type="button" data-suggest="${n}">📍 ${n}</button>`).join("");
    box.hidden = false;
  });
  $("#addressSuggestions").addEventListener("click", (e) => {
    const b = e.target.closest("[data-suggest]");
    if (b) setAddress(b.dataset.suggest);
  });
  $("#locationChips").addEventListener("click", (e) => {
    const b = e.target.closest("[data-hood]");
    if (b) { $("#locationInput").value = b.dataset.hood; renderLocationChips(b.dataset.hood); }
  });
  $("#confirmLocationBtn").addEventListener("click", () => {
    const val = $("#locationInput").value.trim();
    setAddress(val ? (val.includes("Luanda") ? val : val + ", Luanda") : "Luanda, Angola");
  });

  /* Pedir com IA */
  $("#aiBtn").addEventListener("click", () => {
    const picks = [
      "🍗 Kamba Grill & Bar — Frango grelhado com funge (Kz 2 800)",
      "🍨 Gelados & Bebidas Kizomba — Gelado de mango artesanal (Kz 900)",
      "🍲 Kamba Grill & Bar — Calulu de peixe (Kz 2 600)",
      "🥭 Mambos Market — Cesto de frutas frescas (Kz 1 950)"
    ];
    toast("✨ Sugestão: " + picks[Math.floor(Math.random() * picks.length)]);
  });

  /* Chat de apoio */
  $("#chatFab").addEventListener("click", () => $("#chatPanel").hidden = !$("#chatPanel").hidden);
  $("#chatClose").addEventListener("click", () => $("#chatPanel").hidden = true);
  $("#chatForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = $("#chatInput");
    const text = input.value.trim();
    if (!text) return;
    const box = $("#chatMessages");
    const mine = document.createElement("div");
    mine.className = "bubble user";
    mine.textContent = text;
    box.appendChild(mine);
    input.value = "";
    const reply = document.createElement("div");
    reply.className = "bubble bot";
    reply.textContent = "Obrigado! 🛵 A nossa equipa responde em minutos. Para apoio imediato: +244 923 000 000.";
    box.appendChild(reply);
    box.scrollTop = box.scrollHeight;
  });

  /* Inicialização */
  $("#currentAddress").textContent = state.address;
  renderCategories();
  renderStores();
  renderCart();
  if (state.address === "Luanda, Angola") setTimeout(openLocation, 400);

  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
})();
