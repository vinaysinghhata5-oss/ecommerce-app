// Summit Outfitters storefront. Vanilla JS, same-origin API at /api (routed by the ALB).
"use strict";

const $ = (id) => document.getElementById(id);
const money = (n) => `$${n.toFixed(2)}`;
const FREE_SHIPPING = 75;
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---------- cart id ----------
// crypto.randomUUID() only exists on HTTPS (secure contexts). The store is served over
// plain HTTP by the ALB, so fall back to getRandomValues, which works everywhere.
function uuidv4() {
  if (window.crypto && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

let memoryCartId = null;
function cartId() {
  try {
    let id = localStorage.getItem("cartId");
    if (!id) { id = uuidv4(); localStorage.setItem("cartId", id); }
    return id;
  } catch {
    memoryCartId ??= uuidv4(); // storage blocked (private mode): keep it for this visit
    return memoryCartId;
  }
}

async function api(path, options = {}) {
  const res = await fetch(`/api${path}`, { headers: { "content-type": "application/json" }, ...options });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
  return body;
}

// ---------- product art: line drawings keyed by product id ----------
const ICONS = {
  "p-100": '<path d="M6 30c4 0 8-2 10-6l4-8c3 2 6 3 9 3l3 6c4 1 9 2 10 6v3H6Z"/><path d="M6 36h36"/><path class="accent" d="M22 22l3 2M25 19l3 2"/>',
  "p-101": '<path d="M18 8h12l10 8-4 6-4-3v21H16V19l-4 3-4-6Z"/><path d="M24 8v32"/><path class="accent" d="M20 8c0 4 8 4 8 0"/>',
  "p-102": '<rect x="17" y="12" width="14" height="30" rx="4"/><path d="M19 12V8h10v4"/><path class="accent" d="M17 22h14"/>',
  "p-103": '<path d="M14 18a10 10 0 0 1 20 0v22H14Z"/><path d="M18 26h12v8H18Z"/><path d="M20 10V7h8v3"/><path class="accent" d="M14 22h20"/>',
  "p-104": '<path d="M18 6h10v18l8 8c2 3 0 8-4 8-2 0-3-1-5-3l-9-9V6Z"/><path class="accent" d="M18 12h10"/>',
  "p-105": '<rect x="16" y="18" width="16" height="12" rx="3"/><path d="M8 24h8M32 24h8"/><circle class="accent" cx="24" cy="24" r="3"/><path class="accent" d="M24 10v4M16 12l2 3M32 12l-2 3"/>',
  "p-106": '<path d="M12 18h22v14a8 8 0 0 1-8 8h-6a8 8 0 0 1-8-8Z"/><path d="M34 22h3a4 4 0 0 1 0 8h-3"/><path class="accent" d="M18 8c-2 3 2 4 0 7M24 8c-2 3 2 4 0 7"/>',
  "p-107": '<path d="M6 30c6 4 30 4 36 0"/><path d="M14 30c0-10 4-16 10-16s10 6 10 16"/><path class="accent" d="M14 26c6 2 14 2 20 0"/>',
};
const FALLBACK_ICON = '<path d="M8 38 22 14l6 10 4-6 8 20Z"/>';
const iconSvg = (id) => `<svg viewBox="0 0 48 48" aria-hidden="true">${ICONS[id] ?? FALLBACK_ICON}</svg>`;

// ---------- state ----------
let products = [];
let cart = { items: [], total: 0 };
let category = "All";
const qtyOf = (pid) => cart.items.find((i) => i.productId === pid)?.quantity ?? 0;

// ---------- rendering ----------
function renderFilters() {
  const cats = ["All", ...new Set(products.map((p) => p.category))];
  $("filters").replaceChildren(...cats.map((c) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "blaze";
    b.textContent = c;
    b.setAttribute("aria-pressed", String(c === category));
    b.addEventListener("click", () => { category = c; renderFilters(); renderProducts(); });
    return b;
  }));
}

function stockNote(p) {
  if (p.stock <= 20) return `Only ${p.stock} left`;
  return null;
}

function renderProducts() {
  const list = category === "All" ? products : products.filter((p) => p.category === category);
  $("products").replaceChildren(...list.map((p) => {
    const card = document.createElement("article");
    card.className = "product";
    card.dataset.id = p.id;
    const note = stockNote(p);
    card.innerHTML = `
      <div class="product-art">${note ? `<span class="stock-flag">${note}</span>` : ""}${iconSvg(p.id)}</div>
      <div class="product-info">
        <span class="product-cat"></span>
        <h3 class="product-name"></h3>
      </div>
      <div class="product-foot">
        <span class="price">${money(p.price)}</span>
        <div class="action"></div>
      </div>`;
    card.querySelector(".product-cat").textContent = p.category;
    card.querySelector(".product-name").textContent = p.name;
    renderAction(card, p);
    return card;
  }));
  $("products").setAttribute("aria-busy", "false");
}

function stepper(p, qty, label) {
  const wrap = document.createElement("div");
  wrap.className = "stepper";
  wrap.setAttribute("role", "group");
  wrap.setAttribute("aria-label", `Quantity of ${p.name ?? label}`);
  const minus = document.createElement("button");
  minus.type = "button";
  minus.textContent = "−";
  minus.setAttribute("aria-label", qty === 1 ? `Remove ${p.name ?? label}` : `One fewer ${p.name ?? label}`);
  minus.addEventListener("click", () => setQty(p.id ?? p.productId, qty - 1));
  const out = document.createElement("output");
  out.textContent = qty;
  const plus = document.createElement("button");
  plus.type = "button";
  plus.textContent = "+";
  plus.setAttribute("aria-label", `One more ${p.name ?? label}`);
  plus.addEventListener("click", () => setQty(p.id ?? p.productId, qty + 1));
  wrap.append(minus, out, plus);
  return wrap;
}

function renderAction(card, p) {
  const slot = card.querySelector(".action");
  const qty = qtyOf(p.id);
  if (qty === 0) {
    const add = document.createElement("button");
    add.type = "button";
    add.className = "add";
    add.textContent = "Add to cart";
    add.addEventListener("click", () => setQty(p.id, 1, card));
    slot.replaceChildren(add);
  } else {
    slot.replaceChildren(stepper(p, qty));
  }
}

function renderCart() {
  const count = cart.items.reduce((n, i) => n + i.quantity, 0);
  $("cart-count").textContent = count;
  $("cart-count").setAttribute("aria-label", `${count} ${count === 1 ? "item" : "items"}`);
  $("cart-total").textContent = money(cart.total);
  $("cart-empty").hidden = cart.items.length > 0;
  $("place-order").disabled = cart.items.length === 0;

  const gap = FREE_SHIPPING - cart.total;
  $("ship-note").textContent = cart.items.length === 0 ? ""
    : gap > 0 ? `Add ${money(gap)} more for free shipping.` : "Your order ships free.";

  $("cart-items").replaceChildren(...cart.items.map((i) => {
    const li = document.createElement("li");
    li.className = "line";
    li.innerHTML = `<div class="line-art">${iconSvg(i.productId)}</div><div class="line-mid"><p class="line-name"></p></div><div class="line-end"><div class="line-total">${money(i.lineTotal)}</div></div>`;
    li.querySelector(".line-name").textContent = i.name;
    li.querySelector(".line-mid").append(stepper({ productId: i.productId, name: i.name }, i.quantity));
    const rm = document.createElement("button");
    rm.type = "button";
    rm.className = "line-remove";
    rm.textContent = "Remove";
    rm.setAttribute("aria-label", `Remove ${i.name}`);
    rm.addEventListener("click", () => setQty(i.productId, 0));
    li.querySelector(".line-end").append(rm);
    return li;
  }));

  // keep product cards in step with the cart
  document.querySelectorAll(".product").forEach((card) => {
    const p = products.find((x) => x.id === card.dataset.id);
    if (p) renderAction(card, p);
  });
}

// ---------- actions ----------
let busy = false;
async function setQty(productId, qty, card) {
  if (busy) return;
  busy = true;
  document.body.setAttribute("aria-busy", "true");
  const before = qtyOf(productId);
  try {
    cart = qty <= 0
      ? await api(`/cart/${cartId()}/items/${productId}`, { method: "DELETE" })
      : await api(`/cart/${cartId()}/items`, { method: "POST", body: JSON.stringify({ productId, quantity: qty }) });
    const name = products.find((p) => p.id === productId)?.name ?? "Item";
    if (before === 0 && qty > 0) {
      if (card) flyToCart(card);
      toast(`Added ${name} to your cart`);
    } else if (qty <= 0) {
      toast(`Removed ${name}`);
    }
    renderCart();
    bumpCount();
  } catch (e) {
    toast(e.message === "not enough stock" ? "That's all the stock we have of this item." : `Couldn't update your cart: ${e.message}`, true);
  } finally {
    busy = false;
    document.body.removeAttribute("aria-busy");
  }
}

function bumpCount() {
  const el = $("cart-count");
  el.classList.remove("bump");
  void el.offsetWidth; // restart the animation
  el.classList.add("bump");
}

// Motion that answers the action: the product's icon flies into the cart button.
function flyToCart(card) {
  if (reduceMotion) return;
  const from = card.querySelector(".product-art svg").getBoundingClientRect();
  const to = $("cart-button").getBoundingClientRect();
  const flyer = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  flyer.setAttribute("viewBox", "0 0 48 48");
  flyer.setAttribute("class", "flyer");
  flyer.innerHTML = ICONS[card.dataset.id] ?? FALLBACK_ICON;
  document.body.append(flyer);
  const sx = from.left + from.width / 2 - 28;
  const sy = from.top + from.height / 2 - 28;
  const ex = to.left + to.width - 40;
  const ey = to.top + to.height / 2 - 28;
  flyer.animate(
    [
      { transform: `translate(${sx}px, ${sy}px) scale(1.4)`, opacity: 0.2 },
      { transform: `translate(${sx}px, ${sy - 30}px) scale(1.2)`, opacity: 1, offset: 0.2 },
      { transform: `translate(${(sx + ex) / 2}px, ${Math.min(sy, ey) - 80}px) scale(0.9)`, offset: 0.6 },
      { transform: `translate(${ex}px, ${ey}px) scale(0.35)`, opacity: 0.6 },
    ],
    { duration: 750, easing: "cubic-bezier(0.5, 0, 0.3, 1)", fill: "forwards" },
  ).finished.finally(() => flyer.remove());
}

let toastTimer;
function toast(message, isError = false) {
  const t = $("toast");
  t.textContent = message;
  t.classList.toggle("error", isError);
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 2600);
}

// ---------- cart drawer ----------
let lastFocus = null;
function openCart() {
  lastFocus = document.activeElement;
  $("scrim").hidden = false;
  $("cart").hidden = false;
  requestAnimationFrame(() => { $("scrim").classList.add("open"); $("cart").classList.add("open"); });
  $("cart-button").setAttribute("aria-expanded", "true");
  setTimeout(() => $("cart-close").focus(), 50);
}
function closeCart() {
  $("scrim").classList.remove("open");
  $("cart").classList.remove("open");
  $("cart-button").setAttribute("aria-expanded", "false");
  setTimeout(() => {
    $("scrim").hidden = true;
    $("cart").hidden = true;
    showOrderDone(false);
  }, reduceMotion ? 0 : 400);
  lastFocus?.focus();
}
function showOrderDone(show) {
  $("order-done").hidden = !show;
  $("cart-body").hidden = show;
  $("cart-foot").hidden = show;
}

$("cart-button").addEventListener("click", openCart);
$("cart-close").addEventListener("click", closeCart);
$("scrim").addEventListener("click", closeCart);
$("keep-shopping").addEventListener("click", closeCart);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !$("cart").hidden) closeCart();
  if (e.key === "Tab" && !$("cart").hidden) {
    // keep focus inside the open drawer
    const f = [...$("cart").querySelectorAll("button, input")].filter((el) => !el.disabled && el.offsetParent !== null);
    if (!f.length) return;
    if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f.at(-1).focus(); }
    else if (!e.shiftKey && document.activeElement === f.at(-1)) { e.preventDefault(); f[0].focus(); }
  }
});

$("checkout").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = $("email");
  if (!email.checkValidity()) {
    email.setAttribute("aria-invalid", "true");
    $("form-error").textContent = "Enter an email address like you@example.com.";
    email.focus();
    return;
  }
  email.removeAttribute("aria-invalid");
  $("form-error").textContent = "";
  const btn = $("place-order");
  btn.disabled = true;
  btn.textContent = "Placing order…";
  try {
    const order = await api("/orders", { method: "POST", body: JSON.stringify({ cartId: cartId(), email: email.value }) });
    const items = order.items.reduce((n, i) => n + i.quantity, 0);
    $("order-summary").textContent =
      `Order ${order.id.slice(0, 8)}: ${items} ${items === 1 ? "item" : "items"}, ${money(order.total)}. A receipt is on its way to ${order.email}.`;
    cart = await api(`/cart/${cartId()}`);
    renderCart();
    showOrderDone(true);
    $("keep-shopping").focus();
  } catch (err) {
    $("form-error").textContent = `Couldn't place the order: ${err.message}`;
  } finally {
    btn.textContent = "Place order";
    btn.disabled = cart.items.length === 0;
  }
});

// ---------- boot ----------
(async () => {
  try {
    [products, cart] = await Promise.all([api("/products"), api(`/cart/${cartId()}`)]);
    renderFilters();
    renderProducts();
    renderCart();
  } catch (e) {
    $("products").setAttribute("aria-busy", "false");
    $("products").textContent = `The shop couldn't load products (${e.message}). Refresh the page to try again.`;
  }
  api("/version").then((v) => { $("version").textContent = v.version; }).catch(() => { $("version").textContent = "unknown"; });
})();
